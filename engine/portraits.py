"""Design stage A: what makes each person's telling their own, in words fit for the front of a card."""
from concurrent.futures import ThreadPoolExecutor

import compare
import design_prompts
import llm
import postcards
import prompts
import transcribe

NAMES = {"dadi": "Dadi", "grandchild": "Grandchild", "together": "Dadi & Grandchild"}
_text, _number = {"type": "string"}, {"type": "integer"}


def _schema(**fields):
    return {"type": "object", "properties": fields, "required": list(fields), "additionalProperties": False}


SHARED = _schema(item=_number, title=_text, mood=_text)


def _one_to(count):
    return {"type": "integer", "enum": list(range(1, count + 1))}


def _portrait_schema(objects, lines, moments):
    picture = _schema(object={"type": "string", "enum": objects}, word=_text)
    return _schema(quote=_one_to(lines), quote_english=_text, essence=_one_to(moments), title=_text, mood=_text,
                   pictures={"type": "array", "minItems": 0, "maxItems": 5, "items": picture})


def _true_pictures(client, pictures, source):
    """Keep only things that were really spoken of. The word must be in the transcript, and a separate
    LLM call must agree that the word means this object."""
    spoken = {p["object"]: p["word"].strip(" ,।.") for p in pictures}
    spoken = {o: w for o, w in spoken.items() if len(w) > 1 and w in source}
    if not spoken:
        return []
    schema = _schema(**{o: _schema(word_means=_text, fits={"type": "boolean"}) for o in spoken})
    answer = llm.ask(client, design_prompts.PICTURE_SYSTEM, "\n".join(f"{o}: {w}" for o, w in spoken.items()),
                     schema, lambda a: None)
    return [o for o in spoken if answer[o]["fits"]]


def _said(words, start, end):
    return " ".join(w["text"] for w in words[start:end + 1]).strip(" ,।")


def lines_of(words, longest=18):
    """Cut the transcript into complete lines, at sentence ends, and at commas if a sentence is long."""
    lines, start = [], 0
    for i in range(len(words)):
        if i == len(words) - 1 or transcribe.ends_sentence(words[i]):
            if i - start + 1 <= longest:
                lines.append((start, i))
            else:
                first = start
                for j in range(start, i + 1):
                    if j == i or (words[j]["text"].endswith(",") and j - first >= 3 and i - j >= 4):
                        lines.append((first, j))
                        first = j + 1
            start = i + 1
    return [(a, b) for a, b in lines if 4 <= b - a + 1 <= longest and "याद" not in _said(words, a, b)]


def _check_words(a):
    for key in ("title", "mood"):
        if not a[key].strip() or any("\u0900" <= c <= "\u097f" for c in a[key]):
            raise llm.InvalidAnswer(f"{key} must be in simple English")
    if not 2 <= len(a["title"].split()) <= 7:
        raise llm.InvalidAnswer("the title must have 2 to 6 words")
    blame = compare.BLAMING.search(a["title"])
    if blame:
        raise llm.InvalidAnswer(f"do not use the word '{blame[0]}': it can sound like blame")


def person(client, speaker, words, points, objects):
    lines = lines_of(words)
    moments = [p["point"] for p in points if not compare.ONLY_REMEMBERS.search(p["point"])] or [points[0]["point"]]
    if not lines:
        raise llm.NoAnswer(f"{speaker}: there is no complete line to quote.")

    def validate(a):
        _check_words(a)
        if not 1 <= a["essence"] <= len(moments):
            raise llm.InvalidAnswer(f"essence must be a moment number from 1 to {len(moments)}")
        if not 1 <= a["quote"] <= len(lines):
            raise llm.InvalidAnswer(f"quote must be a line number from 1 to {len(lines)}")
        if any("\u0900" <= c <= "\u097f" for c in a["quote_english"]):
            raise llm.InvalidAnswer("quote_english must be an English translation")
        start, end = lines[a["quote"] - 1]
        # An elder may be named only if the transcript names them.
        whole = {"start_word": 0, "end_word": len(words) - 1}
        postcards.check_elders({**whole, "point": a["title"]}, words, "title")
        postcards.check_elders({"point": a["quote_english"], "start_word": start, "end_word": end}, words, "quote")

    def rescue(a):
        """A bad translation must not lose the card: show the line in Hindi only. The rest must still be right."""
        a = {**a, "quote_english": ""}
        for key, options in (("essence", moments), ("quote", lines)):
            if not 1 <= a[key] <= len(options):
                a[key] = 1
        validate(a)
        return a

    a = llm.ask(client, design_prompts.PORTRAIT_SYSTEM.format(quotes=prompts.QUOTES),
                design_prompts.PORTRAIT_USER.format(name=prompts.NAMES[speaker],
                                                    points="\n".join(f"{n}. {m}" for n, m in enumerate(moments, 1)),
                                                    lines="\n".join(f"{n}. {_said(words, *r)}" for n, r in enumerate(lines, 1))),
                _portrait_schema(objects, len(lines), len(moments)), validate, rescue=rescue)
    essence = moments.pop(a["essence"] - 1)
    slots = {"name": NAMES[speaker], "title": a["title"].strip()[:1].upper() + a["title"].strip()[1:], "essence": essence,
             "quote": _said(words, *lines[a["quote"] - 1]), "quote_english": a["quote_english"].strip(),
             **{f"moment{n}": text for n, text in enumerate(moments[:3], 1)}}
    slots = {k: v for k, v in slots.items() if v}
    return {"slots": slots, "mood": a["mood"], "objects": _true_pictures(client, a["pictures"], " ".join(w["text"] for w in words))}


def together(client, transcripts, items):
    """The third card. It quotes both people on the one thing that is best heard side by side."""
    both = [i for i in items if len(i["said"]) == 2]
    if not both:
        raise llm.NoAnswer("The two memories share nothing that both spoke about, so there is no joint card.")

    def validate(a):
        _check_words(a)
        if not 1 <= a["item"] <= len(both):
            raise llm.InvalidAnswer(f"item must be a number from 1 to {len(both)}")

    def rescue(a):
        """Use the checked topic of the chosen item instead of a rejected title."""
        item = both[a["item"] - 1 if 1 <= a["item"] <= len(both) else 0]
        a = {**a, "item": both.index(item) + 1, "title": item["topic"]}
        _check_words(a)
        return a

    listing = "\n".join(f"{n}. ({i['type'].replace('_', ' ')}) {i['topic']}: {i['summary']}" for n, i in enumerate(both, 1))
    a = llm.ask(client, design_prompts.SHARED_SYSTEM, listing, SHARED, validate, rescue=rescue)
    chosen = both[a["item"] - 1]
    said = chosen["said"]
    slots = {"name": NAMES["together"], "title": a["title"].strip()[:1].upper() + a["title"].strip()[1:], "essence": chosen["summary"],
             **{f"{s}_quote": _said(transcripts[s], r["start_word"], r["end_word"]) for s, r in said.items()}}
    return {"slots": slots, "mood": a["mood"], "objects": []}


def make_portraits(client, transcripts, cards, items, objects):
    with ThreadPoolExecutor() as pool:
        jobs = {s: pool.submit(person, client, s, transcripts[s], cards[s], objects) for s in transcripts}
        jobs["together"] = pool.submit(together, client, transcripts, items)
        found = {k: j.result() for k, j in jobs.items()}
    # The joint card may show only what one of the two really spoke of.
    found["together"]["objects"] = list(dict.fromkeys(o for s in transcripts for o in found[s]["objects"]))
    return found

