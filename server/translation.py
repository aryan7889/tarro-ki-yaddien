"""The family's words in another language, for reading only. The original words and the voices never change. A line is
translated once per language, when someone first asks for that language, and it is deleted together with what it came from.
A line whose translation could not be trusted is saved with an empty translation, and the reader sees the original."""
import re
import threading
import time
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor

import config
import translate as translator

from server import comparison, db, live

LANGUAGES = live.LANGUAGES - {"auto"}
REST = 60  # seconds before lines that failed are tried again

# Sarvam must be told the language of a line. The script gives it away; where languages share one, the speaker's choice
# decides, or else the first of these.
SCRIPTS = (
    ("\u0900-\u097f", ("hi", "mr", "ne", "kok", "sa", "brx", "mai", "doi", "sd")), ("\u0980-\u09ff", ("bn", "as", "mni")),
    ("\u0600-\u06ff\u0750-\u077f\ufb50-\ufdff\ufe70-\ufeff", ("ur", "ks", "sd")), ("\u0a00-\u0a7f", ("pa",)), ("\u0a80-\u0aff", ("gu",)),
    ("\u0b00-\u0b7f", ("or",)), ("\u0b80-\u0bff", ("ta",)), ("\u0c00-\u0c7f", ("te",)), ("\u0c80-\u0cff", ("kn",)), ("\u0d00-\u0d7f", ("ml",)),
    ("\u1c50-\u1c7f", ("sat",)), ("\uabc0-\uabff", ("mni",)))

_locks = defaultdict(threading.Lock)
_working, _failed = set(), {}  # (conversation, language), and when it last failed


def translate(text, source, target):
    """None when no translation keeps the meaning. Tests replace it."""
    return translator.line(config.get_client(), text, source, target)


def language_of(text, spoken=""):
    """spoken: the language the speaker chose, if any. None when there is nothing to translate, such as "1998"."""
    found = Counter({codes: len(re.findall(f"[{letters}]", text)) for letters, codes in SCRIPTS})
    latin = len(re.findall("[A-Za-z\u00c0-\u024f]", text))
    codes, letters = found.most_common(1)[0]
    if letters * 2 >= max(latin, 1):  # Hindi with a few English words is Hindi
        spoken = spoken.removesuffix("-IN")
        return f"{spoken if spoken in codes else codes[0]}-IN"
    return "en-IN" if latin else None


def _texts(con, conversation_id):
    """[(what it belongs to, the words, the language spoken)] for everything the postcards and the comparison show."""
    found = []
    for story in comparison.stories(con, conversation_id):
        row = con.execute("SELECT title, language FROM recordings WHERE id = ?", (story["id"],)).fetchone()
        found.append((story["id"], row["title"], row["language"]))
        found += [(p["id"], p["text"], row["language"]) for p in con.execute(
            "SELECT id, text FROM points WHERE recording_id = ? ORDER BY position", (story["id"],))]
    c = con.execute("SELECT title, question FROM conversations WHERE id = ?", (conversation_id,)).fetchone()
    found += [(conversation_id, c["title"], ""), (conversation_id, c["question"], "")]
    found += [(p["id"], p["caption"], "") for p in con.execute(
        "SELECT id, caption FROM photos WHERE conversation_id = ? AND removed_at IS NULL", (conversation_id,))]
    latest = "SELECT id FROM comparisons WHERE conversation_id = ? AND status = 'ready' ORDER BY version DESC LIMIT 1"
    # The summary of a moment told by one voice is never shown.
    found += [(m["id"], m["summary"], "") for m in con.execute(
        f"SELECT id, summary FROM moments WHERE told > 1 AND comparison_id = ({latest})", (conversation_id,))]
    found += [(d["id"], d["note"], "") for d in con.execute(
        f"SELECT d.id, d.note FROM differences d JOIN moments m ON m.id = d.moment_id WHERE m.comparison_id = ({latest})", (conversation_id,))]
    return [t for t in found if t[1].strip()]


def _missing(con, conversation_id, language):
    """(the lines still to translate, {original: translation} of the others, how many stay as they were said)"""
    todo, words, held = [], {}, 0
    for source, text, spoken in _texts(con, conversation_id):
        if language_of(text, spoken) in (None, language):
            continue
        row = con.execute("SELECT translated FROM translations WHERE source_id = ? AND language = ? AND original = ?",
                          (source, language, text)).fetchone()
        if row and row["translated"]:
            words[text] = row["translated"]
        elif row:
            held += 1
        else:
            todo.append((source, text, spoken))
    return todo, words, held


def words(con, conversation_id, language):
    """({state, words, held}, whether run() is needed). state: ready, working or failed. Lines appear as they are done."""
    key = (conversation_id, language)
    todo, done, held = _missing(con, conversation_id, language)
    if not todo:
        return {"state": "ready", "words": done, "held": held}, False
    if key not in _working and time.time() - _failed.get(key, 0) < REST:
        return {"state": "failed", "words": done, "held": held}, False
    return {"state": "working", "words": done, "held": held}, key not in _working


def run(conversation_id, language):
    key = (conversation_id, language)

    def one(line):
        source, text, spoken = line
        try:
            translated = translate(text, language_of(text, spoken), language) or ""
        except Exception as error:
            print(f"a translation failed: {type(error).__name__}")
            return False
        with db.connect() as con:
            con.execute("BEGIN IMMEDIATE")
            if any(t[:2] == (source, text) for t in _texts(con, conversation_id)):  # not deleted meanwhile
                con.execute("DELETE FROM translations WHERE source_id = ? AND language = ? AND original = ?", (source, language, text))
                con.execute("INSERT INTO translations VALUES (?,?,?,?)", (source, language, text, translated))
        return True
    with _locks[key]:
        with db.connect() as con:
            if not con.execute("SELECT 1 FROM conversations WHERE id = ?", (conversation_id,)).fetchone():
                return
            todo, _, _ = _missing(con, conversation_id, language)
            now = {}
            for source, text, _ in _texts(con, conversation_id):
                now.setdefault(source, set()).add(text)
            for source, texts in now.items():  # a caption or title that was changed
                for r in con.execute("SELECT DISTINCT original FROM translations WHERE source_id = ?", (source,)).fetchall():
                    if r["original"] not in texts:
                        con.execute("DELETE FROM translations WHERE source_id = ? AND original = ?", (source, r["original"]))
        _working.add(key)
        try:
            with ThreadPoolExecutor(4) as pool:
                fine = all(list(pool.map(one, todo)))
        finally:
            _working.discard(key)
        if fine:
            _failed.pop(key, None)
        else:
            _failed[key] = time.time()
