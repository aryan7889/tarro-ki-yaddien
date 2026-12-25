"""python check.py    judges the saved postcards, then repeats steps B to D three times.

Run it after python run.py. It only measures: it never changes the postcards."""
import argparse
import json
import re
import subprocess
import sys
import time
from pathlib import Path

import checks
import clips
import compare
import config
import expected
import llm
import postcards
import transcribe

REPEATS = 3
BLAMING = re.compile(compare.BLAMING.pattern + r"|\b(inaccurate\w*|error\w*|failed|careless\w*|imagin(ed|ing)|"
                     r"should have remembered|bad memory|(did not|didn't|does not|doesn't|cannot|can't) (remember|recall)|"
                     r"actually|in reality|the truth)\b", re.I)

# If a check fails: the step to blame and what to try.
ADVICE = {
    1: ("Step A, speech to text", "record again, closer to the microphone and with less noise"),
    2: ("Step B, the two postcards", "run python run.py again; if it keeps failing, the story may be too short"),
    3: ("Step C, cutting the clips", "look at the FFmpeg message and at padded_times() in clips.py"),
    4: ("Step A word times or Step C cutting", "listen to the failed clip; wrong times come from Step A"),
    5: ("Step D, comparing the memories", "read the evidence below; improve the rules in COMPARE_SYSTEM"),
    6: ("Step D, the second check", "the other person's words were missed; improve SECOND_CHECK_SYSTEM"),
    7: ("Step D, the summaries", "add the word to BLAMING in compare.py so that the LLM must rewrite it"),
}


def said(words, r):
    return " ".join(w["text"] for w in words[r["start_word"]:r["end_word"] + 1])


def transcripts_ok(transcripts):
    results = []
    for speaker, words in transcripts.items():
        timed = sum(transcribe.is_timed(w) for w in words)
        share = timed / len(words) if words else 0
        results.append((share >= 0.9, f"{speaker}: {len(words)} words, {share:.0%} with times (needs 90%)"))
    return results


def points_ok(transcripts, cards):
    results = []
    for speaker in compare.SPEAKERS:
        points, words = cards.get(speaker, []), transcripts[speaker]
        results.append((3 <= len(points) <= 5, f"{speaker}: {len(points)} points (needs 3 to 5)"))
        for n, p in enumerate(points, 1):
            try:
                postcards.check_point(p, n, words, 0, len(words) - 1)
            except llm.InvalidAnswer as error:
                results.append((False, f"{speaker}: {error}"))
    return results


def topics_ok(transcripts, items):
    """One line per expected topic, with the item that proves it."""
    about = []  # for each item, the topics whose words were really said in it
    for item in items:
        about.append([t for t, (_, keys) in expected.TOPICS.items() if any(
            s in item["said"] and re.search(k, said(transcripts[s], item["said"][s])) for s, k in keys.items())])
    results = []
    for topic, (wanted, _) in expected.TOPICS.items():
        found = [(i, others) for i, others in zip(items, about) if topic in others]
        right = [i for i, _ in found if i["type"] == wanted and set(i["said"]) == (
            set(compare.SPEAKERS) if wanted in compare.BOTH else {wanted.removeprefix("only_")})]
        # Another item may touch the same words if it is the right answer for a different topic.
        clash = [i for i, others in found if i not in right
                 and not any(o != topic and expected.TOPICS[o][0] == i["type"] for o in others)]
        if right and not clash:
            i = right[0]
            words = " / ".join(f"{s}: {said(transcripts[s], r)}" for s, r in i["said"].items())
            results.append((True, f"{topic}: {wanted}\n      item: {i['topic']}\n      {words}"))
        else:
            got = ", ".join(f"'{i['topic']}' = {i['type']}" for i in (clash or [i for i, _ in found])) or "no item about it"
            results.append((False, f"{topic}: expected {wanted}, got {got}"))
    return results


def rain_ok(transcripts, items):
    name, key = expected.TRAP
    found = [i for i in items if name.lower() in i["topic"].lower() or any(
        re.search(key, said(transcripts[s], r)) for s, r in i["said"].items())]
    if not found:
        return [(True, f"{name}: not on the final postcard, so it is not shown as only one person's memory")]
    return [(i["type"] in compare.BOTH, f"{name}: '{i['topic']}' = {i['type']}") for i in found]


def blame_ok(items):
    results = []
    for i in items:
        word = BLAMING.search(f"{i['topic']}. {i['summary']}")
        if word:
            results.append((False, f"'{word[0]}' in: {i['summary']}"))
    return results or [(bool(items), f"{len(items)} summaries read, no blaming word found")]


def judge(transcripts, cards, items):
    """The checks that need no API call."""
    clip_ranges = [p for points in cards.values() for p in points] + [r for i in items for r in i["said"].values()]
    return {1: transcripts_ok(transcripts), 2: points_ok(transcripts, cards), 3: checks.clip_lengths(clip_ranges),
            5: topics_ok(transcripts, items), 6: rain_ok(transcripts, items), 7: blame_ok(items)}


def load_transcripts(folder):
    return {s: json.loads((folder / "transcripts" / s / "raw.json").read_text(encoding="utf-8"))["words"]
            for s in compare.SPEAKERS}


