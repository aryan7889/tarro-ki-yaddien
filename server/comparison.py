"""Compares the finished stories of one conversation. The AI only says which points tell of the same moment; plain code
here works out who missed what, each time someone looks, so it is always true for the stories that exist now."""
import json
import threading
import time
import uuid
from collections import defaultdict

import config
import moments

from server import db

WAITS = (0, 5, 20)  # seconds before each try
METHOD = 2  # raise it when comparing gets better: older comparisons are then made again, once, when the server starts

_locks = defaultdict(threading.Lock)  # one conversation is compared once at a time; others do not wait for it


def compare(points):
    """What the AI does. Tests replace it."""
    return moments.group(config.get_client(), points)


def stories(con, conversation_id):
    """The newest finished recording of every member who has one."""
    return con.execute("""SELECT r.id, m.id AS member_id, p.name FROM members m JOIN people p ON p.id = m.person_id
                          JOIN recordings r ON r.id = (SELECT id FROM recordings WHERE member_id = m.id AND status = 'ready'
                                                       ORDER BY created_at DESC LIMIT 1)
                          WHERE m.conversation_id = ? ORDER BY m.rowid""", (conversation_id,)).fetchall()


def _points(con, conversation_id):
    """Every point of every finished story, with who said it and how far into the story it comes."""
    found = []
    for story in stories(con, conversation_id):
        rows = con.execute("SELECT id, text FROM points WHERE recording_id = ? ORDER BY position", (story["id"],)).fetchall()
        found += [{"key": r["id"], "person": story["id"], "name": story["name"], "text": r["text"], "place": n / len(rows)}
                  for n, r in enumerate(rows)]
    return [{"id": f"p{n}", **p} for n, p in enumerate(found, 1)]


def _latest(con, conversation_id, status=None):
    return con.execute("SELECT * FROM comparisons WHERE conversation_id = ? AND (? IS NULL OR status = ?) ORDER BY version DESC LIMIT 1",
                       (conversation_id, status, status)).fetchone()


def status(con, conversation_id):
    """none, comparing, ready or failed. With fewer than two stories there is nothing to compare."""
    newest = _latest(con, conversation_id)
    return newest["status"] if newest and len(stories(con, conversation_id)) > 1 else "none"


# ---------- making one ----------

def begin(con, conversation_id):
    """A new version, unless one is already waiting to start."""
    newest = _latest(con, conversation_id)
    if not newest or newest["status"] != "comparing":
        con.execute("INSERT INTO comparisons VALUES (?,?,?,'comparing',?,?)",
                    (uuid.uuid4().hex, conversation_id, newest["version"] + 1 if newest else 1, time.time(), METHOD))


def when_everyone_is_ready(conversation_id):
    """Starts by itself after the last story, and again after every later change. Until then the host can start it."""
    with db.connect() as con:
        row = con.execute("SELECT count(*) AS n, type FROM members JOIN conversations c ON c.id = conversation_id WHERE c.id = ?",
                          (conversation_id,)).fetchone()
        ready = len(stories(con, conversation_id))
        if row["type"] != "memory" or ready < 2 or (ready < row["n"] and not _latest(con, conversation_id)):
            return
        begin(con, conversation_id)
    run(conversation_id)


def _patiently(points):
    for wait in WAITS:
        time.sleep(wait)
        try:
            return compare(points)
        except Exception as error:
            print(f"a comparison failed: {type(error).__name__}")
    return None


def run(conversation_id):
    """Compares until the result fits the stories as they are now: someone may finish while we work."""
    with _locks[conversation_id]:
        while True:
            with db.connect() as con:
                version = _latest(con, conversation_id, "comparing")
                if not version:
                    return  # another run has already done this one
                points = _points(con, conversation_id)
                if len({p["person"] for p in points}) < 2:
                    con.execute("DELETE FROM comparisons WHERE conversation_id = ?", (conversation_id,))
                    return
            found = _patiently(points)
            with db.connect() as con:
                if [p["key"] for p in _points(con, conversation_id)] != [p["key"] for p in points]:
                    continue
                if found is None:  # the last good version stays
                    con.execute("UPDATE comparisons SET status = 'failed' WHERE id = ?", (version["id"],))
                    return
                _save(con, version["id"], found, {p["id"]: p["key"] for p in points})
                con.execute("DELETE FROM comparisons WHERE conversation_id = ? AND id != ?", (conversation_id, version["id"]))
                con.execute("UPDATE comparisons SET status = 'ready' WHERE id = ?", (version["id"],))
                return


