"""Automatic checks. Each one returns a list of (passed, message)."""
import re
from concurrent.futures import ThreadPoolExecutor

import config

LENGTH_TOLERANCE = 0.3   # seconds
WORDS_NEEDED = 0.70      # share of the expected words that must be heard, in order


def clip_lengths(points):
    """Check 3: every clip exists and is as long as it should be."""
    results = []
    for p in points:
        clip = p["clip"]
        path = config.OUTPUT / clip["file"]
        if not path.exists():
            results.append((False, f"{clip['file']}: file is missing"))
            continue
        expected, real = clip["end"] - clip["start"], config.audio_seconds(path)
        results.append((abs(real - expected) <= LENGTH_TOLERANCE,
                        f"{clip['file']}: expected {expected:.2f} s, real {real:.2f} s"))
    return results


def plain_words(text):
    """Words without punctuation, so 'गई।' and 'गई' count as the same."""
    return re.sub(r"[^\w\u0900-\u097f]+", " ", text.replace("।", " ")).split()


def share_in_order(expected, heard):
    """Share of the expected words that were heard in the same order (longest common
    subsequence). Extra words at the edges, from the padding, do not matter."""
    best = [0] * (len(heard) + 1)
    for word in expected:
        previous = best[:]
        for i, other in enumerate(heard, 1):
            best[i] = previous[i - 1] + 1 if word == other else max(previous[i], best[i - 1])
    return best[-1] / len(expected)


def clip_accuracy(client, points_and_words):
    """Check 4: transcribe each clip again and compare it with the words it should contain."""
    def check(item):
        p, words = item
        path = config.OUTPUT / p["clip"]["file"]
        with path.open("rb") as audio:
            heard = client.speech_to_text.transcribe(
                file=(path.name, audio), model=config.STT_MODEL, mode="transcribe",
                language_code=config.LANGUAGE, request_options={"max_retries": 6}).transcript
        expected = " ".join(w["text"] for w in words[p["start_word"]:p["end_word"] + 1])
        share = share_in_order(plain_words(expected), plain_words(heard))
        return share >= WORDS_NEEDED, (f"{p['clip']['file']}: {share:.0%} of words found\n"
                                       f"      expected: {expected}\n      heard:    {heard}")
    with ThreadPoolExecutor(4) as pool:
        return list(pool.map(check, points_and_words))


def show(title, results):
    passed = all(ok for ok, _ in results) and bool(results)
    print(f"\n{'PASS' if passed else 'FAIL'}  {title}")
    for ok, message in results:
        print(f"  {'ok  ' if ok else 'FAIL'} {message}")
    return passed