def repeat(folder):
    """Steps B, C and D once more, in their own folder, so the real postcards stay as they are."""
    transcripts, recordings = load_transcripts(config.OUTPUT), config.find_recordings()
    config.OUTPUT = Path(folder)
    config.OUTPUT.mkdir(parents=True, exist_ok=True)
    client = config.get_client()
    cards = postcards.make_postcards(client, transcripts)
    clips.cut_postcards(recordings, transcripts, cards)
    items = compare.compare(client, transcripts, cards)
    clips.cut_final(recordings, transcripts, items)
    (config.OUTPUT / "result.json").write_text(json.dumps(
        {"cards": cards, "items": items, "checks": judge(transcripts, cards, items), "usage": llm.usage},
        ensure_ascii=False, indent=1), encoding="utf-8")


def run_repeats():
    jobs = []
    for n in range(1, REPEATS + 1):
        folder = config.OUTPUT / "repeats" / str(n)
        (folder / "result.json").unlink(missing_ok=True)
        jobs.append((folder, subprocess.Popen([sys.executable, __file__, "--repeat", str(folder)], stdout=subprocess.PIPE,
                                              stderr=subprocess.STDOUT, text=True, encoding="utf-8")))
        time.sleep(4)  # do not start all requests in the same second
    results = []
    for folder, job in jobs:
        output = job.communicate()[0]
        file = folder / "result.json"
        # A run that crashes counts as a failed run. It is never left out.
        results.append(json.loads(file.read_text(encoding="utf-8")) if file.exists() else
                       {"error": (output.strip().splitlines() or ["no message"])[-1]})
    return results


def main():
    files = [config.OUTPUT / "postcards.json", config.OUTPUT / "final.json"]
    if not all(f.exists() for f in files):
        sys.exit("Nothing to check yet. Run: python run.py")
    recordings, transcripts = config.find_recordings(), load_transcripts(config.OUTPUT)
    cards, items = (json.loads(f.read_text(encoding="utf-8")) for f in files)
    spoken = " ".join(w["text"] for words in transcripts.values() for w in words)
    if not any(re.search(k, spoken) for _, keys in expected.TOPICS.values() for k in keys.values()):
        sys.exit("These are not the Diwali test recordings, so expected.py cannot judge them.")

    results = judge(transcripts, cards, items)
    ranges = [(p, transcripts[s]) for s, points in cards.items() for p in points]
    ranges += [(r, transcripts[s]) for i in items for s, r in i["said"].items()]
    present = [x for x in ranges if (config.OUTPUT / x[0]["clip"]["file"]).exists()]
    results[4] = checks.clip_accuracy(config.get_client(), present)
    results[4] += [(False, f"{r['clip']['file']}: file is missing") for r, _ in ranges if (r, _) not in present]

    titles = {1: "Transcripts are complete and timed", 2: "Each postcard has 3 to 5 valid points",
              3: "Clips exist and have the right length", 4: "Clips contain the right words",
              5: "Final postcard against the expected answers", 6: "Rain trap", 7: "Nobody is blamed"}
    passed = {}
    for n in sorted(results):
        passed[n] = checks.show(f"{n}. {titles[n]}", results[n])
    right = sum(ok for ok, _ in results[5])
    print(f"\n  Topics correct: {right} of {len(results[5])} (needs {expected.TOPICS_NEEDED})")
    failed = [n for n in (1, 2, 3, 4, 6, 7) if not passed[n]] + ([5] if right < expected.TOPICS_NEEDED else [])

    print(f"\nRepeating steps B to D {REPEATS} times on the saved transcripts ...")
    runs = run_repeats()
    good = [r for r in runs if "error" not in r]
    print("\n=== how steady is it? ===")
    for n, r in enumerate(runs, 1):
        if "error" in r:
            print(f"run {n} did not finish: {r['error']}")
    for t, topic in enumerate(expected.TOPICS):
        print(f"  {sum(r['checks']['5'][t][0] for r in good)} of {REPEATS}  {topic}")
        for n, r in enumerate(runs, 1):
            if "error" not in r and not r["checks"]["5"][t][0]:
                print(f"           run {n}: {r['checks']['5'][t][1]}")
    for n in (2, 3, 6, 7):
        print(f"  {sum(all(ok for ok, _ in r['checks'][str(n)]) for r in good)} of {REPEATS}  check {n}: {titles[n]}")
        for r in good:
            for ok, message in r["checks"][str(n)]:
                if not ok:
                    print(f"           {message}")

    print(f"\n{'=' * 40}\nOVERALL: {'FAIL' if failed else 'PASS'}")
    for n in failed:
        print(f"  Check {n} failed. Cause: {ADVICE[n][0]}. Try: {ADVICE[n][1]}.")
    audio = sum(config.audio_seconds(p) for p in recordings.values()) / 60
    again = sum(r["clip"]["end"] - r["clip"]["start"] for r, _ in present) / 60
    tokens = sum(r["usage"]["prompt_tokens"] + r["usage"]["completion_tokens"] for r in good)
    print(f"Audio: {audio:.1f} min of recordings, {again:.1f} min of clips transcribed again in this check.")
    print(f"LLM tokens for the {len(good)} finished repeats: {tokens:,}")
    (config.OUTPUT / "checks.json").write_text(json.dumps(
        {"overall": not failed, "topics_correct": right, "checks": results, "repeats": runs}, ensure_ascii=False, indent=1),
        encoding="utf-8")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repeat", help=argparse.SUPPRESS)
    args = parser.parse_args()
    repeat(args.repeat) if args.repeat else main()