def _save(con, comparison_id, found, keys):
    for position, m in enumerate(found, 1):
        moment_id = uuid.uuid4().hex
        con.execute("INSERT INTO moments VALUES (?,?,?,?,?)", (moment_id, comparison_id, m["summary"], position, len(m["points"])))
        con.executemany("INSERT INTO moment_points VALUES (?,?)", [(moment_id, keys[i]) for i in m["points"]])
        con.executemany("INSERT INTO moment_mentions VALUES (?,?)", [(moment_id, recording) for recording in m["mentioned"]])
        con.executemany("INSERT INTO differences VALUES (?,?,?,?)", [
            (uuid.uuid4().hex, moment_id, d["note"], json.dumps([keys[i] for i in d["points"]])) for d in m["differences"]])


def resume_unfinished():
    """Comparisons the server stopped in the middle of or made with an older method, and conversations that were complete
    before there were any."""
    with db.connect() as con:
        for r in con.execute("SELECT conversation_id FROM comparisons GROUP BY conversation_id HAVING max(method) < ?", (METHOD,)).fetchall():
            begin(con, r["conversation_id"])  # the old one stays on the screen until the new one is ready
        half = [r["conversation_id"] for r in con.execute("SELECT DISTINCT conversation_id FROM comparisons WHERE status = 'comparing'")]
        none = [r["id"] for r in con.execute("SELECT id FROM conversations WHERE id NOT IN (SELECT conversation_id FROM comparisons)")]
    for conversation_id in half:
        run(conversation_id)
    for conversation_id in none:
        when_everyone_is_ready(conversation_id)


# ---------- reading one ----------

def _moments(con, conversation_id):
    """The last good comparison, with only the points that still exist."""
    version = _latest(con, conversation_id, "ready")
    found = []
    for m in con.execute("SELECT * FROM moments WHERE comparison_id = ? ORDER BY position", (version["id"] if version else "",)).fetchall():
        points = con.execute("""SELECT p.id, p.text, p.recording_id, r.member_id FROM moment_points mp JOIN points p ON p.id = mp.point_id
                                JOIN recordings r ON r.id = p.recording_id WHERE mp.moment_id = ? ORDER BY r.member_id, p.position""",
                             (m["id"],)).fetchall()
        if not points:
            continue
        whole = len(points) == m["told"]
        found.append({
            "id": m["id"], "summary": m["summary"] if whole else points[0]["text"],
            "points": [p["id"] for p in points], "speakers": {p["id"]: p["recording_id"] for p in points},
            "shown": {p["id"]: {"id": p["id"], "member_id": p["member_id"], "text": p["text"], "clip_url": f"/api/points/{p['id']}/clip"}
                      for p in points},
            "mentioned": [r["recording_id"] for r in con.execute("SELECT recording_id FROM moment_mentions WHERE moment_id = ?", (m["id"],))],
            "differences": [{"id": d["id"], "note": d["note"], "points": json.loads(d["point_ids"])} for d in con.execute(
                "SELECT * FROM differences WHERE moment_id = ?", (m["id"],))] if whole else []})
    return found


def missed(con, conversation_id, member_id):
    """included is False for someone without a finished story, or whose story is newer than the comparison: otherwise
    everything would count as missed."""
    found = _moments(con, conversation_id)
    speakers = {i: r for m in found for i, r in m["speakers"].items()}
    mine = next((s["id"] for s in stories(con, conversation_id) if s["member_id"] == member_id), None)
    if mine not in speakers.values() or len(set(speakers.values())) < 2:
        return {"included": False, "missed": [], "different": []}
    gone, different = moments.missed_by(mine, found, speakers)
    return {"included": True,
            "missed": [{"id": m["id"], "summary": m["summary"], "points": [m["shown"][i] for i in m["points"]]} for m in gone],
            "different": [{"id": d["id"], "note": d["note"], "points": [m["shown"][i] for i in d["points"]]}
                          for m, d in different]}
