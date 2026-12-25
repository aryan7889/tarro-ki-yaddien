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

AUDIO_EXTENSIONS = {".wav", ".mp3", ".m4a", ".aac", ".ogg", ".opus", ".flac", ".mp4", ".webm", ".amr", ".wma", ".aiff"}

STT_MODEL = "saaras:v4"
LLM_MODEL = "sarvam-105b"
LANGUAGE = "unknown"     # Sarvam detects the language unless the speaker chose one

TEMPERATURE = 0.2        # low = steadier answers
MAX_TOKENS = 4096        # raised once if an answer is cut off
# With thinking on, sarvam-105b broke strict JSON in our tests: empty lists,
# "..." as text, and answers that never ended. With it off this was rare.
REASONING_EFFORT = "none"

# Designs are written in OpenUI Lang, not JSON, and need variety more than steadiness.
DESIGN_TEMPERATURE = 0.8
DESIGN_EFFORT = "none"

CLIP_PADDING = 0.3       # most seconds added on each side; stops at the next word
MIN_CLIP_WORDS = 3
MAX_STRETCH_WORDS = 15   # how far a clip may grow to reach the end of a sentence
MAX_CLIP_SECONDS = 20    # longest word range the LLM may choose
MIN_WORDS = 25           # fewer words cannot give 3 true points
LONG_STORY_WORDS = 150   # longer stories are split into parts, one point from each
PARTS = 5

# Indian scripts must print correctly on a Windows terminal too.
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")


class MissingKey(Exception):
    """There is no Sarvam key in .env."""


def api_key():
    """The key from the project's .env, or from engine/.env. Never print it."""
    for folder in (ROOT.parent, ROOT):
        load_dotenv(folder / ".env")
        key = os.environ.get("SARVAM_API_KEY", "").strip()
        if key and key != "your_key_here":
            return key
        os.environ.pop("SARVAM_API_KEY", None)
    return None


def get_client():
    key = api_key()
    if not key:
        raise MissingKey("SARVAM_API_KEY is missing. Copy .env.example to .env and put your key there.")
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
        raise RuntimeError(f"ffprobe could not read the length of {path}: {result.stderr.strip() or 'no duration'}")


def find_recordings():
    """Return {speaker: file path}. The file name is the speaker's name; any number of people works."""
    found = {}
    for path in sorted(RECORDINGS.glob("*")):
        if path.suffix.lower() in AUDIO_EXTENSIONS:
            if path.stem.lower() in found:
                sys.exit(f"recordings/{path.stem}.* has more than one file.")
            found[path.stem.lower()] = path
    if not found:
        sys.exit("recordings/ is empty. Record a story yourself; do not use an AI voice.")
    return found
