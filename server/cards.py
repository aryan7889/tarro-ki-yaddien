"""Postcards: how each one looks. The AI designs it once with the postcard parts in web/src/postcard-library, a small Node
script checks the design with the same parts, and the text is kept, so a card looks the same every time it opens."""
import json
import os
import subprocess
import threading
import time
import uuid
from pathlib import Path

import cards as designer
import config

from server import audio, db

WEB = Path(__file__).resolve().parent.parent / "web"
PROMPT = WEB / "src" / "postcard-library" / "prompt.txt"
RECENT = 3  # a new card may not repeat the layout or colours of this many earlier ones

_one_at_a_time = threading.Lock()  # so that two people's cards made together also see each other's look


def _node(command, data):
    result = subprocess.run(["node", "scripts/postcard.ts", command], cwd=WEB, input=json.dumps(data), capture_output=True, text=True,
                            encoding="utf-8", timeout=60, check=True, env={**os.environ, "OPENUI_TELEMETRY_DISABLED": "1", "DO_NOT_TRACK": "1"})
    return json.loads(result.stdout)


def compose(content, check):
    """What the AI does. Tests replace it."""
    return designer.compose(config.get_client(), PROMPT.read_text(encoding="utf-8"), content, check)


def stickers():
    return _node("choices", None)["stickers"]


def photo_ref(photo_id):
    return f"photo-{photo_id[:8]}"  # the page makes the same short name


def _content(con, design):
    if design["card_type"] == "shared":
        from server import shared  # it uses this module too
        row, (title, points) = None, shared.content(con, design)
    elif design["card_type"] == "private":
        from server import private  # so does this one
        row, (title, points) = None, private.content(con, design)
    else:
        row = con.execute("SELECT title, original_path, levels FROM recordings WHERE id = ?", (design["source_id"],)).fetchone()
        title = row["title"]
        points = {f"p{p['position']}": p["text"] for p in con.execute(
            "SELECT position, text FROM points WHERE recording_id = ? ORDER BY position", (design["source_id"],))}
    message = design["card_type"] == "private"  # its designer reads this person's lines and nothing else
    photos = con.execute("SELECT id, caption FROM photos WHERE conversation_id = ? AND removed_at IS NULL AND caption != '' LIMIT 30",
                         (design["conversation_id"],)).fetchall()
    recent = con.execute("SELECT layout, colours FROM card_designs WHERE conversation_id = ? AND layout IS NOT NULL "
                         "ORDER BY created_at DESC LIMIT ?", (design["conversation_id"], RECENT)).fetchall()
    return row, {"title": title, "points": points,
                 "photos": {} if message else {photo_ref(p["id"]): p["caption"] for p in photos},
                 "message": message}, [dict(r) for r in recent]


def _make(design_id):
    """Fills in one design. Keeps the look a card already has if no new one can be made."""
    with _one_at_a_time:
        with db.connect() as con:
            design = con.execute("SELECT * FROM card_designs WHERE id = ?", (design_id,)).fetchone()
            if not design:
                return
            row, content, recent = _content(con, design)
        made = None
        try:
            if row and row["levels"] == "[]":
                levels = json.dumps(audio.loudness(row["original_path"]))
                with db.connect() as con:
                    con.execute("UPDATE recordings SET levels = ? WHERE id = ?", (levels, design["source_id"]))
            choices = _node("choices", None)
            content |= {k: [c for c in choices[k] if c not in [r[used] for r in recent]] for k, used in (("layouts", "layout"), ("colours", "colours"))}
            job = {"points": content["points"], "photos": list(content["photos"]), "avoid": recent}
            content["stickers"] = choices["stickers"]
            made = compose(content, lambda program, things: _node("check", {**job, "program": program, "things": things}))
        except Exception as error:
            print(f"design {design_id} failed: {type(error).__name__}")
        with db.connect() as con:
            if made:
                program, checked = made
                con.execute("""UPDATE card_designs SET remakes_left = remakes_left - (openui_text IS NOT NULL), openui_text = ?,
                               library_version = ?, layout = ?, colours = ?, status = 'ready', created_at = ? WHERE id = ?""",
                            (program, checked["version"], checked["look"]["layout"], checked["look"]["colours"], time.time(), design_id))
            else:
                con.execute("UPDATE card_designs SET status = CASE WHEN openui_text IS NULL THEN 'simple' ELSE 'ready' END WHERE id = ?",
                            (design_id,))


def design(recording_id):
    """The first design of a personal card."""
    with db.connect() as con:
        row = con.execute("""SELECT m.conversation_id, m.person_id FROM recordings r JOIN members m ON m.id = r.member_id
                             WHERE r.id = ? AND r.status = 'ready'""", (recording_id,)).fetchone()
        if not row:
            return
        design_id = uuid.uuid4().hex
        con.execute("""INSERT INTO card_designs (id, conversation_id, card_type, source_id, person_id, status, created_at)
                       VALUES (?, ?, 'personal', ?, ?, 'designing', ?)""",
                    (design_id, row["conversation_id"], recording_id, row["person_id"], time.time()))
    _make(design_id)


remake = _make


def resume_unfinished():
    """Designs that the server stopped in the middle of, and stories that were ready before there were postcards."""
    with db.connect() as con:
        half = [r["id"] for r in con.execute("SELECT id FROM card_designs WHERE status = 'designing'")]
        none = [r["id"] for r in con.execute("SELECT id FROM recordings WHERE status = 'ready' AND id IN (SELECT recording_id FROM points) "
                                             "AND id NOT IN (SELECT source_id FROM card_designs)")]
    for design_id in half:
        _make(design_id)
    for recording_id in none:
        design(recording_id)


def personal(con, conversation_id):
    """Every member's newest story that is ready, in the order of the members."""
    from server import scrapbook  # it uses this module too
    found = []
    for r in con.execute("""SELECT r.*, m.id AS mid FROM members m JOIN recordings r ON r.id = (
                              SELECT id FROM recordings WHERE member_id = m.id AND status = 'ready' ORDER BY created_at DESC LIMIT 1)
                            WHERE m.conversation_id = ? ORDER BY m.rowid""", (conversation_id,)).fetchall():
        points = con.execute("SELECT id, position, text FROM points WHERE recording_id = ? ORDER BY position", (r["id"],)).fetchall()
        look = con.execute("SELECT * FROM card_designs WHERE source_id = ? AND card_type = 'personal'", (r["id"],)).fetchone()
        found.append({
            "recording_id": r["id"], "member_id": r["mid"], "title": r["title"], "levels": json.loads(r["levels"]),
            "full_url": f"/api/recordings/{r['id']}/audio",
            "scrapbook": scrapbook.saved(con, r["id"]),
            "points": [{"ref": f"p{p['position']}", "text": p["text"], "clip_url": f"/api/points/{p['id']}/clip"} for p in points],
            "design": {"id": look["id"], "openui": look["openui_text"], "status": look["status"], "remakes_left": look["remakes_left"]} if look else None})
    return found
