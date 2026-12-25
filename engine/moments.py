"""Groups the points of any number of people into moments. The AI only says which points tell of the same moment and
where two versions cannot both be true. Who missed what is worked out by code, never by the AI."""
import re
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from itertools import combinations

import llm
import prompts

READINGS = 3
LOOKS = 2   # searches through a person's own points before they are told that they missed something
# Every match is checked in two ways, twice each. Each way makes its own mistakes, so both must find it at least once.
WAYS = ((prompts.SAME_THING_SYSTEM, ("first", "second")), (prompts.ANSWERS_IT_SYSTEM, ("question", "words")))  # (instructions, notes)
PAIRS = 5   # pairs in one check

# A family should never read that someone was wrong.
BLAMING = re.compile(r"\b(wrong\w*|incorrect\w*|mistake\w*|mistook|lying|liar|false\w*|untrue|forg[eo]t\w*|misremember\w*|"
                     r"confus\w*|contradict\w*)\b|गलत|ग़लत|झूठ|भूल ग", re.I)


def _schema():
    text = {"type": "string"}
    ids = {"type": "array", "items": text, "minItems": 1}

    def thing(**fields):
        return {"type": "object", "properties": fields, "required": list(fields), "additionalProperties": False}
    moment = thing(point_ids=ids, summary=text, differences={"type": "array", "items": thing(point_ids=ids, note=text)})
    return thing(moments={"type": "array", "items": moment})


def _known(ids, allowed):
    return list(dict.fromkeys(i for i in (i.strip().lower() for i in ids) if i in allowed))


def tidy(answer, points):
    """Every point ends up in exactly one moment, and every difference is between two people inside one moment."""
    left = {p["id"]: p for p in points}
    found = []
    for moment in answer["moments"]:
        ids = _known(moment["point_ids"], left)
        if not ids:
            continue
        mine = {i: left.pop(i) for i in ids}
        differences = []
        for d in moment["differences"]:
            sides = _known(d["point_ids"], mine)
            if len({mine[i]["person"] for i in sides}) > 1:
                names = list(dict.fromkeys(mine[i]["name"] for i in sides))
                note = d["note"].strip()
                if not note or BLAMING.search(note):
                    note = f"{', '.join(names[:-1])} and {names[-1]} tell this differently."
                differences.append({"points": sides, "note": note})
        found.append({"summary": moment["summary"].strip() or mine[ids[0]]["text"], "points": ids, "differences": differences, "mentioned": []})
    found += [{"summary": p["text"], "points": [i], "differences": [], "mentioned": []} for i, p in left.items()]
    return _in_order(found, points)


def _in_order(moments, points):
    place = {p["id"]: p["place"] for p in points}  # how far into its story a point comes, from 0 to 1
    return sorted(moments, key=lambda m: sum(place[i] for i in m["points"]) / len(m["points"]))


def group(client, points):
    """points: [{id, person, name, text, place}, ...]. Returns [{summary, points: [id], differences:
    [{points, note}], mentioned: [person]}], where mentioned holds people who only touched on it in passing."""
    ids = {p["id"] for p in points}

    def check(answer):
        used = [i.strip().lower() for m in answer["moments"] for i in m["point_ids"]]
        problems = [f"{what}: {', '.join(sorted(which))}" for what, which in (
            ("these points do not exist", set(used) - ids), ("these points are in no moment", ids - set(used)),
            ("these points are in more than one moment", {i for i in used if used.count(i) > 1})) if which]
        if any(BLAMING.search(d["note"]) for m in answer["moments"] for d in m["differences"]):
            problems.append("a note blames someone; only tell both versions")
        if problems:
            raise llm.InvalidAnswer("; ".join(problems))
    stories = {}
    for p in points:
        stories.setdefault((p["person"], p["name"]), []).append(f"{p['id']}: {p['text']}")
    user = "\n\n".join(f"{name} said:\n" + "\n".join(lines) for (_, name), lines in stories.items())

    def read(_):
        return tidy(llm.ask(client, prompts.MOMENTS_SYSTEM, user, _schema(), check), points)
    with ThreadPoolExecutor(READINGS) as pool:
        tries = [pool.submit(read, n) for n in range(READINGS)]
    readings = [t.result() for t in tries if not t.exception()]
    if len(readings) < 2:  # one answer alone is not enough to tell a family what they missed
        raise next(t.exception() for t in tries if t.exception())
    moments = agree(readings, points, _check(client, matches(readings, points), points))
    _second_look(client, moments, points)
    return moments


