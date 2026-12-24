"""Step B: 3 to 5 short points per person, each linked to the words it came from."""
import re
from concurrent.futures import ThreadPoolExecutor

import clips
import config
import llm
import prompts
import transcribe


# These names differ by one letter, and the LLM sometimes swapped them.
ELDERS = {"dada": "दादा", "dadi": "दादी", "nana": "नाना", "nani": "नानी"}


def check_elders(p, words, number):
    """An elder named in the sentence must be named in the chosen words too."""
    said = " ".join(w["text"] for w in words[p["start_word"]:p["end_word"] + 1])
    for name in re.findall(r"\b(dada|dadi|nana|nani)(?:\s?ji)?\b", p["point"].lower()):
        if ELDERS[name] not in said:
            raise llm.InvalidAnswer(f"point {number} names {name.title()}, but {ELDERS[name]} is not in words "
                                    f"{p['start_word']}-{p['end_word']}; correct the name or the range")


def check_quote(p, number):
    """'My sister said my health is bad' names the wrong person. Someone else's "I" or "my"
    is only clear inside quotation marks."""
    text = p["point"]
    said = re.search(r"(\w+)\s+(?:\w+ly\s+)?(?:said|says|told|asked|shouted|replied|cried out|called out)\b(.*)", text)
    if said and said[1] != "I" and '"' not in text and re.search(r"\b(I|my|mine)\b", said[2]):
        raise llm.InvalidAnswer(f"point {number} mixes up who is speaking. Put the other person's exact words "
                                'in quotation marks, like: Ravi said, "My bag is lost."')


def schema(low, high):
    # "point" stays first. Asking for the word numbers first gave worse ranges
    # and some false sentences in our tests.
    fields = {"point": {"type": "string"}, "start_word": {"type": "integer"}, "end_word": {"type": "integer"}}
    point = {"type": "object", "properties": fields, "required": list(fields), "additionalProperties": False}
    points = {"type": "array", "minItems": low, "maxItems": high, "items": point}
    return {"type": "object", "properties": {"points": points}, "required": ["points"],
            "additionalProperties": False}


def check_point(p, number, words, first, last):
    if len(p["point"].split()) < 3:  # catches "" and "..."
        raise llm.InvalidAnswer(f"point {number} is not a real sentence")
    if any("\u0900" <= c <= "\u097f" for c in p["point"]):
        raise llm.InvalidAnswer(f"point {number} is in Hindi; write the sentence in simple English")
    clips.check_range(words, p["start_word"], p["end_word"], f"point {number}", first, last)
    check_elders(p, words, number)
    check_quote(p, number)


def check_points(answer, words, low, high, first, last):
    """Raise InvalidAnswer, with a reason the LLM can act on, if any rule is broken."""
    points = answer["points"]
    if not low <= len(points) <= high:
        raise llm.InvalidAnswer(f"there are {len(points)} points, but there must be {low} to {high}")
    clips.complete_sentences(words, points, first, last)
    for number, p in enumerate(points, 1):
        check_point(p, number, words, first, last)
    ordered = sorted(points, key=lambda p: p["start_word"])
    for a, b in zip(ordered, ordered[1:]):
        if b["start_word"] <= a["end_word"]:
            raise llm.InvalidAnswer(f"ranges {a['start_word']}-{a['end_word']} and "
                                    f"{b['start_word']}-{b['end_word']} overlap; each point needs its own words")


def keep_good_points(answer, words, low, high, first, last):
    """After the retry, drop only the bad points. The rest must still pass every rule."""
    good = []
    for number, p in enumerate(answer["points"], 1):
        try:
            check_point(p, number, words, first, last)
            good.append(p)
        except llm.InvalidAnswer as error:
            print(f"  note: dropped a point: {error}")
    answer = {"points": good}
    check_points(answer, words, low, high, first, last)
    return answer


def _ask_points(client, speaker, words, count, low, high, first, last):
    system = prompts.POSTCARD_SYSTEM.format(count=count, quotes=prompts.QUOTES)
    user = prompts.POSTCARD_USER.format(name=prompts.NAMES[speaker],
                                        transcript=transcribe.numbered(words, first, last))
    limits = (words, low, high, first, last)
    return llm.ask(client, system, user, schema(low, high), lambda answer: check_points(answer, *limits),
                   lambda answer: keep_good_points(answer, *limits))["points"]


def make_postcard(client, speaker, words):
    if len(words) <= config.LONG_STORY_WORDS:
        return _ask_points(client, speaker, words, prompts.WHOLE_STORY, 3, 5, 0, len(words) - 1)
    # In long stories the LLM mostly used the beginning and squeezed many events into one point.
    # One point from each part covers the whole story. The parts run at the same time.
    with ThreadPoolExecutor() as pool:
        jobs = [pool.submit(_ask_points, client, speaker, words, prompts.ONE_PART, 1, 1, first, last)
                for first, last in transcribe.split_story(words, config.PARTS)]
        points = []
        for number, job in enumerate(jobs, 1):
            try:
                points += job.result()
            except llm.NoAnswer as error:
                # One bad part must not lose the whole card, as long as 3 points remain.
                print(f"  note: no point from part {number} of {speaker}'s story: {error}")
    if len(points) < 3:
        raise llm.NoAnswer(f"{speaker}: only {len(points)} good points. Please try again.")
    return points


def make_postcards(client, transcripts):
    """Each person's card is made only from their own words."""
    with ThreadPoolExecutor() as pool:
        jobs = {s: pool.submit(make_postcard, client, s, words) for s, words in transcripts.items()}
        return {s: job.result() for s, job in jobs.items()}
