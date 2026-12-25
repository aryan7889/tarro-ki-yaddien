"""Step D: what both remember, what they remember differently, what only one person said."""
import re
from concurrent.futures import ThreadPoolExecutor

import clips
import config
import llm
import prompts
import transcribe

BOTH = ("both_remember", "remembered_differently")
TYPES = BOTH + ("only_dadi", "only_grandchild")
# This older comparison only knows two people. Build step 6 replaces it with one for any number.
SPEAKERS = ("dadi", "grandchild")
NAMES = {"dadi": "Dadi (the grandmother)", "grandchild": "the grandchild"}
OTHER = {"dadi": "grandchild", "grandchild": "dadi"}

# The final postcard must never judge anyone.
BLAMING = re.compile(r"\b(wrong\w*|incorrect\w*|mistake\w*|mistook|lie[sd]?|lying|liar|false\w*|untrue|forg[eo]t\w*|"
                     r"misremember\w*|confus\w*|contradict\w*|fail(s|ed)? to (remember|recall|mention))\b", re.I)

ELDER = re.compile(r"\b(dada|nana|nani|grandfather|grandpa)(ji)?\b", re.I)

# "I still remember that Diwali" is an opening line, not something to compare.
ONLY_REMEMBERS = re.compile(r"\bI (can |will |still |also |always )*(remember|(never|not) forget)\b", re.I)

_text, _number = {"type": "string"}, {"type": "integer"}


def _object(fields):
    return {"type": "object", "properties": fields, "required": list(fields), "additionalProperties": False}


_ITEM = _object({
    "topic": _text, "kind": {"type": "string", "enum": ["fact", "feeling"]}, "dadi_start": _number, "dadi_end": _number,
    "grandchild_start": _number, "grandchild_end": _number,
    # The summary comes before the type, so the label follows from what was written.
    "summary": _text, "type": {"type": "string", "enum": list(TYPES)}})


def _items_schema(low):
    return _object({"items": {"type": "array", "minItems": low, "maxItems": 12, "items": _ITEM}})


CHECK_SCHEMA = _object({"mentioned": {"type": "boolean"}, "start_word": _number, "end_word": _number,
                        "summary": _text, "same": {"type": "boolean"}})


MOMENT_SCHEMA = _object({"same_moment": {"type": "boolean"}, "same_feeling": {"type": "boolean"},
                         "topic": _text, "summary": _text})


MATCH_SCHEMA = _object({"pairs": {"type": "array", "maxItems": 6, "items": _object({
    "dadi_item": _number, "grandchild_item": _number, "question": _text, "summary": _text,
    "same": {"type": "boolean"}, "topic": _text})}})


def widen_if_short(words, answer, start_key, end_key):
    """One or two words are no complete thought. Grow the range to its whole sentence."""
    start, end = answer[start_key], answer[end_key]
    if 0 <= start <= end < len(words) and end - start + 1 < config.MIN_CLIP_WORDS:
        r = {"start_word": start, "end_word": end}
        clips.complete_sentences(words, [r], 0, len(words) - 1)
        answer[start_key], answer[end_key] = r["start_word"], r["end_word"]


def check_summary(text, label):
    if len(text.split()) < 3:
        raise llm.InvalidAnswer(f"{label}: the summary is not a real sentence")
    if any("\u0900" <= c <= "\u097f" for c in text):
        raise llm.InvalidAnswer(f"{label}: write in simple English, not Hindi")
    blame = BLAMING.search(text)
    if blame:
        raise llm.InvalidAnswer(f"{label}: '{blame[0]}' sounds like blame; tell both sides neutrally")


def check_one_thing(items):
    """Two facts in one item can get one wrong label, for example when both people said only one of them."""
    for n, item in enumerate(items, 1):
        topic = re.sub(r"hide.and.seek", "game", item["topic"], flags=re.I)  # one game, not two things
        if re.search(r"\band\b|&", topic, re.I):
            raise llm.InvalidAnswer(f"item {n} ({item['topic']}) names two things. Make a separate item for each "
                                    "one, with its own type and word numbers, or name only one thing")


def check_items(items, transcripts):
    for n, item in enumerate(items, 1):
        label = f"item {n} ({item['topic']})"
        check_summary(f"{item['topic']}. {item['summary']}", label)
        # Dadi often tells what someone else did. The title must not give it to her.
        if (re.search(r"\bdadi\b", item["topic"], re.I) and not ELDER.search(item["topic"])
                and ELDER.search(item["summary"])):
            raise llm.InvalidAnswer(f"{label}: the topic names Dadi, but the summary says someone else did it. "
                                    "Name the thing, not the person, in the topic")
        spoke = {s for s in SPEAKERS if item[f"{s}_start"] != -1 or item[f"{s}_end"] != -1}
        needed = set(SPEAKERS) if item["type"] in BOTH else {item["type"].removeprefix("only_")}
        if spoke != needed:
            raise llm.InvalidAnswer(f"{label}: type {item['type']} needs word numbers from {sorted(needed)} only, "
                                    f"but there are word numbers from {sorted(spoke)}")
        for s in spoke:
            widen_if_short(transcripts[s], item, f"{s}_start", f"{s}_end")
            clips.check_range(transcripts[s], item[f"{s}_start"], item[f"{s}_end"], f"{label}, {s}",
                              0, len(transcripts[s]) - 1)