def matches(readings, points):
    """Points of two people that any reading put together, the ones most readings agree on first."""
    speakers, order = {p["id"]: p["person"] for p in points}, {p["id"]: n for n, p in enumerate(points)}
    votes = Counter((a, b) for reading in readings for m in reading
                    for a, b in combinations(sorted(m["points"], key=order.get), 2) if speakers[a] != speakers[b])
    return [pair for pair, _ in votes.most_common()]


def _check(client, pairs, points):
    """{(told, own): "same" or "two versions"} for the pairs that really tell the same thing. The AI must write down what
    the lines say before it answers. Without this, "I live in Pune" was once taken for "I will play games in Pune"."""
    by_id = {p["id"]: p for p in points}
    text = {"type": "string"}

    def ask(some, system, notes):
        fields = {**{n: text for n in notes}, "answer": {"type": "string", "enum": ["same", "two versions", "different"]}}
        one = {"type": "object", "additionalProperties": False, "required": list(fields), "properties": fields}
        keys = {f"c{n}": pair for n, pair in enumerate(some, 1)}
        schema = {"type": "object", "additionalProperties": False, "required": list(keys), "properties": {k: one for k in keys}}
        user = "\n\n".join(f"{k}\nfirst, {by_id[a]['name']}: {by_id[a]['text']}\nsecond, {by_id[b]['name']}: {by_id[b]['text']}"
                           for k, (a, b) in keys.items())
        answer = llm.ask(client, system, user, schema, lambda _: None)
        return [(keys[k], system, a["answer"]) for k, a in answer.items()]
    with ThreadPoolExecutor(6) as pool:
        jobs = [pool.submit(ask, pairs[n:n + PAIRS], *way) for n in range(0, len(pairs), PAIRS) for way in WAYS for _ in range(2)]
    answers = {}  # {pair: {way: its answers}}
    for job in jobs:
        for pair, way, answer in job.result():
            answers.setdefault(pair, {}).setdefault(way, set()).add(answer)
    found = {}
    for pair, ways in answers.items():
        if all("two versions" in a for a in ways.values()):
            found[pair] = "two versions"
        elif all(a - {"different"} for a in ways.values()):
            found[pair] = "same"
    return found


def agree(readings, points, checked):
    """Joins the points whose match was checked. The words and notes come from the readings. Two points of one person are never
    joined: someone else telling one of them would hide the other. A line that tells of two moments belongs to one and is a
    mention of the other."""
    against, mentions = {}, []
    speakers = {p["id"]: p["person"] for p in points}
    moment_of = {p["id"]: {p["id"]} for p in points}
    for a, b in checked:
        if {speakers[i] for i in moment_of[a]} & {speakers[i] for i in moment_of[b]}:
            mentions.append((a, b))  # or they are in one moment already, and then this changes nothing
        else:
            joined = moment_of[a] | moment_of[b]
            for i in joined:
                moment_of[i] = joined
    for reading in readings:
        for m in reading:
            for d in m["differences"]:
                against.setdefault(frozenset(d["points"]), []).append(d["note"])
    order, found = {p["id"]: n for n, p in enumerate(points)}, []
    for ids in {id(m): m for m in moment_of.values()}.values():
        # The words come from the reading whose moment fits best.
        best = max((m for r in readings for m in r), key=lambda m: len(ids & set(m["points"])) / len(ids | set(m["points"])))
        found.append({"summary": best["summary"], "mentioned": [], "points": sorted(ids, key=order.get), "differences": [
            {"points": sorted(sides, key=order.get), "note": notes[0]} for sides, notes in against.items()
            if sides <= ids and any(answer == "two versions" and set(pair) <= sides for pair, answer in checked.items())]})
    home = {i: m for m in found for i in m["points"]}
    for told, own in mentions:
        if speakers[own] not in home[told]["mentioned"]:
            home[told]["mentioned"].append(speakers[own])
    _join_versions(found, [(home[a], b) for (a, b), answer in checked.items() if answer == "two versions"], points)
    return _in_order(found, points)


