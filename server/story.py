"""From a stored recording to points: convert, transcribe, split into sentences, find the points, cut their clips.
Runs in the background, once per recording. One person's problem never touches anyone else's story."""
import json
import shutil
import tempfile
import time
import uuid
from pathlib import Path

import clips
import config
import points
import transcribe

from server import audio, cards, comparison, db, scrapbook, shared

LONGEST = 2 * 3600   # Sarvam's limit for one file
SILENCE = -50        # dB; not even whispering is quieter than this
WAITS = (0, 5, 20)   # seconds before each try

UNREADABLE = "We could not read this recording."
NOTHING_HEARD = "We could not hear a story. Check that the microphone is on and close to you, then record again."
TOO_LONG = "This recording is longer than 2 hours. Record a shorter story."
NOT_PREPARED = "Your recording is safe, but its points could not be prepared."
FINAL = {NOTHING_HEARD, TOO_LONG}  # trying again with the same recording cannot help


class Problem(Exception):
    """Something to tell the speaker."""


class Gone(Exception):
    """The recording was deleted while we worked on it."""


def _update(recording_id, **values):
    with db.connect() as con:
        if not con.execute(f"UPDATE recordings SET {', '.join(f'{name} = ?' for name in values)} WHERE id = ?",
                           (*values.values(), recording_id)).rowcount:
            raise Gone


# ---------- the two jobs Sarvam does. Tests replace them ----------

def transcriber(sound, language):
    """Words with times. The batch API has its own names for two of the languages."""
    language = {"auto": "unknown", "or-IN": "od-IN"}.get(language, language)
    with tempfile.TemporaryDirectory() as folder:
        transcribe.run_job(config.get_client(), "story", sound, Path(folder), language)
        return json.loads((Path(folder) / "raw.json").read_text(encoding="utf-8")).get("words") or []


def story_model(name, sentences):
    return points.find(config.get_client(), name, sentences)


# ---------- the steps ----------

def _patiently(work):
    """Tries again twice."""
    for wait in WAITS:
        time.sleep(wait)
        try:
            return work()
        except points.NoStory:
            raise
        except Exception as error:
            problem = error
            print(f"a try failed: {type(error).__name__}")
    raise problem


def _playable(row):
    if row["playback_path"]:  # an earlier try came this far
        return row["duration_sec"]
    try:
        playback, length = audio.make_playable(row["original_path"])
    except Exception as error:
        raise Problem(UNREADABLE) from error
    try:
        _update(row["id"], playback_path=playback, duration_sec=length)
    except Gone:
        (audio.folder() / playback).unlink(missing_ok=True)
        raise
    return length


def _sentences(row):
    """What was said. It is kept, so trying again after a later problem uses no new credits."""
    with db.connect() as con:
        kept = con.execute("SELECT number, text, start_sec AS start, end_sec AS end FROM sentences "
                           "WHERE recording_id = ? ORDER BY number", (row["id"],)).fetchall()
    if kept:
        return [dict(s) for s in kept]
    with tempfile.TemporaryDirectory() as folder:
        sound = Path(folder) / "story.flac"
        if audio.make_transcribable(row["original_path"], sound) < SILENCE:
            raise points.NoStory
        found = points.sentences(_patiently(lambda: transcriber(sound, row["language"])))
    if not found:
        raise points.NoStory
    with db.connect() as con:
        if not con.execute("SELECT 1 FROM recordings WHERE id = ?", (row["id"],)).fetchone():
            raise Gone
        con.executemany("INSERT INTO sentences VALUES (?,?,?,?,?,?)",
                        [(uuid.uuid4().hex, row["id"], s["number"], s["text"], s["start"], s["end"]) for s in found])
    return found


def _points(row, length):
    sentences = _sentences(row)
    title, found = _patiently(lambda: story_model(row["name"], sentences))
    # Up to 0.3 s more on each side, but never into the sentence before or after.
    times = [clips.padded_times(sentences, p["first"] - 1, p["last"] - 1, length) for p in found]
    folder = db.DATA / "clips" / row["id"]
    shutil.rmtree(folder, ignore_errors=True)  # left over from a try that stopped halfway
    folder.mkdir()
    names = [f"{uuid.uuid4().hex}.mp3" for _ in found]
    audio.cut_clips(row["original_path"], times, [folder / n for n in names])
    return title, [(uuid.uuid4().hex, row["id"], n, p["text"], start, end, f"{row['id']}/{name}")
                   for n, (p, (start, end), name) in enumerate(zip(found, times, names), 1)]


def _finish(row, title, found):
    """Everything appears together. A new recording replaces the old one only now, when it is ready."""
    with db.connect() as con:
        if not con.execute("UPDATE recordings SET status = 'ready', error = NULL, title = ?, edited = 0 WHERE id = ?",
                           (title, row["id"])).rowcount:
            raise Gone
        con.execute("DELETE FROM points WHERE recording_id = ?", (row["id"],))
        con.execute("DELETE FROM card_designs WHERE source_id = ?", (row["id"],))
        con.execute("DELETE FROM scrapbooks WHERE recording_id = ?", (row["id"],))
        con.executemany("INSERT INTO points VALUES (?,?,?,?,?,?,?)", found)
        old = con.execute("SELECT * FROM recordings WHERE member_id = ? AND created_at < ?",
                          (row["member_id"], row["created_at"])).fetchall()
        con.executemany("DELETE FROM recordings WHERE id = ?", [(o["id"],) for o in old])
    for o in old:
        audio.remove(o)


def process(recording_id):
    with db.connect() as con:
        row = con.execute("""SELECT r.*, p.name, m.conversation_id FROM recordings r JOIN members m ON m.id = r.member_id
                             JOIN people p ON p.id = m.person_id WHERE r.id = ?""", (recording_id,)).fetchone()
    if not row:
        return
    try:
        try:
            length = _playable(row)
            if length > LONGEST:
                raise Problem(TOO_LONG)
            _finish(row, *_points(row, length))
        except points.NoStory:
            raise Problem(NOTHING_HEARD) from None
        except (Gone, Problem):
            raise
        except Exception as error:
            print(f"recording {recording_id} failed: {type(error).__name__}")
            raise Problem(NOT_PREPARED) from None
    except Problem as problem:
        try:
            _update(recording_id, status="failed", error=str(problem))
        except Gone:
            audio.remove(row)
    except Gone:
        audio.remove(row)
    else:
        cards.design(recording_id)  # the words and voices are saved, so a design problem can block nothing
        scrapbook.make(recording_id)
        comparison.when_everyone_is_ready(row["conversation_id"])


def resume_unfinished():
    """Recordings that were being processed when the server stopped."""
    with db.connect() as con:
        ids = [r["id"] for r in con.execute("""SELECT r.id FROM recordings r JOIN members m ON m.id = r.member_id
               JOIN conversations c ON c.id = m.conversation_id WHERE r.status = 'processing' AND c.type = 'memory'""")]
    for recording_id in ids:
        process(recording_id)
    cards.resume_unfinished()
    scrapbook.resume_unfinished()
    comparison.resume_unfinished()
    shared.resume_unfinished()
