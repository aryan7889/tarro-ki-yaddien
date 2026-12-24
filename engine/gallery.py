"""Saved collections, and the one page that shows them all.

Each pair of recordings has its own folder in output/collections, with the designs and copies of the voice
clips, so older postcards stay as they were and never need the AI again."""
import base64
import hashlib
import json
import shutil
import subprocess
from datetime import datetime, timezone

import config
import design
import portraits

FOLDER = config.OUTPUT / "collections"
VERSION = 2  # raise it when saved designs can no longer be shown


def _hash(value):
    return hashlib.sha256(json.dumps(value, ensure_ascii=False, sort_keys=True).encode()).hexdigest()[:12]


def _memory(text, ranges, transcripts, folder, kind=None):
    said = []
    for speaker, r in ranges.items():
        shutil.copy(config.OUTPUT / r["clip"]["file"], folder)
        said.append({"who": speaker, "file": r["clip"]["file"].split("/")[-1],
                     "words": " ".join(w["text"] for w in transcripts[speaker][r["start_word"]:r["end_word"] + 1])})
    return {"text": text, "type": kind, "said": said}


def make_collection(client, transcripts, cards, items, fresh=False):
    """Design the postcards for these recordings, or reuse the saved ones if nothing changed."""
    folder = FOLDER / _hash({s: [w["text"] for w in words] for s, words in transcripts.items()})
    content, saved = _hash([VERSION, cards, items]), folder / "collection.json"
    if saved.exists() and not fresh and json.loads(saved.read_text(encoding="utf-8"))["content"] == content:
        print("Postcards: using the saved designs (no credits used)")
        return
    people = portraits.make_portraits(client, transcripts, cards, items, design.options()["objects"])
    designs = design.make_designs(client, people)
    shutil.rmtree(folder, ignore_errors=True)  # only this event's own older version
    folder.mkdir(parents=True)
    memories = {s: [_memory(p["point"], {s: p}, transcripts, folder) for p in points] for s, points in cards.items()}
    memories["together"] = [_memory(i["summary"], i["said"], transcripts, folder, i["type"]) for i in items]
    saved.write_text(json.dumps({
        "id": folder.name, "content": content, "created": datetime.now(timezone.utc).isoformat(),
        "title": people["together"]["slots"]["title"],
        "cards": [{"who": w, "slots": people[w]["slots"], "objects": people[w]["objects"], **designs[w],
                   "memories": memories[w]} for w in people]}, ensure_ascii=False, indent=1), encoding="utf-8")
    for who, d in designs.items():
        print(f"{who}: {d['look']['theme']} ({d['look']['format']}, {d['look']['type']['display']})")


def build_page():
    """output/gallery.html: a single file with every saved collection and its voices inside."""
    page = design.WEB / "dist" / "index.html"
    newest = max(f.stat().st_mtime for f in [*(design.WEB / "src").iterdir(), design.WEB / "index.html"])
    if not page.exists() or page.stat().st_mtime < newest:
        npx = shutil.which("npx")
        if not npx or not (design.WEB / "node_modules").exists():
            raise SystemExit("The page is not built yet. Install Node.js, then run npm install inside the web folder.")
        subprocess.run([npx, "vite", "build", "--logLevel", "error"], cwd=design.WEB, check=True)
    found = [json.loads(f.read_text(encoding="utf-8")) for f in FOLDER.glob("*/collection.json")]
    found.sort(key=lambda c: c["created"], reverse=True)
    for c in found:
        for memory in (m for card in c["cards"] for m in card["memories"]):
            for said in memory["said"]:
                data = base64.b64encode((FOLDER / c["id"] / said.pop("file")).read_bytes()).decode()
                said["clip"] = f"data:audio/mpeg;base64,{data}"
    data = json.dumps(found, ensure_ascii=False).replace("<", "\\u003c")  # "</script>" can never end the data
    target = config.OUTPUT / "gallery.html"
    target.write_text(page.read_text(encoding="utf-8").replace(
        '<script id="collections" type="application/json">[]</script>',
        f'<script id="collections" type="application/json">{data}</script>'), encoding="utf-8")
    return target, len(found)
