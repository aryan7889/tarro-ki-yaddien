"""The app's server. The Sarvam pipeline in engine/ is a set of plain scripts, so its folder joins the search path."""
import sys
from pathlib import Path

sys.path.append(str(Path(__file__).resolve().parent.parent / "engine"))
