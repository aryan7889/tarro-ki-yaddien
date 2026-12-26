"""The database: one SQLite file. Table and field names follow docs/spec.pdf."""
import os
import sqlite3
from contextlib import contextmanager
from pathlib import Path

DATA = Path(os.environ.get("YAADEIN_DATA") or Path(__file__).resolve().parent.parent / "data")

_open = None  # see prepare()

SCHEMA = """
-- Everyone who can be in a conversation. created_by is whoever saved them; a person who set up
-- their own profile is saved by themselves.
CREATE TABLE IF NOT EXISTS people (
  id TEXT PRIMARY KEY, created_by TEXT NOT NULL REFERENCES people(id), name TEXT NOT NULL,
  other_names TEXT NOT NULL DEFAULT '[]', relation TEXT NOT NULL DEFAULT '',
  avatar_path TEXT, portrait INTEGER NOT NULL DEFAULT 0, created_at REAL NOT NULL);

CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY, host_id TEXT NOT NULL REFERENCES people(id),
  type TEXT NOT NULL CHECK (type IN ('memory', 'family', 'friends', 'work')),
  title TEXT NOT NULL, question TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'recording',
  created_at REAL NOT NULL);

-- Only the hash of a join link is kept, so the database alone cannot open a conversation.
CREATE TABLE IF NOT EXISTS members (
  id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  person_id TEXT NOT NULL REFERENCES people(id), join_token_hash TEXT UNIQUE,
  status TEXT NOT NULL DEFAULT 'not_recorded', joined_at REAL, UNIQUE (conversation_id, person_id));

-- A phone or browser is known by a secret cookie. Only work boards also need a password. person_id is its owner's own profile.
CREATE TABLE IF NOT EXISTS devices (
  id TEXT PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE, person_id TEXT REFERENCES people(id), created_at REAL NOT NULL);

-- The places a device may open. One phone can be shared by two people.
CREATE TABLE IF NOT EXISTS device_members (
  device_id TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  opened_at REAL NOT NULL, PRIMARY KEY (device_id, member_id));

-- The password of a person on work boards, and the devices where they are logged in now. See server/login.py.
CREATE TABLE IF NOT EXISTS logins (
  person_id TEXT PRIMARY KEY REFERENCES people(id), salt BLOB NOT NULL, hash BLOB NOT NULL,
  wrong INTEGER NOT NULL DEFAULT 0, wait_until REAL NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS logins_open (
  device_id TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE, person_id TEXT NOT NULL REFERENCES people(id),
  ends_at REAL NOT NULL, PRIMARY KEY (device_id, person_id));

-- status: processing, ready or failed; "saved" is a story kept before the app could find points. title names the
-- story and comes with its points. A member's newest recording is the one that counts.
CREATE TABLE IF NOT EXISTS recordings (
  id TEXT PRIMARY KEY, member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  original_path TEXT NOT NULL, playback_path TEXT, duration_sec REAL, language TEXT NOT NULL,
  status TEXT NOT NULL, error TEXT, created_at REAL NOT NULL, title TEXT NOT NULL DEFAULT '',
  levels TEXT NOT NULL DEFAULT '[]', edited INTEGER NOT NULL DEFAULT 0);

-- What was said, and the key points. Times are seconds in the recording. clip_path is inside data/clips.
CREATE TABLE IF NOT EXISTS sentences (
  id TEXT PRIMARY KEY, recording_id TEXT NOT NULL REFERENCES recordings(id) ON DELETE CASCADE,
  number INTEGER NOT NULL, text TEXT NOT NULL, start_sec REAL NOT NULL, end_sec REAL NOT NULL,
  UNIQUE (recording_id, number));
CREATE TABLE IF NOT EXISTS points (
  id TEXT PRIMARY KEY, recording_id TEXT NOT NULL REFERENCES recordings(id) ON DELETE CASCADE,
  position INTEGER NOT NULL, text TEXT NOT NULL, start_sec REAL NOT NULL, end_sec REAL NOT NULL,
  clip_path TEXT NOT NULL, UNIQUE (recording_id, position));

-- The moments of a whole conversation: which points tell of the same one, and where versions differ. A newer version
-- replaces the last good one only when it is ready. status: comparing, ready or failed. told counts a moment's points
-- when it was made: if one is gone, its summary and notes may repeat a deleted story and are no longer shown.
-- mentions are people who touched on a moment in passing, so they did not miss it.
-- method is the way of comparing that made it (METHOD in comparison.py).
-- Who missed what is never stored. It is worked out when someone looks.
CREATE TABLE IF NOT EXISTS comparisons (
  id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  version INTEGER NOT NULL, status TEXT NOT NULL, created_at REAL NOT NULL, method INTEGER NOT NULL DEFAULT 1,
  UNIQUE (conversation_id, version));
CREATE TABLE IF NOT EXISTS moments (
  id TEXT PRIMARY KEY, comparison_id TEXT NOT NULL REFERENCES comparisons(id) ON DELETE CASCADE,
  summary TEXT NOT NULL, position INTEGER NOT NULL, told INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS moment_points (
  moment_id TEXT NOT NULL REFERENCES moments(id) ON DELETE CASCADE,
  point_id TEXT NOT NULL REFERENCES points(id) ON DELETE CASCADE, PRIMARY KEY (moment_id, point_id));
CREATE TABLE IF NOT EXISTS moment_mentions (
  moment_id TEXT NOT NULL REFERENCES moments(id) ON DELETE CASCADE,
  recording_id TEXT NOT NULL REFERENCES recordings(id) ON DELETE CASCADE, PRIMARY KEY (moment_id, recording_id));
CREATE TABLE IF NOT EXISTS differences (
  id TEXT PRIMARY KEY, moment_id TEXT NOT NULL REFERENCES moments(id) ON DELETE CASCADE,
  note TEXT NOT NULL, point_ids TEXT NOT NULL);

-- How a card looks. The words and voices never depend on it. source_id is the recording behind a personal card.
-- status: designing, ready, or simple when no design could be made. layout and colours keep the next cards different.
CREATE TABLE IF NOT EXISTS card_designs (
  id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  card_type TEXT NOT NULL CHECK (card_type IN ('personal', 'missed', 'shared', 'private')), source_id TEXT NOT NULL,
  person_id TEXT NOT NULL REFERENCES people(id), openui_text TEXT, library_version TEXT, layout TEXT, colours TEXT,
  status TEXT NOT NULL, remakes_left INTEGER NOT NULL DEFAULT 3, created_at REAL NOT NULL,
  UNIQUE (card_type, source_id, person_id));
CREATE TRIGGER IF NOT EXISTS forget_designs AFTER DELETE ON recordings
  BEGIN DELETE FROM card_designs WHERE source_id = old.id; END;
-- The picture of the shared postcard can hold something from any story, so it goes with each of them, and is made again.
CREATE TRIGGER IF NOT EXISTS forget_shared_design AFTER DELETE ON recordings
  BEGIN DELETE FROM card_designs WHERE card_type = 'shared' AND conversation_id = (SELECT conversation_id FROM members WHERE id = old.member_id); END;
CREATE TRIGGER IF NOT EXISTS forget_compared_design AFTER DELETE ON comparisons
  BEGIN DELETE FROM card_designs WHERE source_id = old.id; END;

-- Board notes. A note is a recording of a board's member; only its speaker may see these. Words keep their place in the
-- recording. status of a line: held (the speaker must choose), ready (sorted, not sent), delivered or taken_back (nobody has it).
-- why a line is held: unclear, not_here, same_name or not_sorted. named is someone it is for who is not on the board.
CREATE TABLE IF NOT EXISTS words (
  recording_id TEXT NOT NULL REFERENCES recordings(id) ON DELETE CASCADE, number INTEGER NOT NULL, text TEXT NOT NULL,
  start_sec REAL, end_sec REAL, PRIMARY KEY (recording_id, number));
CREATE TABLE IF NOT EXISTS board_lines (
  id TEXT PRIMARY KEY, recording_id TEXT NOT NULL REFERENCES recordings(id) ON DELETE CASCADE, number INTEGER NOT NULL,
  text TEXT NOT NULL, start_sec REAL NOT NULL, end_sec REAL NOT NULL, clip_path TEXT NOT NULL, status TEXT NOT NULL,
  why TEXT NOT NULL DEFAULT '', named TEXT NOT NULL DEFAULT '', to_everyone INTEGER NOT NULL DEFAULT 0,
  UNIQUE (recording_id, number));
CREATE TABLE IF NOT EXISTS line_people (
  line_id TEXT NOT NULL REFERENCES board_lines(id) ON DELETE CASCADE, person_id TEXT NOT NULL REFERENCES people(id),
  delivered_at REAL, taken_back_at REAL, PRIMARY KEY (line_id, person_id));
-- One person's card from one note. Its lines are the ones they have in line_people. opened_at is empty while there is something
-- new. shared_at: everyone on the board may open the lines this person had at that moment.
CREATE TABLE IF NOT EXISTS private_cards (
  id TEXT PRIMARY KEY, recording_id TEXT NOT NULL REFERENCES recordings(id) ON DELETE CASCADE,
  person_id TEXT NOT NULL REFERENCES people(id), sent_at REAL NOT NULL, opened_at REAL, shared_at REAL, UNIQUE (recording_id, person_id));

-- Memory Scrapbook: {point ref: {page, drawings}} as JSON. It belongs to the points of this recording.
CREATE TABLE IF NOT EXISTS scrapbooks (
  recording_id TEXT PRIMARY KEY REFERENCES recordings(id) ON DELETE CASCADE, pages TEXT NOT NULL);

-- added_by is a member. removed_at is set for a minute so that removing can be undone; then the photo is deleted.
CREATE TABLE IF NOT EXISTS photos (
  id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  added_by TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE, path TEXT NOT NULL, caption TEXT NOT NULL DEFAULT '',
  width INTEGER NOT NULL, height INTEGER NOT NULL, created_at REAL NOT NULL, removed_at REAL);

-- The family's words in another language, for reading only. source_id is the point, recording (its title), moment, difference,
-- photo or conversation the words belong to, and they are deleted with it.
CREATE TABLE IF NOT EXISTS translations (
  source_id TEXT NOT NULL, language TEXT NOT NULL, original TEXT NOT NULL, translated TEXT NOT NULL,
  PRIMARY KEY (source_id, language, original));
CREATE TRIGGER IF NOT EXISTS forget_points_words AFTER DELETE ON points
  BEGIN DELETE FROM translations WHERE source_id = old.id; END;
CREATE TRIGGER IF NOT EXISTS forget_recordings_words AFTER DELETE ON recordings
  BEGIN DELETE FROM translations WHERE source_id = old.id; END;
CREATE TRIGGER IF NOT EXISTS forget_moments_words AFTER DELETE ON moments
  BEGIN DELETE FROM translations WHERE source_id = old.id; END;
CREATE TRIGGER IF NOT EXISTS forget_differences_words AFTER DELETE ON differences
  BEGIN DELETE FROM translations WHERE source_id = old.id; END;
CREATE TRIGGER IF NOT EXISTS forget_photos_words AFTER DELETE ON photos
  BEGIN DELETE FROM translations WHERE source_id = old.id; END;
-- What the "What I missed" board adds to a comparison: lines whose rest nobody told. ask: next, why or who.
CREATE TABLE IF NOT EXISTS open_ends (
  comparison_id TEXT NOT NULL REFERENCES comparisons(id) ON DELETE CASCADE,
  point_id TEXT NOT NULL REFERENCES points(id) ON DELETE CASCADE, ask TEXT NOT NULL, PRIMARY KEY (comparison_id, point_id));
-- What a person did with a note on their own board: remembered, unclear or dismissed. note_key is made in server/board.py.
CREATE TABLE IF NOT EXISTS note_marks (
  member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE, note_key TEXT NOT NULL, mark TEXT NOT NULL,
  marked_at REAL NOT NULL, PRIMARY KEY (member_id, note_key));
CREATE TRIGGER IF NOT EXISTS forget_conversations_words AFTER DELETE ON conversations
  BEGIN DELETE FROM translations WHERE source_id = old.id; END;
"""


