"""Private cards: what one person on a board gets from one note. Every rule about who may see a line is in this file.
A receiver learns only about their own lines, and never that a line was taken back or that someone else has a card."""
import time
import uuid

from server import cards, db, login

HAS = "delivered_at IS NOT NULL AND taken_back_at IS NULL"  # this person has the line now


# ---------- giving and taking back ----------

def _has_lines(con, recording_id, person_id):
    return con.execute(f"""SELECT 1 FROM line_people JOIN board_lines l ON l.id = line_id
                           WHERE l.recording_id = ? AND person_id = ? AND {HAS}""", (recording_id, person_id)).fetchone()


def give(con, line, person_ids, everyone):
    """Exactly these people have the line from now on. An empty list means nobody: it stays with its speaker."""
    now, note, chosen = time.time(), line["recording_id"], set(person_ids)
    before = {r["person_id"] for r in con.execute(f"SELECT person_id FROM line_people WHERE line_id = ? AND {HAS}", (line["id"],))}
    con.execute("DELETE FROM line_people WHERE line_id = ? AND delivered_at IS NULL", (line["id"],))
    for person in chosen - before:
        con.execute("""INSERT INTO line_people (line_id, person_id, delivered_at) VALUES (?, ?, ?)
                       ON CONFLICT DO UPDATE SET delivered_at = excluded.delivered_at, taken_back_at = NULL""", (line["id"], person, now))
        con.execute("""INSERT INTO private_cards (id, recording_id, person_id, sent_at) VALUES (?, ?, ?, ?)
                       ON CONFLICT DO UPDATE SET sent_at = excluded.sent_at, opened_at = NULL""", (uuid.uuid4().hex, note, person, now))
    for person in before - chosen:
        con.execute("UPDATE line_people SET taken_back_at = ? WHERE line_id = ? AND person_id = ?", (now, line["id"], person))
        # The title and the picture may tell of this line, so they go too.
        con.execute("DELETE FROM card_designs WHERE card_type = 'private' AND source_id = ? AND person_id = ?", (note, person))
        if not _has_lines(con, note, person):
            con.execute("DELETE FROM private_cards WHERE recording_id = ? AND person_id = ?", (note, person))
    # Once said to everyone, it stays marked so. Changing the mark would tell the others that somebody lost the line.
    con.execute("UPDATE board_lines SET status = ?, why = '', named = '', to_everyone = max(to_everyone, ?) WHERE id = ?",
                ("delivered" if chosen else "taken_back", int(len(everyone) > 1 and chosen == set(everyone)), line["id"]))


def plan(con, line, person_ids):
    """On a work board: these people get the line at the next Send all. Whoever has it and should not loses it at once."""
    chosen = set(person_ids)
    has = {r["person_id"] for r in con.execute(f"SELECT person_id FROM line_people WHERE line_id = ? AND {HAS}", (line["id"],))}
    con.execute("DELETE FROM line_people WHERE line_id = ? AND delivered_at IS NULL", (line["id"],))
    if has - chosen:
        give(con, line, has & chosen, ())
    for person in chosen - has:
        con.execute("""INSERT INTO line_people (line_id, person_id) VALUES (?, ?)
                       ON CONFLICT DO UPDATE SET delivered_at = NULL, taken_back_at = NULL""", (line["id"], person))
    con.execute("UPDATE board_lines SET status = ?, why = '', named = '' WHERE id = ?",
                ("ready" if chosen - has else "delivered" if chosen else "taken_back", line["id"]))


def waiting(con, recording_id):
    """What Send all would send now: {person id: {line ids}}."""
    found = {}
    for r in con.execute("""SELECT line_id, person_id FROM line_people JOIN board_lines l ON l.id = line_id
                            WHERE l.recording_id = ? AND l.status = 'ready' AND delivered_at IS NULL AND taken_back_at IS NULL""", (recording_id,)):
        found.setdefault(r["person_id"], set()).add(r["line_id"])
    return found


def send(con, recording_id, everyone):
    """Every sorted line of a note goes to its people. Held lines stay."""
    for line in con.execute("SELECT * FROM board_lines WHERE recording_id = ? AND status = 'ready' ORDER BY number", (recording_id,)).fetchall():
        people = [r["person_id"] for r in con.execute("SELECT person_id FROM line_people WHERE line_id = ? AND taken_back_at IS NULL", (line["id"],))]
        give(con, line, people, everyone)


# ---------- how a card looks ----------

def content(con, design):
    """What the designer reads: only this person's lines. What was said to everyone counts only when there is nothing else."""
    title = con.execute("SELECT title FROM conversations WHERE id = ?", (design["conversation_id"],)).fetchone()["title"]
    lines = _lines(con, design["source_id"], design["person_id"])
    mine = [x for x in lines if not x["to_everyone"]] or lines
    return title, {f"p{n}": x["text"] for n, x in enumerate(mine, 1)}


def design(recording_id=None):
    """Cards that have no picture yet get one. They can be opened and heard before that. A work card is plain: it has no picture,
    and the feedback on it is not sent to an AI again."""
    with db.connect() as con:
        waiting = con.execute("""SELECT k.recording_id, k.person_id, m.conversation_id FROM private_cards k
                                 JOIN recordings r ON r.id = k.recording_id JOIN members m ON m.id = r.member_id
                                 JOIN conversations c ON c.id = m.conversation_id
                                 WHERE c.type != 'work' AND k.recording_id = COALESCE(?, k.recording_id) AND NOT EXISTS (SELECT 1 FROM card_designs d
                                   WHERE d.card_type = 'private' AND d.source_id = k.recording_id AND d.person_id = k.person_id)""",
                              (recording_id,)).fetchall()
        made = []
        for w in waiting:
            design_id = uuid.uuid4().hex
            if con.execute("""INSERT OR IGNORE INTO card_designs (id, conversation_id, card_type, source_id, person_id, status, created_at)
                              VALUES (?, ?, 'private', ?, ?, 'designing', ?)""",
                           (design_id, w["conversation_id"], w["recording_id"], w["person_id"], time.time())).rowcount:
                made.append(design_id)
    for design_id in made:
        cards.remake(design_id)


