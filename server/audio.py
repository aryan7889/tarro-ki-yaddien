"""Keeps recordings. The original is stored unchanged; an MP3 is made for playback, because phones record in
different formats and not every phone can play every format."""
import shutil
import subprocess
import time
import uuid

from server import db

MAX_BYTES = 95 * 1024 * 1024  # a Cloudflare tunnel refuses uploads over 100 MB

# The first bytes decide how FFmpeg reads a file. Without this, a playlist dressed up as a recording could make
# FFmpeg open other files on this computer.
KINDS = [
    (0, b"\x1aE\xdf\xa3", "matroska", "webm"), (4, b"ftyp", "mov", "m4a"), (0, b"OggS", "ogg", "ogg"),
    (0, b"RIFF", "wav", "wav"), (0, b"ID3", "mp3", "mp3"), (0, b"\xff\xfb", "mp3", "mp3"), (0, b"\xff\xf3", "mp3", "mp3"),
    (0, b"\xff\xf1", "aac", "aac"), (0, b"\xff\xf9", "aac", "aac"), (0, b"fLaC", "flac", "flac"),
    (0, b"#!AMR", "amr", "amr"), (0, b"caff", "caf", "caf"),
]


def kind_of(head):
    """(FFmpeg reader, file ending) or None if this is not a known audio file."""
    return next(((reader, ending) for at, mark, reader, ending in KINDS if head[at:at + len(mark)] == mark), None)


def folder():
    return db.DATA / "recordings"


def store(upload):
    """Save an upload as it is. Returns its file name, or None if it is not audio or too large."""
    kind = kind_of(upload.file.read(16))
    upload.file.seek(0, 2)
    if not kind or upload.file.tell() > MAX_BYTES:
        return None
    upload.file.seek(0)
    name = f"{uuid.uuid4().hex}.{kind[1]}"
    with (folder() / name).open("wb") as target:
        shutil.copyfileobj(upload.file, target)
    return name


def remove(row):
    for name in (row["original_path"], row["playback_path"]):
        if name:
            (folder() / name).unlink(missing_ok=True)


def seconds(path):
    result = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)],
                            capture_output=True, text=True, timeout=60)
    return float(result.stdout.strip())


def make_playable(original):
    """Returns (MP3 name, length in seconds)."""
    source = folder() / original
    with source.open("rb") as file:
        reader, _ = kind_of(file.read(16))
    target = folder() / f"{uuid.uuid4().hex}.mp3"
    # aresample fills places where a phone sent no sound, so every later moment keeps its time.
    try:
        subprocess.run(["ffmpeg", "-y", "-v", "error", "-nostdin", "-f", reader, "-i", str(source), "-map", "0:a:0", "-ac", "1",
                        "-map_metadata", "-1", "-af", "aresample=async=1:first_pts=0", "-c:a", "libmp3lame", "-q:a", "4", str(target)],
                       capture_output=True, check=True, timeout=600)
        length = seconds(target)
        if length < 0.5:
            raise ValueError("empty recording")
        return target.name, length
    except Exception:
        target.unlink(missing_ok=True)
        raise


def process(recording_id):
    """The background job for one recording. A new recording replaces the old one only after this worked."""
    with db.connect() as con:
        row = con.execute("SELECT * FROM recordings WHERE id = ?", (recording_id,)).fetchone()
    if not row:
        return
    try:
        playback, length = make_playable(row["original_path"])
    except Exception as error:
        print(f"recording {recording_id} failed: {type(error).__name__}")
        with db.connect() as con:
            con.execute("UPDATE recordings SET status = 'failed', error = ? WHERE id = ?",
                        ("We could not read this recording.", recording_id))
        return
    with db.connect() as con:
        done = con.execute("UPDATE recordings SET status = 'saved', error = NULL, playback_path = ?, duration_sec = ? WHERE id = ?",
                           (playback, length, recording_id)).rowcount
        old = con.execute("SELECT * FROM recordings WHERE member_id = ? AND created_at < ?",
                          (row["member_id"], row["created_at"])).fetchall() if done else []
        con.executemany("DELETE FROM recordings WHERE id = ?", [(o["id"],) for o in old])
    if not done:  # deleted meanwhile
        (folder() / playback).unlink(missing_ok=True)
    for o in old:
        remove(o)


def resume_unfinished():
    """Recordings that were being processed when the server stopped."""
    with db.connect() as con:
        ids = [r["id"] for r in con.execute("SELECT id FROM recordings WHERE status = 'processing'")]
    for recording_id in ids:
        process(recording_id)


def add(con, member_id, original, language):
    recording_id = uuid.uuid4().hex
    con.execute("INSERT INTO recordings (id, member_id, original_path, language, status, created_at) VALUES (?,?,?,?,?,?)",
                (recording_id, member_id, original, language, "processing", time.time()))
    return recording_id
