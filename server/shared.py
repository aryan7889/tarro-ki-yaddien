"""The shared postcard: every moment of the whole conversation once, with everyone who told it, in their own words. Plain code
puts it together each time someone looks. The AI only designs the picture on its cover, once per comparison."""
import time
import uuid

from server import cards, comparison, db

MOST = 24  # moments the designer reads for the picture; more would only make it slow


def in_order(stories):
    """One order for everything that was told. stories: [[moment id, ...] as each person told them]. The fullest story leads, and
    what only others told comes right after the moment they told before it."""
    line = []
    for told in sorted(stories, key=lambda s: -len(set(s))):
        at = 0
        for moment in told:
            if moment in line:
                at = line.index(moment) + 1
            else:
                line.insert(at, moment)
                at += 1
    return line


def moments(con, conversation_id):
    """{stories: the members whose story is in it, moments: [{id, points, different, not_told}]}. not_told leaves out anyone who
    may have mentioned it in passing. The AI's summaries are not in it: they can be wrong, and a person's words cannot."""
    found = {m["id"]: m for m in comparison.moments_of(con, conversation_id)}
    home = {i: m["id"] for m in found.values() for i in m["points"]}
    member = {s["id"]: s["member_id"] for s in comparison.stories(con, conversation_id)}
    speakers = {r for m in found.values() for r in m["speakers"].values()}
    compared = [s for s in member if s in speakers]  # a story newer than the comparison is not "missing" anything
    if len(compared) < 2:
        return {"stories": [], "moments": []}
    told = [[home[r["id"]] for r in con.execute("SELECT id FROM points WHERE recording_id = ? ORDER BY position", (s,)) if r["id"] in home]
            for s in compared]
    return {"stories": [member[s] for s in compared], "moments": [
        {"id": m["id"], "points": sorted(m["shown"].values(), key=lambda p: -len(p["text"])), "different": bool(m["differences"]),
         "not_told": [member[s] for s in compared if s not in m["speakers"].values() and s not in m["mentioned"]]}
        for m in (found[i] for i in in_order(told))]}


def postcard(con, conversation_id):
    look = con.execute("SELECT status, openui_text FROM card_designs WHERE conversation_id = ? AND card_type = 'shared'", (conversation_id,)).fetchone()
    return {**moments(con, conversation_id), "design": {"openui": look["openui_text"], "status": look["status"]} if look else None}


def _agreed(con, conversation_id):
    """The picture shows only these. Drawing rain when someone says there was none would take a side."""
    return [m for m in moments(con, conversation_id)["moments"] if not m["different"]][:MOST]


def content(con, design):
    """What the designer reads: the fullest words for each moment."""
    told = _agreed(con, design["conversation_id"])
    title = con.execute("SELECT title FROM conversations WHERE id = ?", (design["conversation_id"],)).fetchone()["title"]
    return title, {f"p{n}": m["points"][0]["text"] for n, m in enumerate(told, 1)}


def design(conversation_id):
    """The picture of the newest comparison, made once. The postcard works without it."""
    with db.connect() as con:
        newest = con.execute("SELECT id FROM comparisons WHERE conversation_id = ? AND status = 'ready' ORDER BY version DESC LIMIT 1", (conversation_id,)).fetchone()
        if not newest or not _agreed(con, conversation_id):
            return
        con.execute("DELETE FROM card_designs WHERE conversation_id = ? AND card_type = 'shared' AND source_id != ?", (conversation_id, newest["id"]))
        design_id = uuid.uuid4().hex
        if not con.execute("""INSERT OR IGNORE INTO card_designs (id, conversation_id, card_type, source_id, person_id, status, created_at)
                              SELECT ?, conversation_id, 'shared', ?, person_id, 'designing', ? FROM members WHERE conversation_id = ? ORDER BY rowid LIMIT 1""",
                           (design_id, newest["id"], time.time(), conversation_id)).rowcount:
            return
    cards.remake(design_id)


def resume_unfinished():
    """Comparisons from before there was a shared postcard. A design that was stopped halfway is finished in cards.py."""
    with db.connect() as con:
        none = [r["conversation_id"] for r in con.execute("""SELECT DISTINCT conversation_id FROM comparisons WHERE status = 'ready'
                  AND conversation_id NOT IN (SELECT conversation_id FROM card_designs WHERE card_type = 'shared')""")]
    for conversation_id in none:
        design(conversation_id)