def keep_good_items(items, transcripts, low):
    """After the retry, drop only the items that still break a rule."""
    good = []
    for item in items:
        try:
            check_items([item], transcripts)
            good.append(item)
        except llm.InvalidAnswer as error:
            print(f"  note: dropped an item: {error}")
    if len(good) < low:
        raise llm.NoAnswer("No usable item for the final postcard. Please try again.")
    return {"items": good}


def _words_of(transcripts, speaker, r):
    return " ".join(w["text"] for w in transcripts[speaker][r["start_word"]:r["end_word"] + 1])


def _overlap(a, b):
    """Shared words, as a share of the shorter range."""
    shared = min(a["end_word"], b["end_word"]) - max(a["start_word"], b["start_word"]) + 1
    return max(0, shared) / min(r["end_word"] - r["start_word"] + 1 for r in (a, b))


def _is_opening_line(item, transcripts):
    """'I still remember that Diwali' is how people begin, not something to compare."""
    texts = [_words_of(transcripts, s, r) for s, r in item["said"].items()]
    return all("याद है" in t and len(t.split()) <= 10 for t in texts)


def merge_repeats(items, transcripts):
    """Remove opening lines, and items that are already covered by a shared item."""
    shared_feelings = [i for i in items if i["type"] in BOTH and i["kind"] == "feeling"]
    kept = []
    for item in items:
        if _is_opening_line(item, transcripts):
            continue
        if item["type"] not in BOTH and item["kind"] == "feeling" and any(
                _overlap(f["said"][s], r) > 0.5 for f in shared_feelings for s, r in item["said"].items()):
            continue
        repeat = item["type"] in BOTH and any(
            k["type"] in BOTH and k["kind"] == item["kind"]
            and all(_overlap(k["said"][s], item["said"][s]) > 0.5 for s in SPEAKERS) for k in kept)
        if not repeat:
            kept.append(item)
    return kept


def _ask_items(client, transcripts, cards, low, extra=""):
    system = prompts.COMPARE_SYSTEM.format(same_person=prompts.SAME_PERSON, quotes=prompts.QUOTES)
    parts = {}
    for s in SPEAKERS:
        parts[f"{s}_card"] = "\n".join(f"- {p['point']}" for p in cards[s])
        parts[f"{s}_words"] = transcribe.numbered(transcripts[s])

    def validate(answer):
        check_items(answer["items"], transcripts)
        check_one_thing(answer["items"])

    answer = llm.ask(client, system, prompts.COMPARE_USER.format(**parts) + extra, _items_schema(low),
                     validate, lambda a: keep_good_items(a["items"], transcripts, low))
    return [{"topic": i["topic"], "kind": i["kind"], "type": i["type"], "summary": i["summary"],
             "said": {s: {"start_word": i[f"{s}_start"], "end_word": i[f"{s}_end"]}
                      for s in SPEAKERS if i[f"{s}_start"] != -1}} for i in answer["items"]]


def _first_comparison(client, transcripts, cards):
    """Compare, then make sure that nothing on the two postcards was left out."""
    items = _ask_items(client, transcripts, cards, low=1)
    missing = [(s, p) for s in SPEAKERS for p in cards[s]
               if not ONLY_REMEMBERS.search(p["point"]) and not any(s in i["said"] and _overlap(i["said"][s], p) > 0.5 for i in items)]
    if missing:
        parts = "\n".join(f"- {NAMES[s]}, words {p['start_word']}-{p['end_word']}: "
                          f"{_words_of(transcripts, s, p)}" for s, p in missing)
        extra = _ask_items(client, transcripts, cards, 0, prompts.MISSING_PARTS.format(parts=parts))
        # Keep only items about the missing parts, not repeats of the rest.
        items += [i for i in extra if any(s in i["said"] and _overlap(i["said"][s], p) > 0.5 for s, p in missing)]
    return items


