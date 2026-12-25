"""Sorts a board note: which words are one line, and who each line is for. The AI only gives word numbers and people.
Plain code decides from that. Whatever is missing, unclear or not confirmed by a second reading is held for the speaker."""
from collections import Counter
from concurrent.futures import ThreadPoolExecutor

import llm
import points
import prompts
import transcribe

PART = 300      # words sorted at once
EARLIER = 120   # words before them that help to understand who "you" is
EVERYONE = "everyone"
SHORTEST = 3    # words; the AI is often one word off, so a smaller piece belongs to the rest of its sentence

# Why a line is held.
UNCLEAR, NOT_HERE, SAME_NAME, NOT_SORTED = "unclear", "not_here", "same_name", "not_sorted"


def letters_only(text):
    """Indian vowel signs are marks, not letters, so they must stay too."""
    return "".join(c for c in text.casefold() if c.isalnum() or "\u0900" <= c <= "\u0dff")


def _object(**fields):
    return {"type": "object", "properties": fields, "required": list(fields), "additionalProperties": False}


def _ids(people):
    return {"type": "array", "items": {"type": "string", "enum": [*people, EVERYONE]}}


def _text(words, first, last):
    return " ".join(w["text"] for w in words[first:last + 1])


def _listed(people):
    """people: {ref: {name, other_names, relation}}. relation is a whole phrase, such as "Aarav's sister"."""
    return "\n".join(f"{ref}: {p['name']}" + "".join(f", also called {n}" for n in p["other_names"])
                     + (f" ({p['relation']})" if p["relation"] else "") for ref, p in people.items())


# ---------- the two readings. Both look at the same words, but answer different questions ----------

def _split(client, speaker, people, words, first, last):
    """[(from, to, {refs})] for the words first to last. Not checked yet."""
    number = {"type": "integer"}
    schema = _object(lines={"type": "array", "items": _object(**{"from": number, "to": number, "for": _ids(people)})})

    def check(answer):
        at = first
        for line in answer["lines"]:
            if abs(line["from"] - at) >= SHORTEST or not line["from"] <= line["to"] <= last:
                raise llm.InvalidAnswer(f"cover every word from {first} to {last} once and in order; word {at} must start the next line")
            at = line["to"] + 1
        if last + 1 - at >= SHORTEST:
            raise llm.InvalidAnswer(f"the words {at} to {last} are missing")
    earlier = _text(words, max(0, first - EARLIER), first - 1)
    user = prompts.SORT_USER.format(
        speaker=speaker, people=_listed(people), earlier=earlier and prompts.SORT_EARLIER.format(earlier=earlier),
        first=first, last=last,
        words="".join(f"{i}:{words[i]['text']}" + ("\n" if transcribe.ends_sentence(words[i]) else " ") for i in range(first, last + 1)))
    # After the retry the usable part is kept: tidy() holds the rest.
    answer = llm.ask(client, prompts.SORT_SYSTEM, user, schema, check, rescue=lambda a: a, temperature=0)
    return [(line["from"], line["to"], set(line["for"])) for line in answer["lines"]]


def _address(client, speaker, people, words, first, last):
    """Who one line is said to and about."""
    yes = {"type": "boolean"}
    schema = _object(form={"type": "string", "enum": ["to", "about", "app", "other"]}, called={"type": "string"},
                     said_to=_ids(people), about=_ids(people), delicate=yes, two_messages=yes, not_here={"type": "string"})
    user = prompts.ADDRESS_USER.format(speaker=speaker, people=_listed(people), line=_text(words, first, last),
                                       earlier=_text(words, max(0, first - EARLIER), first - 1) or "(nothing)")
    return llm.ask(client, prompts.ADDRESS_SYSTEM, user, schema, lambda answer: None, temperature=0)


# ---------- plain code from here on ----------

def tidy(lines, first, last):
    """Every word exactly once. Words that are missing or claimed twice become lines for nobody."""
    found, at = [], first
    for start, end, refs in sorted((line for line in lines if first <= line[0] <= line[1] <= last), key=lambda line: line[:2]):
        if start > at:
            found.append((at, start - 1, set()))
        if start < at:  # it overlaps the line before, so neither can be trusted
            found[-1] = (*found[-1][:2], set())
            start, refs = at, set()
        if start <= end:
            found.append((start, end, refs))
            at = end + 1
    if at <= last:
        found.append((at, last, set()))
    return found


