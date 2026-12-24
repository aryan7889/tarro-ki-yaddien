"""python run.py               runs everything in one go
python run.py --step setup  runs a single step"""
import argparse
import json
import sys

import checks
import clips
import compare
import config
import gallery
import llm
import postcards
import report
import transcribe


def step_setup(args):
    """Check the tools, the key and the two recordings before spending credits."""
    config.require_ffmpeg()
    print("FFmpeg: found")
    config.get_client()
    print("API key: present (value not shown, not tested yet)")
    recordings = config.find_recordings()
    lengths = {s: config.audio_seconds(p) for s, p in recordings.items()}
    for speaker, path in recordings.items():
        print(f"{speaker}: {path.name}, {lengths[speaker]:.1f} seconds")
    if lengths["dadi"] <= config.MIN_DADI_SECONDS:
        sys.exit("Dadi's recording must be longer than 30 seconds. Please record it again, slowly.")
    print("Setup OK")


def step_transcribe(args):
    """Step A: words with times for both speakers."""
    recordings = config.find_recordings()
    transcripts = transcribe.get_transcripts(recordings, fresh=args.fresh)
    for speaker, words in transcripts.items():
        timed = sum(transcribe.is_timed(w) for w in words)
        print(f"\n=== {speaker}: {len(words)} words, {timed} with times ({timed / len(words):.0%}) ===")
        for i, w in enumerate(words):
            time = f"{w['start']:6.2f} - {w['end']:6.2f}" if transcribe.is_timed(w) else "   no time    "
            print(f"[{i:3}] {time}  {w['text']}")
        print("\n" + " ".join(w["text"] for w in words))


def step_postcards(args):
    """Step B: two postcards, always newly written from the saved transcripts."""
    transcripts = transcribe.get_transcripts(config.find_recordings(), fresh=args.fresh)
    cards = postcards.make_postcards(config.get_client(), transcripts)
    (config.OUTPUT / "postcards.json").write_text(
        json.dumps(cards, ensure_ascii=False, indent=2), encoding="utf-8")
    for speaker, points in cards.items():
        print(f"\n=== {speaker}: {len(points)} points ===")
        for p in points:
            words = transcripts[speaker]
            start, end = clips.speech_times(words, p["start_word"], p["end_word"])
            print(f"- {p['point']}\n    words {p['start_word']}-{p['end_word']}, {start:.2f}-{end:.2f} s: "
                  + " ".join(w["text"] for w in words[p["start_word"]:p["end_word"] + 1]))
    print(f"\nLLM use: {llm.usage}")


def step_clips(args):
    """Step C: cut the original voice for every saved point, then check the clips."""
    recordings = config.find_recordings()
    transcripts = transcribe.get_transcripts(recordings)
    saved = config.OUTPUT / "postcards.json"
    if not saved.exists():
        sys.exit("No postcards yet. Run: python run.py --step postcards")
    cards = json.loads(saved.read_text(encoding="utf-8"))
    clips.cut_postcards(recordings, transcripts, cards)
    saved.write_text(json.dumps(cards, ensure_ascii=False, indent=2), encoding="utf-8")
    pairs = [(p, transcripts[s]) for s, points in cards.items() for p in points]
    checks.show("3. Clips exist and have the right length", checks.clip_lengths([p for p, _ in pairs]))
    checks.show("4. Clips contain the right words", checks.clip_accuracy(config.get_client(), pairs))


def step_compare(args):
    """Step D: the final postcard, from both saved postcards and both full transcripts."""
    recordings = config.find_recordings()
    transcripts = transcribe.get_transcripts(recordings)
    saved = config.OUTPUT / "postcards.json"
    if not saved.exists():
        sys.exit("No postcards yet. Run: python run.py --step postcards")
    client = config.get_client()
    items = compare.compare(client, transcripts, json.loads(saved.read_text(encoding="utf-8")))
    clips.cut_final(recordings, transcripts, items)
    (config.OUTPUT / "final.json").write_text(
        json.dumps(items, ensure_ascii=False, indent=2), encoding="utf-8")
    print("\n=== final postcard ===")
    for item in items:
        note = f"  (second check corrected it from {item['corrected_from']})" if "corrected_from" in item else ""
        print(f"- [{item['type']}] {item['topic']}: {item['summary']}{note}")
        for s, r in item["said"].items():
            print(f"    {s} {r['start_word']}-{r['end_word']}: "
                  + " ".join(w["text"] for w in transcripts[s][r["start_word"]:r["end_word"] + 1]))
    pairs = [(r, transcripts[s]) for item in items for s, r in item["said"].items()]
    checks.show("3. Final clips exist and have the right length", checks.clip_lengths([r for r, _ in pairs]))
    checks.show("4. Final clips contain the right words", checks.clip_accuracy(client, pairs))


def step_report(args):
    """Step E: output/report.html from the saved postcards, final items and clips."""
    transcripts = transcribe.get_transcripts(config.find_recordings())
    files = [config.OUTPUT / "postcards.json", config.OUTPUT / "final.json"]
    if not all(f.exists() for f in files):
        sys.exit("Postcards are not ready yet. Run: python run.py")
    cards, items = (json.loads(f.read_text(encoding="utf-8")) for f in files)
    print(f"\nReport ready: {report.write_report(transcripts, cards, items)}")


def step_design(args):
    """Every postcard gets its own art direction. Then output/gallery.html shows all saved collections."""
    transcripts = transcribe.get_transcripts(config.find_recordings())
    files = [config.OUTPUT / "postcards.json", config.OUTPUT / "final.json"]
    if not all(f.exists() for f in files):
        sys.exit("Postcards are not ready yet. Run: python run.py")
    cards, items = (json.loads(f.read_text(encoding="utf-8")) for f in files)
    print("\n=== postcard designs ===")
    gallery.make_collection(config.get_client(), transcripts, cards, items, fresh=args.fresh)
    page, count = gallery.build_page()
    print(f"\nGallery ready with {count} collection(s): {page}")


STEPS = {"setup": step_setup, "transcribe": step_transcribe, "postcards": step_postcards, "clips": step_clips,
         "compare": step_compare, "report": step_report, "design": step_design}

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--step", choices=STEPS, help="run only this step (default: all)")
    parser.add_argument("--fresh", action="store_true", help="ignore saved results and call the API again")
    args = parser.parse_args()
    try:
        if args.step:
            STEPS[args.step](args)
        else:
            step_setup(args)
            step_postcards(args)  # transcribes first if needed
            step_clips(args)
            step_compare(args)
            step_report(args)
            step_design(args)
    except (transcribe.TooShort, llm.NoAnswer) as error:
        sys.exit(str(error))
