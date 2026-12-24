"""Step C: word numbers -> times -> a piece of the original recording."""
import subprocess
from concurrent.futures import ThreadPoolExecutor

import config
import llm
import transcribe


def speech_times(words, start_word, end_word):
    """Start of the first timed word and end of the last timed word, or None."""
    timed = [w for w in words[start_word:end_word + 1] if transcribe.is_timed(w)]
    return (timed[0]["start"], timed[-1]["end"]) if timed else None


def complete_sentences(words, points, first, last):
    """Stretch each range to whole sentences, so a clip never begins or ends halfway.
    A range never grows into another point's words, and keeps its size if it would get too long."""
    for p in points:
        start, end = p["start_word"], p["end_word"]
        if not first <= start <= end <= last:
            continue  # check_range will report it
        taken = {i for q in points if q is not p for i in range(q["start_word"], q["end_word"] + 1)}
        while start > first and start - 1 not in taken and not transcribe.ends_sentence(words[start - 1]):
            start -= 1
        if p["start_word"] - start > config.MAX_STRETCH_WORDS:
            start = p["start_word"]  # no sentence end nearby, for example no punctuation
        while end < last and end + 1 not in taken and not transcribe.ends_sentence(words[end]):
            end += 1
        if end - p["end_word"] > config.MAX_STRETCH_WORDS:
            end = p["end_word"]
        times = speech_times(words, start, end)
        if times and times[1] - times[0] <= config.MAX_CLIP_SECONDS:
            p["start_word"], p["end_word"] = start, end


def check_range(words, start_word, end_word, label, first, last):
    """Reject a word range that cannot become a clip or leaves the part first-last."""
    if not first <= start_word <= end_word <= last:
        raise llm.InvalidAnswer(f"{label}: words {start_word}-{end_word} are not a valid range; "
                                f"use {first} to {last}, start first")
    count = end_word - start_word + 1
    if count < config.MIN_CLIP_WORDS:
        raise llm.InvalidAnswer(f"{label}: {count} words are too few to be a complete thought; use a wider range")
    times = speech_times(words, start_word, end_word)
    if times is None:
        raise llm.InvalidAnswer(f"{label}: no word in {start_word}-{end_word} has a time; use a wider range")
    if times[1] - times[0] > config.MAX_CLIP_SECONDS:
        raise llm.InvalidAnswer(f"{label}: words {start_word}-{end_word} are {count} words and "
                                f"{times[1] - times[0]:.1f} seconds; the limit is {config.MAX_CLIP_SECONDS} seconds. "
                                "Choose one shorter moment of at most 30 words")


def padded_times(words, start_word, end_word, audio_length):
    """Add up to 0.5 s on both sides, but stop at the neighbouring word and at the file's edges."""
    first, last = speech_times(words, start_word, end_word)
    before = [w["end"] for w in words[:start_word] if transcribe.is_timed(w)]
    after = [w["start"] for w in words[end_word + 1:] if transcribe.is_timed(w)]
    start = max(0, first - config.CLIP_PADDING, min(before[-1], first) if before else 0)
    end = min(audio_length, last + config.CLIP_PADDING, max(after[0], last) if after else audio_length)
    return start, end


def cut(audio, words, start_word, end_word, target):
    """Cut one clip out of the ORIGINAL recording. Returns what was cut, for the checks."""
    start, end = padded_times(words, start_word, end_word, config.audio_seconds(audio))
    target.parent.mkdir(parents=True, exist_ok=True)
    # Re-encoding to mp3 (never "-c copy") lets FFmpeg cut at the exact moment.
    result = subprocess.run(
        ["ffmpeg", "-y", "-v", "error", "-nostdin", "-ss", f"{start:.3f}", "-i", str(audio),
         "-t", f"{end - start:.3f}", "-vn", "-c:a", "libmp3lame", "-q:a", "2", str(target)],
        capture_output=True, text=True)
    if result.returncode != 0:
        raise RuntimeError(f"FFmpeg could not cut {target.name}: {result.stderr.strip()}")
    return {"file": target.relative_to(config.OUTPUT).as_posix(),
            "start": round(start, 3), "end": round(end, 3)}


def cut_all(recordings, transcripts, wanted, prefix):
    """wanted: [(speaker, name, range), ...]. Adds a "clip" to every range."""
    folder = config.OUTPUT / "clips"
    for old in folder.glob(f"{prefix}_*.mp3"):
        old.unlink()
    with ThreadPoolExecutor(4) as pool:
        jobs = [(r, pool.submit(cut, recordings[speaker], transcripts[speaker], r["start_word"], r["end_word"],
                                folder / f"{prefix}_{name}.mp3")) for speaker, name, r in wanted]
        for r, job in jobs:
            r["clip"] = job.result()


def cut_postcards(recordings, transcripts, cards):
    cut_all(recordings, transcripts,
            [(s, f"{s}_{n}", p) for s, points in cards.items() for n, p in enumerate(points, 1)], "card")


def cut_final(recordings, transcripts, items):
    """If both people spoke about something, one clip from each."""
    cut_all(recordings, transcripts,
            [(s, f"{n}_{s}", r) for n, item in enumerate(items, 1) for s, r in item["said"].items()], "final")