def _sentences(words, lines, first, last):
    """Every sentence is a line of its own, so that each one is checked and can be moved alone. A sentence is cut only where
    the AI turns to someone else and both pieces are long enough to stand alone."""
    whose = {i: refs for start, end, refs in lines for i in range(start, end + 1)}
    starts = {start for start, _, _ in lines}
    found, start = [], first
    for i in range(first, last + 1):
        if not transcribe.ends_sentence(words[i]) and i < last:
            continue
        cuts = [start]
        for cut in range(start + SHORTEST, i + 2 - SHORTEST):
            if cut in starts and whose[cut] != whose[cut - 1] and cut - cuts[-1] >= SHORTEST:
                cuts.append(cut)
        for a, b in zip(cuts, [c - 1 for c in cuts[1:]] + [i]):
            most = Counter(frozenset(whose[n]) for n in range(a, b + 1)).most_common(1)[0][0]
            found.append((a, b, set(most)))
        start = i + 1
    return found


def _with_time(words, lines):
    """A line without a single timed word cannot become a clip. It joins its neighbour, which is then held."""
    found, waiting = [], None
    for start, end, refs in lines:
        if waiting is not None:
            start, refs = waiting, set()
        if any(transcribe.is_timed(w) for w in words[start:end + 1]):
            found.append((start, end, refs))
            waiting = None
        elif found:
            found[-1] = (found[-1][0], end, set())
        else:
            waiting = start
    return found


def _everyone(refs, people):
    return set(people) if EVERYONE in refs else {r for r in refs if r in people}


def _names(person):
    return {letters_only(n) for n in (person["name"], *person["other_names"])} - {""}


def _confused(refs, people, line):
    """True when someone who gets this line shares a name with someone who does not. A name of their own in the line settles it."""
    for ref in refs:
        for other in set(people) - refs:
            own = _names(people[ref]) - _names(people[other])
            if _names(people[ref]) & _names(people[other]) and not any(n in letters_only(line) for n in own):
                return True
    return False


def _not_called(refs, answer, people, line):
    """True when the line calls someone who would not get it. Names can only stop a line here; they never send one."""
    start = line.split()[0] if "," in line.split()[0] else ""
    for name in {letters_only(start), letters_only(answer["called"])} - {""}:
        owners = {ref for ref, p in people.items() if name in _names(p)}
        if owners and not owners & refs:
            return True
    return False


def decide(refs, answer, people, line):
    """(who gets the line, why it is held, the name of someone who is not here). Both readings must say the same."""
    named = answer["not_here"].strip()
    if named and letters_only(named) and letters_only(named) in letters_only(line) and not any(
            letters_only(named) in _names(p) for p in people.values()):
        return set(), NOT_HERE, named
    first = _everyone(refs, people)
    about = _everyone(answer["about"], people)
    # What is delicate reaches someone only when it is said to them, never when it is said about them.
    second = {"to": _everyone(answer["said_to"], people), "about": set() if answer["delicate"] else about}.get(answer["form"], set())
    # The first reading may also name someone whom the line is only about. Nobody else may be left over.
    if answer["two_messages"] or not second or not second <= first or not first - second <= about \
            or _not_called(second, answer, people, line):
        return set(), UNCLEAR, ""
    if _confused(second, people, line):
        return set(), SAME_NAME, ""
    return second, "", ""


def _line(first, last, people=(), why="", named=""):
    return {"from": first, "to": last, "people": sorted(people), "why": why, "named": named}


def _parts(words):
    """Long notes are sorted in parts that end with a sentence."""
    parts = max(1, round(len(words) / PART))
    return transcribe.split_story(words, parts)


def sort(client, speaker, people, words):
    """[{from, to, people, why, named}, ...] for every word of the note, in order."""
    lines = []
    for first, last in _parts(words):
        lines += _sentences(words, tidy(_split(client, speaker, people, words, first, last), first, last), first, last)
    lines = _with_time(words, lines)

    def check(line):
        first, last, refs = line
        try:
            return _line(first, last, *decide(refs, _address(client, speaker, people, words, first, last), people, _text(words, first, last)))
        except llm.NoAnswer:
            return _line(first, last, why=UNCLEAR)
    with ThreadPoolExecutor(4) as pool:
        return list(pool.map(check, lines))


def by_hand(words):
    """The sentences of the note, all held. For when the AI cannot be used at all: nobody is ever guessed from names."""
    lines = _with_time(words, [(first, last, set()) for first, last in points.ranges(words)])
    return [_line(first, last, why=NOT_SORTED) for first, last, _ in lines]
