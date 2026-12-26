"""Notes on a board: one person speaks about many. A note becomes lines, and each line gets the people it is for.
Only its speaker sees the note here. server/private.py gives the lines to their people."""
import json
import shutil
import tempfile
import uuid
from pathlib import Path

import clips
import config
import points
import sorter
import transcribe

from server import audio, db, private, story

NOTHING_HEARD = "We could not hear anyone. Check that the microphone is on and close to you, then record again."
TOO_LONG = "This recording is longer than 2 hours. Record a shorter note."
NOT_PREPARED = "Your recording is safe, but it could not be sorted."
FINAL = {NOTHING_HEARD, TOO_LONG}  # trying again with the same recording cannot help


def sort(speaker, people, words):
    """Tests replace it."""
    return sorter.sort(config.get_client(), speaker, people, words)


def receivers(con, conversation_id, speaker_id):
    """Everyone on the board except the person who spoke. A relation is what the host calls them."""
    rows = con.execute("""SELECT p.*, h.name AS host FROM members m JOIN people p ON p.id = m.person_id
                          JOIN conversations c ON c.id = m.conversation_id JOIN people h ON h.id = c.host_id
                          WHERE c.id = ? AND p.id != ? ORDER BY m.rowid""", (conversation_id, speaker_id)).fetchall()
    return {p["id"]: {"name": p["name"], "other_names": json.loads(p["other_names"]),
                      "relation": p["relation"] and f"{p['host']}'s {p['relation']}"} for p in rows}


# ---------- from a recording to lines ----------

def _words(row):
    """Every word with its time. They are kept, so trying again uses no new transcription credits."""
    with db.connect() as con:
        kept = con.execute("SELECT text, start_sec AS start, end_sec AS end FROM words WHERE recording_id = ? ORDER BY number",
                           (row["id"],)).fetchall()
    if kept:
        return [dict(w) for w in kept]
    with tempfile.TemporaryDirectory() as folder:
        sound = Path(folder) / "note.flac"
        if audio.make_transcribable(row["original_path"], sound) < story.SILENCE:
            raise points.NoStory
        heard = story._patiently(lambda: story.transcriber(sound, row["language"]))
    words = [{"text": w["text"].strip(), "start": w.get("start"), "end": w.get("end")} for w in heard if w["text"].strip()]
    if not any(transcribe.is_timed(w) for w in words):
        raise points.NoStory
    with db.connect() as con:
        if not con.execute("SELECT 1 FROM recordings WHERE id = ?", (row["id"],)).fetchone():
            raise story.Gone
        con.executemany("INSERT INTO words VALUES (?,?,?,?,?)",
                        [(row["id"], n, w["text"], w["start"], w["end"]) for n, w in enumerate(words)])
    return words


def _sorted(row, words):
    """Who gets which line. If the AI fails completely, the speaker sorts the whole note by hand."""
    with db.connect() as con:
        people = receivers(con, row["conversation_id"], row["person_id"])
    refs = {f"p{n}": person_id for n, person_id in enumerate(people, 1)}
    try:
        lines = story._patiently(lambda: sort(row["name"], {ref: people[i] for ref, i in refs.items()}, words))
    except Exception as error:
        print(f"note {row['id']} is not sorted: {type(error).__name__}")
        lines = sorter.by_hand(words)
    return [{**line, "people": [refs[ref] for ref in line["people"]]} for line in lines]


def _times(words, line, length):
    """0.3 s more on each side, but never into a neighbour's word, because that may be for someone else. Where the time
    of the neighbouring word is not known, nothing is added."""
    first, last = line["from"], line["to"]
    start, end = clips.padded_times(words, first, last, length)
    said = clips.speech_times(words, first, last)
    if first and not transcribe.is_timed(words[first - 1]):
        start = said[0]
    if last + 1 < len(words) and not transcribe.is_timed(words[last + 1]):
        end = said[1]
    return start, end


