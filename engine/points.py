"""The key points of one person's story. Each one is tied to the sentences it came from, so its clip can be cut."""
from concurrent.futures import ThreadPoolExecutor

import clips
import config
import llm
import prompts
import transcribe

LONG_SENTENCE = 40   # words; longer ones usually mean that punctuation is missing
PART = 60            # sentences read at once; one answer cannot hold the points of a very long story
MOST_WORDS = 20


class NoStory(Exception):
    """Nothing was told, for example only a greeting or a sound check."""


def _shorter(words, first, last):
    """Split a run without full stops at its longest pauses."""
    if last - first < LONG_SENTENCE:
        return [(first, last)]
    margin = LONG_SENTENCE // 5

    def pause(i):
        a, b = words[i], words[i + 1]
        return b["start"] - a["end"] if transcribe.is_timed(a) and transcribe.is_timed(b) else 0
    cut = max(range(first + margin, last - margin), key=pause)
    return _shorter(words, first, cut) + _shorter(words, cut + 1, last)


def ranges(words):
    """The first and last word of every sentence."""
    found, first = [], 0
    for i, word in enumerate(words):
        if transcribe.ends_sentence(word) or i == len(words) - 1:
            found += _shorter(words, first, i)
            first = i + 1
    return found


def sentences(words):
    """[{number, text, start, end}, ...] from Sarvam's timed words. Every word stays, in order."""
    found, waiting = [], ""
    for first, last in ranges(words):
        text = waiting + " ".join(w["text"] for w in words[first:last + 1])
        times = clips.speech_times(words, first, last)
        if times:
            found.append({"text": text, "start": times[0], "end": times[1]})
            waiting = ""
        elif found:  # no word has a time: it belongs to its neighbour
            found[-1]["text"] += " " + text
        else:
            waiting = text + " "
    return [{"number": n, **s} for n, s in enumerate(found, 1)]


def _schema():
    text = {"type": "string"}
    fields = {"text": text, "sentence_ids": {"type": "array", "items": text, "minItems": 1}}
    point = {"type": "object", "properties": fields, "required": list(fields), "additionalProperties": False}
    answer = {"title": text, "points": {"type": "array", "items": point}}
    return {"type": "object", "properties": answer, "required": list(answer), "additionalProperties": False}


def _numbers(point, first, last):
    """The sentence numbers behind a point. Raises InvalidAnswer if they cannot become one clip."""
    ids = [i.strip().lower().removeprefix("s") for i in point["sentence_ids"]]
    numbers = sorted({int(i) for i in ids if i.isdecimal()})
    if len(set(ids)) != len(numbers) or not numbers or numbers[0] < first or numbers[-1] > last:
        raise llm.InvalidAnswer(f"its sentence_ids must exist; use s{first} to s{last}")
    if numbers[-1] - numbers[0] != len(numbers) - 1:
        raise llm.InvalidAnswer("its sentence_ids must be next to each other; make two points if it needs both places")
    if len(point["text"].split()) < 2:
        raise llm.InvalidAnswer("it is not a real sentence")
    return numbers


def _read_part(client, name, part):
    first, last = part[0]["number"], part[-1]["number"]

    def check(answer):
        problems = []
        for n, point in enumerate(answer["points"], 1):
            try:
                _numbers(point, first, last)
                if len(point["text"].split()) > MOST_WORDS:
                    raise llm.InvalidAnswer(f"it must be under {MOST_WORDS} words")
            except llm.InvalidAnswer as error:
                problems.append(f"point {n}: {error}")
        if problems:
            raise llm.InvalidAnswer("; ".join(problems))

    def keep_good(answer):
        """After the retry, a point without proof is dropped. A point that is only a little long may stay."""
        good = []
        for point in answer["points"]:
            try:
                _numbers(point, first, last)
                good.append(point)
            except llm.InvalidAnswer:
                pass
        if answer["points"] and not good:
            raise llm.NoAnswer("No point could be linked to what was said.")
        return {**answer, "points": good}

    user = prompts.STORY_USER.format(name=name, transcript="\n".join(f"s{s['number']}: {s['text']}" for s in part))
    answer = llm.ask(client, prompts.STORY_SYSTEM, user, _schema(), check, keep_good)
    return answer["title"].strip(), [
        {"text": p["text"].strip(), "first": n[0], "last": n[-1]}
        for p in answer["points"] for n in [_numbers(p, first, last)]]


def find(client, name, story):
    """Returns (title, [{text, first, last}, ...]) where first and last are sentence numbers."""
    if not story:
        raise NoStory
    parts = [story[i:i + PART] for i in range(0, len(story), PART)]
    if len(parts) > 1 and len(parts[-1]) < PART // 4:  # a few last sentences make no sense alone
        parts[-2:] = [parts[-2] + parts[-1]]
    with ThreadPoolExecutor(4) as pool:
        answers = list(pool.map(lambda part: _read_part(client, name, part), parts))
    points = [p for _, found in answers for p in found]
    if not points:
        raise NoStory
    return next((title for title, found in answers if found and title), ""), points
