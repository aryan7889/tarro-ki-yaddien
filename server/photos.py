"""Keeps the shared photos of a memory conversation. A phone sends each photo twice, large and small, already turned into
JPEG. Whatever else is stored inside the file, such as where it was taken, is dropped here as well."""
import threading
import time
import uuid

from server import db

MAX_BYTES = 8 * 1024 * 1024
MAX_SIDE = 4096
UNDO_SECONDS = 60  # a removed photo can come back for this long; then its files are deleted

SIZE_MARKERS = {*range(0xC0, 0xD0)} - {0xC4, 0xC8, 0xCC}


def folder():
    return db.DATA / "photos"


def clean(data):
    """(JPEG with only the picture and its colours, width, height), or None if it is not a JPEG we can read."""
    if not data.startswith(b"\xff\xd8"):
        return None
    out, at, size = bytearray(b"\xff\xd8"), 2, None
    while at + 4 <= len(data) and data[at] == 0xFF:
        marker, length = data[at + 1], int.from_bytes(data[at + 2:at + 4], "big")
        part = data[at:at + 2 + length]
        if length < 2 or len(part) < length + 2:
            return None
        if marker in SIZE_MARKERS and length >= 8:
            size = int.from_bytes(part[7:9], "big"), int.from_bytes(part[5:7], "big")
        if marker == 0xDA:  # the picture itself, up to the end mark; anything after that is not part of it
            end = data.find(b"\xff\xd9", at)
            if end < 0 or not size or not all(0 < side <= MAX_SIDE for side in size):
                return None
            return bytes(out + data[at:end + 2]), *size
        extra = 0xE0 <= marker <= 0xEF or marker == 0xFE
        if not extra or marker == 0xEE or part[4:16] == b"ICC_PROFILE\0":
            out += part
        at += 2 + length
    return None


def read(upload):
    data = upload.file.read(MAX_BYTES + 1)
    return clean(data) if len(data) <= MAX_BYTES else None


def add(con, conversation_id, member_id, large, small):
    photo_id = uuid.uuid4().hex
    data, width, height = large
    (folder() / f"{photo_id}.jpg").write_bytes(data)
    (folder() / f"{photo_id}-small.jpg").write_bytes(small[0])
    con.execute("INSERT INTO photos (id, conversation_id, added_by, path, width, height, created_at) VALUES (?,?,?,?,?,?,?)",
                (photo_id, conversation_id, member_id, f"{photo_id}.jpg", width, height, time.time()))
    return photo_id


def path(row, small):
    return folder() / (row["path"].replace(".jpg", "-small.jpg") if small else row["path"])


def listed(con, conversation_id):
    rows = con.execute("""SELECT * FROM photos WHERE conversation_id = ? AND removed_at IS NULL
                          ORDER BY created_at, rowid""", (conversation_id,)).fetchall()
    return [{"id": p["id"], "added_by": p["added_by"], "caption": p["caption"], "width": p["width"], "height": p["height"],
             "url": f"/api/photos/{p['id']}/file", "small_url": f"/api/photos/{p['id']}/file?small=true"} for p in rows]


def delete_removed(older_than=UNDO_SECONDS):
    with db.connect() as con:
        rows = con.execute("SELECT * FROM photos WHERE removed_at <= ?", (time.time() - older_than,)).fetchall()
        con.executemany("DELETE FROM photos WHERE id = ?", [(r["id"],) for r in rows])
    for r in rows:
        for small in (True, False):
            path(r, small).unlink(missing_ok=True)


def delete_later():
    timer = threading.Timer(UNDO_SECONDS + 1, delete_removed)
    timer.daemon = True
    timer.start()
