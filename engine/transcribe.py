"""Step A: turn each recording into words with start and end times."""
import hashlib
import json
import shutil
from concurrent.futures import ThreadPoolExecutor

import config

JOB_SECONDS = 3600  # a long story in a busy hour
TRANSCRIPTS = config.OUTPUT / "transcripts"


class TooShort(Exception):
    """Too little speech. Asking the LLM for 3 points anyway would make it invent some."""


def _fingerprint(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def run_job(client, speaker, audio, folder, language=config.LANGUAGE):
    """One batch job per speaker, so two people's results can never be swapped. Writes folder/raw.json."""
    job = client.speech_to_text_job.create_job(
        model=config.STT_MODEL, mode="transcribe", language_code=language,
        timestamp_granularity="word")
    print(f"{speaker}: job {job.job_id} created, uploading {audio.name}")
    job.upload_files(file_paths=[str(audio)])
    job.start()
    status = job.wait_until_complete(timeout=JOB_SECONDS)
    results = job.get_file_results()
    if status.job_state.lower() != "completed" or len(results["successful"]) != 1:
        raise RuntimeError(f"{speaker}: transcription failed: {status.job_state}, {results['failed']}")
    job.download_outputs(output_dir=str(folder))
    files = list(folder.glob("*.json"))
    if len(files) != 1:
        raise RuntimeError(f"{speaker}: expected 1 result file, got {[f.name for f in files]}")
    files[0].rename(folder / "raw.json")


def _get_words(speaker, audio, fresh):
    folder = TRANSCRIPTS / speaker
    raw_file, mark_file = folder / "raw.json", folder / "audio.sha256"
    mark = _fingerprint(audio)
    saved = raw_file.exists() and mark_file.exists() and mark_file.read_text() == mark
    if saved and not fresh:
        print(f"{speaker}: using saved transcript (no credits used)")
    else:
        shutil.rmtree(folder, ignore_errors=True)
        folder.mkdir(parents=True)
        run_job(config.get_client(), speaker, audio, folder)
        mark_file.write_text(mark)
    raw = json.loads(raw_file.read_text(encoding="utf-8"))
    words = raw.get("words") or []
    if len(words) < config.MIN_WORDS:
        raise TooShort(f"{speaker}: only {len(words)} words were heard. Please record again, "
                       "closer to the phone, and tell a little more of the story.")
    return words


def get_transcripts(recordings, fresh=False):
    """Return {speaker: [word, ...]}. Saved results are reused unless fresh=True
    or the recording itself has changed. Both speakers run at the same time."""
    with ThreadPoolExecutor() as pool:
        jobs = {s: pool.submit(_get_words, s, audio, fresh) for s, audio in recordings.items()}
        return {s: job.result() for s, job in jobs.items()}


# Full stops of the scripts Sarvam writes: Latin, Devanagari and its relatives, Urdu, Meitei and Ol Chiki.
SENTENCE_ENDS = ("।", "॥", "?", "!", ".", "…", "۔", "؟", "꯫", "᱾", "᱿")


def is_timed(word):
    return word.get("start") is not None and word.get("end") is not None


def ends_sentence(word):
    return word["text"].rstrip("\"'”’)").endswith(SENTENCE_ENDS)


def numbered(words, first=0, last=None):
    """Text for the LLM: [0]2012 [1]की [2]दिवाली ... with one sentence per line.
    A part of the story keeps the word numbers of the whole story."""
    last = len(words) - 1 if last is None else last
    text = ""
    for i in range(first, last + 1):
        text += f"[{i}]{words[i]['text']}" + ("\n" if ends_sentence(words[i]) else " ")
    return text.strip()


def split_story(words, parts):
    """Split into equal parts, moving each cut to the nearest end of a sentence.
    Returns [(first word, last word), ...]."""
    size = len(words) / parts
    ranges, first = [], 0
    for n in range(1, parts):
        target = round(n * size) - 1
        nearby = [i for i in range(len(words)) if ends_sentence(words[i]) and abs(i - target) < size / 2]
        cut = min(nearby, key=lambda i: abs(i - target), default=target)
        ranges.append((first, cut))
        first = cut + 1
    return ranges + [(first, len(words) - 1)]
