"""The login of work boards. A private link says who someone is; on a work board they must also know their own password,
because a forwarded link would expose private feedback. A person chooses it when they first open their link. It counts for every
work board of the same manager, who wrote all the feedback on them and is therefore the one who may reset it."""
import hashlib
import hmac
import secrets
import time

SHORTEST = 8
LASTS = 12 * 3600   # a login ends this long after the person last used a work board
TRIES = 5           # wrong passwords before a pause, which doubles each time after that
PAUSE = 60

# In a query with device_members d, members m and conversations c: true unless a login is missing.
OPEN = """(c.type != 'work' OR EXISTS (SELECT 1 FROM logins_open o
             WHERE o.device_id = d.device_id AND o.person_id = m.person_id AND o.ends_at > unixepoch()))"""


def _hash(password, salt):
    return hashlib.scrypt(password.encode(), salt=salt, n=2 ** 14, r=8, p=1)


def is_open(con, device, person_id):
    return bool(device) and con.execute("SELECT 1 FROM logins_open WHERE device_id = ? AND person_id = ? AND ends_at > unixepoch()",
                                        (device["id"], person_id)).fetchone() is not None


def has_password(con, person_id):
    return con.execute("SELECT 1 FROM logins WHERE person_id = ?", (person_id,)).fetchone() is not None


def enter(con, device_id, person_id, password):
    """Logs this device in and returns "", or says why not. The first password someone gives becomes theirs."""
    now = time.time()
    row = con.execute("SELECT * FROM logins WHERE person_id = ?", (person_id,)).fetchone()
    if row and row["wait_until"] > now:
        return "Too many wrong passwords. Wait a little, then try again."
    if not row:
        if len(password) < SHORTEST:
            return f"Choose a password with at least {SHORTEST} characters."
        salt = secrets.token_bytes(16)
        con.execute("INSERT INTO logins (person_id, salt, hash) VALUES (?, ?, ?)", (person_id, salt, _hash(password, salt)))
    elif not hmac.compare_digest(_hash(password, row["salt"]), row["hash"]):
        wrong = row["wrong"] + 1
        wait = now + PAUSE * 2 ** min(wrong - TRIES, 6) if wrong >= TRIES else 0
        con.execute("UPDATE logins SET wrong = ?, wait_until = ? WHERE person_id = ?", (wrong, wait, person_id))
        return "That password is not right."
    con.execute("UPDATE logins SET wrong = 0, wait_until = 0 WHERE person_id = ?", (person_id,))
    leave(con, device_id)  # one person at a time, also on a computer that several people use
    con.execute("INSERT INTO logins_open VALUES (?, ?, ?)", (device_id, person_id, now + LASTS))
    return ""


def stay(con, device, person_id):
    """Using a board keeps the login open."""
    con.execute("UPDATE logins_open SET ends_at = unixepoch() + ? WHERE device_id = ? AND person_id = ? AND ends_at < unixepoch() + ?",
                (LASTS, device["id"], person_id, LASTS - 600))


def leave(con, device_id):
    con.execute("DELETE FROM logins_open WHERE device_id = ?", (device_id,))


def forget(con, person_id):
    """They choose a new password with their next link. Every login and every older link of theirs stops working first."""
    con.execute("DELETE FROM logins WHERE person_id = ?", (person_id,))
    con.execute("DELETE FROM logins_open WHERE person_id = ?", (person_id,))
    con.execute("""UPDATE members SET join_token_hash = NULL WHERE person_id = ?
                   AND conversation_id IN (SELECT id FROM conversations WHERE type = 'work')""", (person_id,))
