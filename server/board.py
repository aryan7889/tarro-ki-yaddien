"""The "What I missed" board: one person's notes, worked out each time someone looks. Every note comes from points that really
were said, and the page shows who said them, when, and the sentences around them. The AI's own summaries are never used: one
once said whose pocket was picked, and it was the wrong person. Nothing here says who is right."""
import hashlib
import time

from server import comparison

MARKS = ("remembered", "unclear", "dismissed")


def _key(kind, points):
    """The same note keeps its mark when the stories are compared again. It is a hash, so it holds no words of a deleted story."""
    return hashlib.sha256("|".join([kind, *sorted(points)]).encode()).hexdigest()[:24]


def _between(mine, moment, moments, order):
    """Someone who told this moment between two others that this person did tell, in the same order. That is only the order of the
    telling, and the page says so. order: {recording: [its points as they were told]}. Returns {member_id, before, after} or None."""
    home = {i: m for m in moments for i in m["points"]}
    place = {i: n for n, i in enumerate(order[mine])}

    def told_by_me(point):
        return min((i for i in home[point]["points"] if i in place), key=place.get, default=None) if point in home else None
    for point in moment["points"]:
        line = order[moment["speakers"][point]]
        at = line.index(point)
        before = next((i for i in map(told_by_me, reversed(line[:at])) if i), None)
        after = next((i for i in map(told_by_me, line[at + 1:]) if i), None)
        if before and after and place[before] < place[after]:
            return {"member_id": moment["shown"][point]["member_id"], "before": before, "after": after}
    return None


def _proof(con, point):
    """Where in the recording it was said, with the sentence before and after. The words are as they were heard."""
    p = con.execute("SELECT recording_id, start_sec, end_sec FROM points WHERE id = ?", (point,)).fetchone()
    heard = con.execute("SELECT text, start_sec, end_sec FROM sentences WHERE recording_id = ? ORDER BY number", (p["recording_id"],)).fetchall()
    said = [n for n, s in enumerate(heard) if p["start_sec"] <= (s["start_sec"] + s["end_sec"]) / 2 <= p["end_sec"]]
    around = range(max(said[0] - 1, 0), min(said[-1] + 2, len(heard))) if said else []
    return {"start_sec": p["start_sec"], "excerpt": [{"text": heard[n]["text"], "said": n in said} for n in around]}


def notes(con, conversation_id, member_id, viewer):
    """kind: missed, detail (a small one), gap (told between two moments this person told), different, or open (nobody told the rest).
    text: the words of the first person who told it.
    important: more than one person told it. The marks are only for the person whose board it is."""
    found = comparison.missed(con, conversation_id, member_id)
    if not found["included"]:
        return {"included": False, "notes": []}
    moments = comparison.moments_of(con, conversation_id)
    by_id = {m["id"]: m for m in moments}
    shown = {i: p for m in moments for i, p in m["shown"].items()}
    stories = comparison.stories(con, conversation_id)
    mine = next(s["id"] for s in stories if s["member_id"] == member_id)
    order = {s["id"]: [r["id"] for r in con.execute("SELECT id FROM points WHERE recording_id = ? ORDER BY position", (s["id"],))] for s in stories}
    marks = {r["note_key"]: r["mark"] for r in con.execute("SELECT note_key, mark FROM note_marks WHERE member_id = ?", (member_id,))} if viewer == member_id else {}

    def note(kind, points, **more):
        key = _key(more.get("ask", "") + ("missed" if kind in ("detail", "gap") else kind), points)
        return {"key": key, "kind": kind, "text": shown[points[0]]["text"], "important": False, "mark": marks.get(key), "between": None, "ask": None,
                "points": [{**shown[i], **_proof(con, i)} for i in points], **more}
    all_notes = [note("different", [p["id"] for p in d["points"]]) for d in found["different"]]
    for m in found["missed"]:
        moment = by_id[m["id"]]
        if moment["differences"]:  # the others do not agree about it, so one version alone would take a side
            all_notes += [note("different", d["points"]) for d in moment["differences"]]
            continue
        between = None if moment["kind"] == "detail" else _between(mine, moment, moments, order)
        if between:
            between = {**between, "before": shown[between["before"]], "after": shown[between["after"]]}
        all_notes.append(note("detail" if moment["kind"] == "detail" else "gap" if between else "missed", moment["points"],
                              between=between, important=len(set(moment["speakers"].values())) > 1))
    all_notes += [note("open", [o["point_id"]], ask=o["ask"])
                  for o in comparison.open_ends_of(con, conversation_id) if o["point_id"] in shown]
    return {"included": True, "notes": all_notes}


def mark(con, conversation_id, member_id, key, value):
    """False when there is no such note on this person's board. value None takes the mark away."""
    if key not in {n["key"] for n in notes(con, conversation_id, member_id, member_id)["notes"]}:
        return False
    con.execute("DELETE FROM note_marks WHERE member_id = ? AND note_key = ?", (member_id, key))
    if value:
        con.execute("INSERT INTO note_marks VALUES (?,?,?,?)", (member_id, key, value, time.time()))
    return True