# ---------- who may see what ----------

def _lines(con, recording_id, person_id, until=None):
    """This person's lines. until: only those they already had when they shared the card."""
    return con.execute(f"""SELECT l.id, l.text, l.to_everyone FROM board_lines l JOIN line_people p ON p.line_id = l.id
                           WHERE l.recording_id = ? AND p.person_id = ? AND p.delivered_at IS NOT NULL AND p.taken_back_at IS NULL
                             AND p.delivered_at <= COALESCE(?, p.delivered_at)
                           ORDER BY l.to_everyone, l.number""", (recording_id, person_id, until)).fetchall()


def _cards(con, mine, where="1", values=()):
    """The cards this device may open. mine: {conversation id: the member it is there}. A work card is never shared."""
    if not mine:
        return []
    marks = ",".join("?" * len(mine))
    rows = con.execute(f"""SELECT k.*, c.id AS conversation_id, c.title, c.type, s.person_id AS speaker_id, me.person_id AS my_id
                           FROM private_cards k JOIN recordings r ON r.id = k.recording_id JOIN members s ON s.id = r.member_id
                           JOIN conversations c ON c.id = s.conversation_id JOIN members me ON me.conversation_id = c.id AND me.id IN ({marks})
                           WHERE (k.person_id = me.person_id OR k.shared_at IS NOT NULL AND c.type != 'work') AND {where}
                           ORDER BY k.sent_at DESC""", (*mine.values(), *values)).fetchall()
    found = []
    for r in rows:
        own = r["person_id"] == r["my_id"]
        lines = _lines(con, r["recording_id"], r["person_id"], None if own else r["shared_at"])
        if lines:
            found.append((r, own, lines))
    return found


def memberships(con, device):
    """Who this device is in each conversation: as in as_member, the person it was last opened as. Without the
    login of a work board this device is nobody there."""
    rows = con.execute(f"""SELECT m.id, m.conversation_id FROM device_members d JOIN members m ON m.id = d.member_id
                          JOIN conversations c ON c.id = m.conversation_id WHERE d.device_id = ? AND {login.OPEN} ORDER BY d.opened_at""", (device["id"],)) if device else []
    return {r["conversation_id"]: r["id"] for r in rows}


def _summary(con, row, own, person_json):
    person = lambda i: person_json(con.execute("SELECT * FROM people WHERE id = ?", (i,)).fetchone())
    return {"id": row["id"], "conversation_id": row["conversation_id"], "title": row["title"], "type": row["type"], "mine": own,
            "sender": person(row["speaker_id"]), "receiver": person(row["person_id"]),
            "new": own and row["opened_at"] is None,
            # When a shared card arrived or changed is its owner's business.
            "at": row["sent_at"] if own else row["shared_at"]}


def inbox(con, device, person_json):
    """My cards, and those that others chose to share."""
    return [_summary(con, row, own, person_json) for row, own, _ in _cards(con, memberships(con, device))]


def card(con, device, card_id, person_json):
    found = _cards(con, memberships(con, device), "k.id = ?", (card_id,))
    if not found:
        return None
    row, own, lines = found[0]
    # A line that came after sharing is not shared until its owner says so. Until then the picture, which may show it, is not either.
    late = 0 if row["shared_at"] is None else len(_lines(con, row["recording_id"], row["person_id"])) - len(
        _lines(con, row["recording_id"], row["person_id"], row["shared_at"]))
    look = con.execute("SELECT * FROM card_designs WHERE card_type = 'private' AND source_id = ? AND person_id = ?",
                       (row["recording_id"], row["person_id"])).fetchone() if own or not late else None
    if own:
        con.execute("UPDATE private_cards SET opened_at = ? WHERE id = ? AND opened_at IS NULL", (time.time(), card_id))
    return {**_summary(con, row, own, person_json),
            "lines": [{"id": x["id"], "text": x["text"], "to_everyone": bool(x["to_everyone"]), "clip_url": f"/api/lines/{x['id']}/clip"} for x in lines],
            "design": {"id": look["id"], "openui": look["openui_text"], "status": look["status"],
                       "remakes_left": look["remakes_left"] if own else 0} if look else None,
            "shared": row["shared_at"] is not None, "not_shared": late if own else 0}


def share(con, device, card_id, on):
    """Only the person the card is for can do this."""
    found = _cards(con, memberships(con, device), "k.id = ?", (card_id,))
    if not found or not found[0][1] or found[0][0]["type"] == "work":
        return False
    con.execute("UPDATE private_cards SET shared_at = ? WHERE id = ?", (time.time() if on else None, card_id))
    return True


def may_hear(con, device, line_id):
    """True when this line is on a card that this device may open."""
    line = con.execute("SELECT recording_id FROM board_lines WHERE id = ?", (line_id,)).fetchone()
    return bool(line) and any(line_id in {x["id"] for x in lines}
                              for _, _, lines in _cards(con, memberships(con, device), "k.recording_id = ?", (line["recording_id"],)))


def owns_design(con, device, design):
    return any(own and row["person_id"] == design["person_id"]
               for row, own, _ in _cards(con, memberships(con, device), "k.recording_id = ?", (design["source_id"],)))