def _second_look(client, moments, points):
    """Before anyone is told that they missed something, their own points are searched for it, and what is found is checked. One point can
    mention two moments: "we were on the roof when the power went out". A mention is not shown as that person's version.
    Two versions that the grouping kept apart, such as rain and a clear sky, become one moment told differently."""
    speakers = {p["id"]: p["person"] for p in points}
    people = list(dict.fromkeys(speakers.values()))

    def look(person):
        mine = [p for p in points if p["person"] == person]
        asked = {f"e{n}": m for n, m in enumerate(missed_by(person, moments, speakers)[0], 1)}
        if not asked:
            return []
        fields = {"point": {"type": "string", "enum": ["none", *(p["id"] for p in mine)]}, "answer": {"type": "string", "enum": ["known", "another version", "not mentioned"]}}
        one = {"type": "object", "additionalProperties": False, "required": list(fields), "properties": fields}
        schema = {"type": "object", "additionalProperties": False, "required": list(asked), "properties": {k: one for k in asked}}
        others = {k: "; ".join(f"{p['name']}: {p['text']}" for p in points if p["id"] in m["points"]) for k, m in asked.items()}
        user = prompts.SECOND_LOOK_USER.format(name=mine[0]["name"], points="\n".join(f"{p['id']}: {p['text']}" for p in mine),
                                               moments="\n".join(f"{k}: {others[k]}" for k in asked))
        answer = llm.ask(client, prompts.SECOND_LOOK_SYSTEM, user, schema, lambda _: None)
        # No answer without one of their own points. Every point of the moment is a pair with it.
        return [(told, a["point"]) for k, a in answer.items() if a["point"] != "none" and a["answer"] != "not mentioned"
                for told in asked[k]["points"]]
    with ThreadPoolExecutor(6) as pool:
        looks = [pool.submit(look, person) for person in people for _ in range(LOOKS)]
    checked = _check(client, list(dict.fromkeys(pair for t in looks for pair in t.result())), points)
    versions = []  # [(moment, the point that tells it another way)]
    for (told, own), answer in checked.items():
        moment = next(m for m in moments if told in m["points"])
        if speakers[own] not in moment["mentioned"]:
            moment["mentioned"].append(speakers[own])
        if answer == "two versions":
            versions.append((moment, own))
    _join_versions(moments, versions, points)


def _join_versions(moments, versions, points):
    """versions: [(moment, the point that tells it another way)]. Both sides go into one moment with a difference."""
    by_id = {p["id"]: p for p in points}
    for moment, source in versions:
        home = next(m for m in moments if source in m["points"])
        first = next((m for m in moments if moment["points"][0] in m["points"]), None)
        sides = [source, moment["points"][0]]
        if first is not home:
            home["points"] += first["points"]
            home["differences"] += first["differences"]
            home["mentioned"] = list({*home["mentioned"], *first["mentioned"]})
            moments[:] = [m for m in moments if m is not first]
        if not any(set(sides) <= set(d["points"]) for d in home["differences"]):
            old = next((d for d in home["differences"] if set(sides) & set(d["points"])), None)
            both = list(dict.fromkeys((old["points"] if old else []) + sides))
            names = list(dict.fromkeys(by_id[i]["name"] for i in both))
            new = {"points": both, "note": f"{', '.join(names[:-1])} and {names[-1]} tell this differently."}
            home["differences"] = [d for d in home["differences"] if d is not old] + [new]
            home["summary"] = new["note"]  # either summary alone would take a side


def missed_by(person, moments, speakers):
    """(moments this person did not tell, differences this person is part of). speakers: {point id: person}."""
    missed = [m for m in moments if person not in {speakers[i] for i in m["points"]} and person not in m["mentioned"]]
    different = [(m, d) for m in moments for d in m["differences"] if person in {speakers[i] for i in d["points"]}]
    return missed, different