def _second_check(client, transcripts, item):
    """Search the other person's whole transcript before we claim that only one person said it."""
    if item["type"] in BOTH:
        return
    speaker = item["type"].removeprefix("only_")
    other = OTHER[speaker]
    said, words = item["said"][speaker], transcripts[other]

    def validate(a):
        if a["mentioned"]:
            widen_if_short(words, a, "start_word", "end_word")
            clips.check_range(words, a["start_word"], a["end_word"], "your word numbers", 0, len(words) - 1)
            check_summary(a["summary"], "your summary")

    answer = llm.ask(
        client, prompts.SECOND_CHECK_SYSTEM.format(same_person=prompts.SAME_PERSON, quotes=prompts.QUOTES,
                                                  kind_rule=prompts.KIND_RULES[item["kind"]]),
        prompts.SECOND_CHECK_USER.format(
            speaker=NAMES[speaker], other=NAMES[other], topic=item["topic"],
            summary=item["summary"], transcript=transcribe.numbered(words),
            said=_words_of(transcripts, speaker, said)),
        CHECK_SCHEMA, validate, rescue=lambda a: None)
    if answer is None:
        # We could not verify that only one person said it, so we must not claim it.
        print(f"  note: dropped '{item['topic']}': the second check gave no usable answer")
        item["dropped"] = True
        return
    if answer["mentioned"]:
        item["corrected_from"] = item["type"]
        item["type"] = "both_remember" if answer["same"] else "remembered_differently"
        item["summary"] = answer["summary"]
        item["said"][other] = {"start_word": answer["start_word"], "end_word": answer["end_word"]}


def _pair_feelings(client, transcripts, items):
    """Two different feelings are never "the same thing", so the second check cannot join them.
    Here we ask instead: did both people feel this during the same moment?"""
    feelings = {s: [i for i in items if i["kind"] == "feeling" and i["type"] == f"only_{s}"]
                for s in SPEAKERS}
    pairs = [(d, g) for d in feelings["dadi"] for g in feelings["grandchild"]]

    def ask(pair):
        said = {s: i["said"][s] for s, i in zip(SPEAKERS, pair)}
        parts = {f"{s}_said": _words_of(transcripts, s, said[s]) for s in SPEAKERS}
        parts |= {f"{s}_words": transcribe.numbered(transcripts[s]) for s in SPEAKERS}
        answer = llm.ask(client, prompts.SAME_MOMENT_SYSTEM.format(same_person=prompts.SAME_PERSON),
                         prompts.SAME_MOMENT_USER.format(**parts), MOMENT_SCHEMA,
                         lambda a: check_summary(f"{a['topic']}. {a['summary']}", "your summary"))
        return answer, said

    with ThreadPoolExecutor(5) as pool:
        answers = list(pool.map(ask, pairs))
    used = []
    for (d, g), (answer, said) in zip(pairs, answers):
        if answer["same_moment"] and d not in used and g not in used:
            used += [d, g]
            items[items.index(d)] = {
                "topic": answer["topic"], "kind": "feeling", "summary": answer["summary"], "said": said,
                "type": "both_remember" if answer["same_feeling"] else "remembered_differently",
                "corrected_from": "two one-person feelings"}
            items.remove(g)


def _match_versions(client, transcripts, items):
    """'Green bangles' and 'red bangles' look like two separate things when seen one at a time.
    Seen together, they are two versions of one thing."""
    left = {s: [i for i in items if i["type"] == f"only_{s}"] for s in SPEAKERS}
    if not (left["dadi"] and left["grandchild"]):
        return
    lists = {f"{s}_items": "\n".join(f"{n}. {i['topic']}: {_words_of(transcripts, s, i['said'][s])}"
                                     for n, i in enumerate(left[s], 1)) for s in SPEAKERS}

    def validate(a):
        for p in a["pairs"]:
            if not (1 <= p["dadi_item"] <= len(left["dadi"])
                    and 1 <= p["grandchild_item"] <= len(left["grandchild"])):
                raise llm.InvalidAnswer(f"there is no pair {p['dadi_item']} and {p['grandchild_item']}")
            check_summary(f"{p['topic']}. {p['summary']}", "your summary")

    answer = llm.ask(client, prompts.MATCH_SYSTEM.format(same_person=prompts.SAME_PERSON),
                     prompts.MATCH_USER.format(**lists), MATCH_SCHEMA, validate, rescue=lambda a: {"pairs": []})
    for p in answer["pairs"]:
        d, g = left["dadi"][p["dadi_item"] - 1], left["grandchild"][p["grandchild_item"] - 1]
        if d in items and g in items:  # each item is used once
            items[items.index(d)] = {
                "topic": p["topic"], "kind": d["kind"], "summary": p["summary"],
                "said": {**d["said"], **g["said"]},
                "type": "both_remember" if p["same"] else "remembered_differently",
                "corrected_from": "two one-person items"}
            items.remove(g)


def compare(client, transcripts, cards):
    items = _first_comparison(client, transcripts, cards)
    _pair_feelings(client, transcripts, items)
    _match_versions(client, transcripts, items)
    with ThreadPoolExecutor(5) as pool:
        list(pool.map(lambda item: _second_check(client, transcripts, item), items))
    items = [i for i in items if "dropped" not in i]
    items = merge_repeats(items, transcripts)
    for s in SPEAKERS:
        clips.complete_sentences(transcripts[s], [i["said"][s] for i in items if s in i["said"]],
                                 0, len(transcripts[s]) - 1)
    return items
