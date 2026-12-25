"""Memory Scrapbook: which page of a person's book each point belongs on. It is worked out once per story and kept. The pages
themselves are drawn in web/src/scrapbook. Without this, the book simply shows all the points in the order they were told."""
import json

import config
import scrapbook as sorter

from server import cards, db


def sort(points):
    """What the AI does. Tests replace it."""
    return sorter.sort(config.get_client(), points, cards.stickers())


def make(recording_id):
    with db.connect() as con:
        points = {f"p{p['position']}": p["text"] for p in con.execute(
            "SELECT position, text FROM points WHERE recording_id = ? ORDER BY position", (recording_id,))}
    if not points:
        return
    try:
        pages = sort(points)
    except Exception as error:  # tried again when the server starts next
        print(f"scrapbook {recording_id} failed: {type(error).__name__}")
        return
    with db.connect() as con:  # the story may have been deleted meanwhile
        con.execute("INSERT OR REPLACE INTO scrapbooks SELECT id, ? FROM recordings WHERE id = ? AND status = 'ready'",
                    (json.dumps(pages), recording_id))


def resume_unfinished():
    with db.connect() as con:
        none = [r["id"] for r in con.execute(
            "SELECT id FROM recordings WHERE status = 'ready' AND id IN (SELECT recording_id FROM points) AND id NOT IN (SELECT recording_id FROM scrapbooks)")]
    for recording_id in none:
        make(recording_id)


def saved(con, recording_id):
    row = con.execute("SELECT pages FROM scrapbooks WHERE recording_id = ?", (recording_id,)).fetchone()
    return json.loads(row["pages"]) if row else None