def prepare():
    global _open
    for name in ("avatars", "recordings", "photos", "clips"):
        (DATA / name).mkdir(parents=True, exist_ok=True)
    with connect() as con:
        con.execute("PRAGMA journal_mode = WAL")
        con.executescript(SCHEMA)
        there = {c["name"] for c in con.execute("PRAGMA table_info(recordings)")}
        for name, kind in (("title", "TEXT NOT NULL DEFAULT ''"), ("levels", "TEXT NOT NULL DEFAULT '[]'"),
                           ("edited", "INTEGER NOT NULL DEFAULT 0")):  # a database made before steps 4 and 5
            if name not in there:
                con.execute(f"ALTER TABLE recordings ADD COLUMN {name} {kind}")
        if "method" not in {c["name"] for c in con.execute("PRAGMA table_info(comparisons)")}:
            con.execute("ALTER TABLE comparisons ADD COLUMN method INTEGER NOT NULL DEFAULT 1")
        # Before the "What I missed" board. noted: its small details and open ends are found. kind: event, or detail for a small one.
        for table, column, kind in (("comparisons", "noted", "INTEGER NOT NULL DEFAULT 0"),
                                    ("board_lines", "to_everyone", "INTEGER NOT NULL DEFAULT 0"), ("moments", "kind", "TEXT NOT NULL DEFAULT 'event'")):
            if column not in {c["name"] for c in con.execute(f"PRAGMA table_info({table})")}:
                con.execute(f"ALTER TABLE {table} ADD COLUMN {column} {kind}")
    if _open is None:
        # When the last connection closes, SQLite tidies up its log, which can take half a second after every save.
        # One connection that stays open prevents that.
        _open = sqlite3.connect(DATA / "app.db", check_same_thread=False)
        _open.execute("SELECT count(*) FROM people").fetchone()


@contextmanager
def connect():
    """One connection per request. Everything in the block is saved together, or not at all."""
    con = sqlite3.connect(DATA / "app.db", timeout=10)
    con.row_factory = sqlite3.Row
    con.execute("PRAGMA foreign_keys = ON")
    try:
        with con:
            yield con
    finally:
        con.close()