def _make(row, length):
    words = _words(row)
    lines = _sorted(row, words)
    times = [_times(words, line, length) for line in lines]
    folder = db.DATA / "clips" / row["id"]
    shutil.rmtree(folder, ignore_errors=True)  # left over from a try that stopped halfway
    folder.mkdir()
    names = [f"{uuid.uuid4().hex}.mp3" for _ in lines]
    audio.cut_clips(row["original_path"], times, [folder / n for n in names])
    with db.connect() as con:
        if not con.execute("UPDATE recordings SET status = 'ready', error = NULL WHERE id = ?", (row["id"],)).rowcount:
            raise story.Gone
        con.execute("DELETE FROM board_lines WHERE recording_id = ?", (row["id"],))
        for n, (line, (start, end), name) in enumerate(zip(lines, times, names), 1):
            line_id = uuid.uuid4().hex
            text = " ".join(w["text"] for w in words[line["from"]:line["to"] + 1])
            con.execute("INSERT INTO board_lines VALUES (?,?,?,?,?,?,?,?,?,?,0)",
                        (line_id, row["id"], n, text, start, end, f"{row['id']}/{name}",
                         "ready" if line["people"] else "held", line["why"], line["named"]))
            con.executemany("INSERT INTO line_people (line_id, person_id) VALUES (?, ?)", [(line_id, p) for p in line["people"]])
        if row["type"] in ("family", "friends"):  # on a work board nothing leaves before the manager taps Send all
            private.send(con, row["id"], receivers(con, row["conversation_id"], row["person_id"]))


def process(recording_id):
    with db.connect() as con:
        row = con.execute("""SELECT r.*, p.name, p.id AS person_id, m.conversation_id, c.type FROM recordings r
                             JOIN members m ON m.id = r.member_id JOIN people p ON p.id = m.person_id
                             JOIN conversations c ON c.id = m.conversation_id WHERE r.id = ?""",
                          (recording_id,)).fetchone()
    if not row:
        return
    try:
        try:
            length = story._playable(row)
            if length > story.LONGEST:
                raise story.Problem(TOO_LONG)
            _make(row, length)
        except points.NoStory:
            raise story.Problem(NOTHING_HEARD) from None
        except (story.Gone, story.Problem):
            raise
        except Exception as error:
            print(f"note {recording_id} failed: {type(error).__name__}")
            raise story.Problem(NOT_PREPARED) from None
    except story.Problem as problem:
        try:
            story._update(recording_id, status="failed", error=str(problem))
        except story.Gone:
            audio.remove(row)
    except story.Gone:
        audio.remove(row)
    else:
        private.design(recording_id)


def resume_unfinished():
    """Notes that were being sorted when the server stopped."""
    with db.connect() as con:
        ids = [r["id"] for r in con.execute("""SELECT r.id FROM recordings r JOIN members m ON m.id = r.member_id
               JOIN conversations c ON c.id = m.conversation_id WHERE r.status = 'processing' AND c.type != 'memory'""")]
    for recording_id in ids:
        process(recording_id)
    private.design()


# ---------- the speaker's side ----------

def notes(con, member_id):
    """One person's own notes, newest first."""
    rows = con.execute("""SELECT r.*, (SELECT count(*) FROM board_lines l WHERE l.recording_id = r.id AND l.status = 'held') AS held,
                            (SELECT count(*) FROM board_lines l WHERE l.recording_id = r.id AND l.status = 'ready') AS unsent
                          FROM recordings r WHERE member_id = ? ORDER BY created_at DESC""", (member_id,)).fetchall()
    return [{"id": r["id"], "created_at": r["created_at"], "status": r["status"], "error": r["error"], "held": r["held"], "unsent": r["unsent"],
             "playable": r["playback_path"] is not None, "can_retry": r["status"] == "failed" and r["error"] not in FINAL}
            for r in rows]


def lines(con, recording_id):
    """has: who has the line on their card now. people: who it is for; on a work board it may still wait for Send all."""
    got, has = {}, {}
    for r in con.execute("""SELECT line_id, person_id, delivered_at FROM line_people JOIN board_lines l ON l.id = line_id
                            WHERE recording_id = ? AND taken_back_at IS NULL""", (recording_id,)):
        got.setdefault(r["line_id"], []).append(r["person_id"])
        if r["delivered_at"] is not None:
            has.setdefault(r["line_id"], []).append(r["person_id"])
    return [{"id": r["id"], "text": r["text"], "people": got.get(r["id"], []), "has": has.get(r["id"], []), "status": r["status"], "why": r["why"],
             "named": r["named"], "clip_url": f"/api/lines/{r['id']}/clip"}
            for r in con.execute("SELECT * FROM board_lines WHERE recording_id = ? ORDER BY number", (recording_id,))]

