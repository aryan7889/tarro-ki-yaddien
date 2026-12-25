"""Keeps recordings. The original is stored unchanged; an MP3 is made for playback, because phones record in
different formats and not every phone can play every format."""
import array
import re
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


def _delete(path):
    """Windows refuses while someone is still listening or FFmpeg is reading, so wait a moment."""
    for _ in range(20):
        try:
            return path.unlink(missing_ok=True)
        except PermissionError:
            time.sleep(0.1)
    print("a deleted recording's file is still in use")


def remove(row):
    for name in (row["original_path"], row["playback_path"]):
        if name:
            _delete(folder() / name)
    shutil.rmtree(db.DATA / "clips" / row["id"], ignore_errors=True)


def seconds(path):
    result = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)],
                            capture_output=True, text=True, timeout=60)
    return float(result.stdout.strip())


# aresample fills places where a phone sent no sound, so every later moment keeps its time. Everything made from a
# recording goes through it, so the transcript, the playback and the clips share one clock.
EVEN = "aresample=async=1:first_pts=0"


def reading(original):
    """FFmpeg's arguments to read a stored original."""
    source = folder() / original
    with source.open("rb") as file:
        reader, _ = kind_of(file.read(16))
    return ["ffmpeg", "-y", "-v", "error", "-nostdin", "-f", reader, "-i", str(source)]


def run(command):
    return subprocess.run(command, capture_output=True, check=True, timeout=1800)


def make_playable(original):
    """Returns (MP3 name, length in seconds)."""
    target = folder() / f"{uuid.uuid4().hex}.mp3"
    try:
        run([*reading(original), "-map", "0:a:0", "-ac", "1", "-map_metadata", "-1", "-af", EVEN,
             "-c:a", "libmp3lame", "-q:a", "4", str(target)])
        length = seconds(target)
        if length < 0.5:
            raise ValueError("empty recording")
        return target.name, length
    except Exception:
        target.unlink(missing_ok=True)
        raise


def make_transcribable(original, target):
    """A small lossless mono file for Sarvam. Returns the loudest moment in dB."""
    run([*reading(original), "-map", "0:a:0", "-map_metadata", "-1", "-af", EVEN, "-ac", "1", "-ar", "16000",
         "-c:a", "flac", str(target)])
    heard = subprocess.run(["ffmpeg", "-v", "info", "-nostats", "-nostdin", "-i", str(target), "-af", "volumedetect",
                            "-f", "null", "-"], capture_output=True, text=True, timeout=600)
    loudest = re.search(r"max_volume: (-?[\d.]+) dB", heard.stderr)
    return float(loudest[1]) if loudest else -100.0


def loudness(original, count=48):
    """How loud each part of the recording is, from 0 to 1. The card draws its pattern from this."""
    heard = run([*reading(original), "-map", "0:a:0", "-ac", "1", "-af", f"{EVEN},aresample=8000,aeval=abs(val(0)),aresample=100",
                 "-f", "s16le", "-"]).stdout
    samples = array.array("h", heard[:len(heard) // 2 * 2])
    size = len(samples) / count
    parts = [samples[int(i * size):max(int(i * size) + 1, int((i + 1) * size))] for i in range(count)]
    means = [max(0, sum(p) / len(p)) if p else 0 for p in parts]
    top = max(means) or 1
    return [round((m / top) ** 0.6, 2) for m in means]


def cut_clips(original, times, targets):
    """One MP3 per (start, end), straight from the original. All are cut in one reading, so long stories stay quick."""
    for i in range(0, len(times), 40):
        some = times[i:i + 40]
        graph = f"[0:a:0]{EVEN},asplit={len(some)}" + "".join(f"[a{n}]" for n in range(len(some)))
        graph += "".join(f";[a{n}]atrim={start:.3f}:{end:.3f},asetpts=PTS-STARTPTS[c{n}]" for n, (start, end) in enumerate(some))
        outputs = [part for n, target in enumerate(targets[i:i + 40]) for part in
                   ("-map", f"[c{n}]", "-ac", "1", "-map_metadata", "-1", "-c:a", "libmp3lame", "-q:a", "2", str(target))]
        run([*reading(original), "-filter_complex", graph, *outputs])


def add(con, member_id, original, language):
    recording_id = uuid.uuid4().hex
    con.execute("INSERT INTO recordings (id, member_id, original_path, language, status, created_at) VALUES (?,?,?,?,?,?)",
                (recording_id, member_id, original, language, "processing", time.time()))
    return recording_id
