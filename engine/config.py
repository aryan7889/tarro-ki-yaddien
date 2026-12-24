"""Paths, model names and limits used by every step."""
import os
import shutil
import subprocess
import sys
from pathlib import Path

from dotenv import load_dotenv
from sarvamai import SarvamAI

ROOT = Path(__file__).resolve().parent
RECORDINGS = ROOT / "recordings"
OUTPUT = ROOT / "output"

SPEAKERS = ("dadi", "grandchild")
AUDIO_EXTENSIONS = {".wav", ".mp3", ".m4a", ".aac", ".ogg", ".opus", ".flac", ".mp4", ".webm", ".amr", ".wma", ".aiff"}

STT_MODEL = "saaras:v4"
LLM_MODEL = "sarvam-105b"
LANGUAGE = "hi-IN"

TEMPERATURE = 0.2        # low = steadier answers
MAX_TOKENS = 4096        # raised once if an answer is cut off
# With thinking on, sarvam-105b broke strict JSON in our tests: empty lists,
# "..." as text, and answers that never ended. With it off this was rare.
REASONING_EFFORT = "none"

# Designs are written in OpenUI Lang, not JSON, and need variety more than steadiness.
DESIGN_TEMPERATURE = 0.8
DESIGN_EFFORT = "none"

CLIP_PADDING = 0.5       # most seconds added on each side; stops at the next word
MIN_CLIP_WORDS = 3
MAX_STRETCH_WORDS = 15   # how far a clip may grow to reach the end of a sentence
MAX_CLIP_SECONDS = 20    # longest word range the LLM may choose
MIN_WORDS = 25           # fewer words cannot give 3 true points
LONG_STORY_WORDS = 150   # longer stories are split into parts, one point from each
PARTS = 5
MIN_DADI_SECONDS = 30    # proves we need the Batch API

# Hindi text must print correctly on a Windows terminal too.
sys.stdout.reconfigure(encoding="utf-8")


def get_client():
    """Create the Sarvam client. The key comes from .env and is never printed."""
    load_dotenv(ROOT / ".env")
    key = os.environ.get("SARVAM_API_KEY", "").strip()
    if not key or key == "your_key_here":
        sys.exit("SARVAM_API_KEY is missing. Copy .env.example to .env and put your key there.")
    return SarvamAI(api_subscription_key=key)


def require_ffmpeg():
    if not (shutil.which("ffmpeg") and shutil.which("ffprobe")):
        sys.exit("FFmpeg is not on PATH. On Windows run: winget install Gyan.FFmpeg\n"
                 "Then open a new terminal and try again.")


def audio_seconds(path):
    """Real length of an audio file, measured by ffprobe."""
    result = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration",
         "-of", "default=noprint_wrappers=1:nokey=1", str(path)],
        capture_output=True, text=True)
    try:
        return float(result.stdout.strip())
    except ValueError:
        sys.exit(f"ffprobe could not read the length of {path}: {result.stderr.strip() or 'no duration'}")


def find_recordings():
    """Return {speaker: file path}. Stops if a recording is missing or ambiguous."""
    found = {}
    for speaker in SPEAKERS:
        matches = [p for p in sorted(RECORDINGS.glob("*"))
                   if p.stem.lower() == speaker and p.suffix.lower() in AUDIO_EXTENSIONS]
        if len(matches) != 1:
            problem = "is missing" if not matches else "has more than one file"
            sys.exit(f"recordings/{speaker}.* {problem}. Record it yourself; do not use an AI voice.")
        found[speaker] = matches[0]
    return found
