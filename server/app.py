"""The app's server. Every endpoint checks who is asking before it answers; a "no" always looks like "not found"."""
import hashlib
import json
import os
import secrets
import socket
import threading
import time
import uuid
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Annotated, Literal

from fastapi import BackgroundTasks, Depends, FastAPI, File, Form, HTTPException, Request, Response, UploadFile
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, StringConstraints
from starlette.exceptions import HTTPException as StarletteHTTPException

from server import audio, board, cards, comparison, db, live, login, photos, private, shared, sorting, story, translation

COOKIE = "yaadein_device"
YEAR = 365 * 24 * 3600
MAX_AVATAR = 2 * 1024 * 1024
MAX_LIVE = 640_000  # 20 seconds of sound
DIST = Path(__file__).resolve().parent.parent / "web" / "dist"

Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=40)]
Relation = Annotated[str, StringConstraints(strip_whitespace=True, max_length=40)]
Password = Annotated[str, StringConstraints(min_length=1, max_length=200)]
Portrait = Annotated[int, Form(ge=0, le=99)]


@asynccontextmanager
async def lifespan(_):
    db.prepare()
    threading.Thread(target=story.resume_unfinished, daemon=True).start()
    threading.Thread(target=sorting.resume_unfinished, daemon=True).start()
    photos.delete_removed(older_than=0)
    yield


app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)


def new_id():
    return uuid.uuid4().hex


def hashed(token):
    return hashlib.sha256(token.encode()).hexdigest()


def not_found():
    return HTTPException(404, "Not found")


# ---------- who is asking ----------

def current_device(request: Request):
    """The device behind this request, or None for a new one."""
    token = request.cookies.get(COOKIE)
    if not token:
        return None
    with db.connect() as con:
        return con.execute("SELECT * FROM devices WHERE token_hash = ?", (hashed(token),)).fetchone()


Device = Annotated[object, Depends(current_device)]


def ensure_device(con, device, request, response):
    if device:
        return device["id"]
    token, device_id = secrets.token_urlsafe(32), new_id()
    con.execute("INSERT INTO devices VALUES (?, ?, NULL, ?)", (device_id, hashed(token), time.time()))
    response.set_cookie(COOKIE, token, max_age=YEAR, httponly=True, samesite="lax",
                        secure=request.url.scheme == "https")
    return device_id


def own_person(device):
    """The profile of the device's owner. Needed to host and to save people."""
    if not device or not device["person_id"]:
        raise HTTPException(403, "Tell us your name first.")
    return device["person_id"]


def opened_as(con, device, conversation_id):
    """The conversation and the member this device last opened it as. It does not check the login of a work board."""
    row = device and con.execute(
        """SELECT c.*, m.id AS me, m.person_id AS my_person FROM device_members d JOIN members m ON m.id = d.member_id
           JOIN conversations c ON c.id = m.conversation_id
           WHERE d.device_id = ? AND c.id = ? ORDER BY d.opened_at DESC LIMIT 1""",
        (device["id"], conversation_id)).fetchone()
    if not row:
        raise not_found()
    return row


def as_member(con, device, conversation_id):
    """Like opened_as, and on a work board that person must be logged in here. Only a device that joined before is told so."""
    row = opened_as(con, device, conversation_id)
    if row["type"] == "work":
        if not login.is_open(con, device, row["my_person"]):
            raise HTTPException(401, "Log in to open this board.")
        login.stay(con, device, row["my_person"])
    return row


def is_host(con, device, conversation):
    if conversation["type"] == "work":  # never through another person who used this device
        return conversation["my_person"] == conversation["host_id"]
    return con.execute(
        """SELECT 1 FROM device_members d JOIN members m ON m.id = d.member_id
           WHERE d.device_id = ? AND m.conversation_id = ? AND m.person_id = ?""",
        (device["id"], conversation["id"], conversation["host_id"])).fetchone() is not None


def as_host(con, device, conversation_id):
    conversation = as_member(con, device, conversation_id)
    if not is_host(con, device, conversation):
        raise not_found()
    return conversation


# ---------- people ----------

def person_json(p):
    photo = f"/api/people/{p['id']}/photo?v={Path(p['avatar_path']).stem[:8]}" if p["avatar_path"] else None
    return {"id": p["id"], "name": p["name"], "relation": p["relation"], "portrait": p["portrait"], "photo_url": photo}


def save_photo(photo):
    """The browser shrinks photos to a small JPEG first, so anything else is refused."""
    if photo is None:
        return None
    data = photo.file.read(MAX_AVATAR + 1)
    if len(data) > MAX_AVATAR or not data.startswith(b"\xff\xd8\xff"):
        raise HTTPException(422, "That photo could not be used. Try another one.")
    name = f"{new_id()}.jpg"
    (db.DATA / "avatars" / name).write_bytes(data)
    return name


@app.get("/api/me")
def get_me(device: Device):
    if not device:
        return {"person": None, "suggested_name": "", "work": "new"}
    with db.connect() as con:
        person = con.execute("SELECT * FROM people WHERE id = ?", (device["person_id"],)).fetchone()
        joined_as = con.execute(
            """SELECT p.name FROM device_members d JOIN members m ON m.id = d.member_id
               JOIN people p ON p.id = m.person_id WHERE d.device_id = ? ORDER BY d.opened_at DESC LIMIT 1""",
            (device["id"],)).fetchone()
        # What a new work board needs from me: a new password, my password, or nothing because I am logged in.
        work = "new" if not person or not login.has_password(con, person["id"]) else \
            "open" if login.is_open(con, device, person["id"]) else "password"
    return {"person": person_json(person) if person else None, "suggested_name": joined_as["name"] if joined_as else "", "work": work}


@app.post("/api/me")
def set_me(request: Request, response: Response, device: Device, name: Annotated[Name, Form()],
           portrait: Portrait = 0, photo: Annotated[UploadFile | None, File()] = None):
    avatar = save_photo(photo)
    with db.connect() as con:
        device_id = ensure_device(con, device, request, response)
        person_id = device["person_id"] if device else None
        if person_id:
            con.execute("UPDATE people SET name = ?, portrait = ?, avatar_path = COALESCE(?, avatar_path) WHERE id = ?",
                        (name, portrait, avatar, person_id))
        else:
            person_id = new_id()
            con.execute("INSERT INTO people (id, created_by, name, avatar_path, portrait, created_at) VALUES (?,?,?,?,?,?)",
                        (person_id, person_id, name, avatar, portrait, time.time()))
            con.execute("UPDATE devices SET person_id = ? WHERE id = ?", (person_id, device_id))
        return person_json(con.execute("SELECT * FROM people WHERE id = ?", (person_id,)).fetchone())


@app.get("/api/people")
def list_people(device: Device):
    me = own_person(device)
    with db.connect() as con:
        rows = con.execute("SELECT * FROM people WHERE created_by = ? AND id != ? ORDER BY created_at, rowid", (me, me)).fetchall()
    return [{**person_json(p), "other_names": json.loads(p["other_names"])} for p in rows]


@app.post("/api/people")
def add_person(device: Device, name: Annotated[Name, Form()], relation: Annotated[Relation, Form()] = "",
               portrait: Portrait = 0, photo: Annotated[UploadFile | None, File()] = None):
    me = own_person(device)
    avatar, person_id = save_photo(photo), new_id()
    with db.connect() as con:
        con.execute(
            "INSERT INTO people (id, created_by, name, relation, avatar_path, portrait, created_at) VALUES (?,?,?,?,?,?,?)",
            (person_id, me, name, relation, avatar, portrait, time.time()))
        person = con.execute("SELECT * FROM people WHERE id = ?", (person_id,)).fetchone()
    return {**person_json(person), "other_names": []}


@app.get("/api/people/{person_id}/photo")
def get_photo(person_id: str, device: Device):
    """Only for whoever saved this person and for people in a conversation with them."""
    if not device:
        raise not_found()
    with db.connect() as con:
        row = con.execute(
            f"""SELECT avatar_path FROM people p WHERE p.id = :person AND avatar_path IS NOT NULL AND (
                 p.created_by = :me OR EXISTS (
                   SELECT 1 FROM members theirs JOIN members mine ON mine.conversation_id = theirs.conversation_id
                   JOIN device_members d ON d.member_id = mine.id JOIN conversations c ON c.id = mine.conversation_id
                   WHERE theirs.person_id = p.id AND d.device_id = :device AND {login.OPEN.replace('m.person_id', 'mine.person_id')}))""",
            {"person": person_id, "me": device["person_id"], "device": device["id"]}).fetchone()
    if not row:
        raise not_found()
    return FileResponse(db.DATA / "avatars" / row["avatar_path"], media_type="image/jpeg",
                        headers={"Cache-Control": "private, max-age=86400"})


# ---------- conversations ----------

class PersonChoice(BaseModel):
    id: str
    other_names: list[Annotated[str, StringConstraints(strip_whitespace=True, max_length=40)]] | None = None


class NewConversation(BaseModel):
    type: Literal["memory", "family", "friends", "work"]
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
    question: Annotated[str, StringConstraints(strip_whitespace=True, max_length=160)] = ""
    people: list[PersonChoice]
    password: Password | None = None  # for a work board, unless I am logged in


def link_base(request):
    """Links must open on other phones, where "localhost" would mean the phone itself."""
    if os.environ.get("PUBLIC_URL"):
        return os.environ["PUBLIC_URL"].rstrip("/")
    if request.url.hostname not in ("localhost", "127.0.0.1", "::1"):
        return f"{request.url.scheme}://{request.url.netloc}"
    port = request.scope["server"][1]
    return f"http://{lan_address()}:{port}"


def lan_address():
    """This computer's address on the Wi-Fi. Connecting a UDP socket picks the route but sends nothing."""
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        try:
            s.connect(("192.0.2.1", 9))
            return s.getsockname()[0]
        except OSError:
            return "127.0.0.1"


def give_link(con, request, member_id):
    """Make a private link. It can be read only now; afterwards only its hash exists."""
    token = secrets.token_urlsafe(24)
    con.execute("UPDATE members SET join_token_hash = ? WHERE id = ?", (hashed(token), member_id))
    name = con.execute("SELECT p.name FROM members m JOIN people p ON p.id = m.person_id WHERE m.id = ?",
                       (member_id,)).fetchone()["name"]
    return {"member_id": member_id, "name": name, "url": f"{link_base(request)}/join/{token}"}


def add_member(con, conversation, choice):
    person = con.execute("SELECT id FROM people WHERE id = ? AND created_by = ? AND id != created_by",
                         (choice.id, conversation["host_id"])).fetchone()
    if not person:
        raise HTTPException(422, "One of these people is not in your saved people.")
    if choice.other_names is not None:
        names = [n for n in choice.other_names if n]
        con.execute("UPDATE people SET other_names = ? WHERE id = ?", (json.dumps(names, ensure_ascii=False), choice.id))
    member_id = new_id()
    con.execute("INSERT INTO members (id, conversation_id, person_id) VALUES (?, ?, ?)",
                (member_id, conversation["id"], choice.id))
    return member_id


def conversation_json(con, device, c):
    members = con.execute(
        """SELECT p.*, m.id AS member_id, m.joined_at, r.id AS recording_id, r.status AS recording_status,
             r.duration_sec, r.error, r.playback_path, r.edited FROM members m JOIN people p ON p.id = m.person_id
           LEFT JOIN recordings r ON r.id = (
             SELECT id FROM recordings WHERE member_id = m.id ORDER BY created_at DESC LIMIT 1)
           WHERE m.conversation_id = ? ORDER BY m.rowid""", (c["id"],)).fetchall()
    compared = comparison.status(con, c["id"])
    # On a board nobody may learn that someone else has recorded a note. Speakers get their own notes from another endpoint.
    open_to_all = c["type"] == "memory"
    return {
        "id": c["id"], "type": c["type"], "title": c["title"], "question": c["question"],
        "status": {"comparing": "processing", "ready": "ready"}.get(compared, c["status"]), "comparison": compared,
        "created_at": c["created_at"], "me": c["me"], "is_host": is_host(con, device, c),
        "locked": False,
        "members": [{"id": m["member_id"], "person": person_json(m), "joined": m["joined_at"] is not None,
                     "status": "not_recorded" if not open_to_all
                     else "recording" if live.is_recording(m["member_id"]) else m["recording_status"] or "not_recorded",
                     "recording": {"id": m["recording_id"], "status": m["recording_status"], "error": m["error"],
                                   "duration_sec": m["duration_sec"], "playable": m["playback_path"] is not None,
                                   "can_retry": m["recording_status"] in ("failed", "saved") and m["error"] not in story.FINAL,
                                   "edited": bool(m["edited"])}
                     if m["recording_id"] and open_to_all else None}
                    for m in members],
        "photos": photos.listed(con, c["id"]) if open_to_all else []}


def locked_json(con, c):
    """A work board in the list of someone who is not logged in: its title and their own name, so they can find it again."""
    me = con.execute("SELECT * FROM people WHERE id = ?", (c["my_person"],)).fetchone()
    return {"id": c["id"], "type": c["type"], "title": c["title"], "question": "", "status": c["status"], "comparison": "none",
            "created_at": c["created_at"], "me": c["me"], "is_host": False, "locked": True, "photos": [],
            "members": [{"id": c["me"], "person": {**person_json(me), "photo_url": None}, "joined": True, "status": "not_recorded", "recording": None}]}


@app.get("/api/conversations")
def list_conversations(device: Device):
    if not device:
        return []
    with db.connect() as con:
        ids = con.execute(
            """SELECT DISTINCT c.id, c.created_at FROM device_members d JOIN members m ON m.id = d.member_id
               JOIN conversations c ON c.id = m.conversation_id WHERE d.device_id = ? ORDER BY c.created_at DESC""",
            (device["id"],)).fetchall()
        found = [opened_as(con, device, row["id"]) for row in ids]
        return [conversation_json(con, device, c) if c["type"] != "work" or login.is_open(con, device, c["my_person"])
                else locked_json(con, c) for c in found]


@app.post("/api/conversations")
def create_conversation(body: NewConversation, request: Request, device: Device):
    me = own_person(device)
    if len({p.id for p in body.people}) != len(body.people) or not body.people:
        raise HTTPException(422, "Choose at least one other person.")
    now, conversation = time.time(), {"id": new_id(), "host_id": me}
    if body.type == "work":
        with db.connect() as con:
            problem = "" if login.is_open(con, device, me) else \
                login.enter(con, device["id"], me, body.password) if body.password else "A work board needs your password."
        if problem:  # raised here, so that a wrong try is counted
            raise HTTPException(422, problem)
    with db.connect() as con:
        con.execute("INSERT INTO conversations (id, host_id, type, title, question, created_at) VALUES (?,?,?,?,?,?)",
                    (conversation["id"], me, body.type, body.title, body.question, now))
        host_member = new_id()
        con.execute("INSERT INTO members (id, conversation_id, person_id, joined_at) VALUES (?,?,?,?)",
                    (host_member, conversation["id"], me, now))
        con.execute("INSERT INTO device_members VALUES (?, ?, ?)", (device["id"], host_member, now))
        links = [give_link(con, request, add_member(con, conversation, p)) for p in body.people]
    return {"id": conversation["id"], "links": links}


@app.get("/api/conversations/{conversation_id}")
def get_conversation(conversation_id: str, device: Device):
    with db.connect() as con:
        return conversation_json(con, device, as_member(con, device, conversation_id))


@app.post("/api/conversations/{conversation_id}/members")
def add_to_conversation(conversation_id: str, body: PersonChoice, request: Request, device: Device):
    with db.connect() as con:
        conversation = as_host(con, device, conversation_id)
        if con.execute("SELECT 1 FROM members WHERE conversation_id = ? AND person_id = ?",
                       (conversation_id, body.id)).fetchone():
            raise HTTPException(409, "This person is already here.")
        return give_link(con, request, add_member(con, conversation, body))


@app.post("/api/members/{member_id}/link")
def renew_link(member_id: str, request: Request, device: Device, forget: bool = False):
    """A new private link for one person. The old one stops working. forget: on a work board they also choose a new password."""
    with db.connect() as con:
        member = con.execute("SELECT conversation_id, person_id FROM members WHERE id = ?", (member_id,)).fetchone()
        if not member:
            raise not_found()
        conversation = as_host(con, device, member["conversation_id"])
        if forget:
            if conversation["type"] != "work" or member["person_id"] == conversation["host_id"]:
                raise not_found()
            login.forget(con, member["person_id"])
        return give_link(con, request, member_id)


class Login(BaseModel):
    password: Password


def member_of(con, token):
    member = con.execute(
        """SELECT m.id, m.conversation_id, m.person_id, c.host_id, c.type, c.title FROM members m
           JOIN conversations c ON c.id = m.conversation_id WHERE m.join_token_hash = ?""",
        (hashed(token),)).fetchone()
    if not member:
        raise not_found()
    return member


@app.post("/api/join/{token}/login")
def join_with_password(token: str, body: Login, request: Request, response: Response, device: Device):
    """Opens a work board. The first password someone gives becomes theirs."""
    with db.connect() as con:
        member = member_of(con, token)
        if member["type"] != "work":
            raise not_found()
        device_id = ensure_device(con, device, request, response)
        problem = login.enter(con, device_id, member["person_id"], body.password)
        device = con.execute("SELECT * FROM devices WHERE id = ?", (device_id,)).fetchone()
    if problem:
        # The new device's cookie is lost with this answer, which is fine: it has opened nothing.
        raise HTTPException(422, problem)
    return let_in(member, request, response, device)


@app.post("/api/conversations/{conversation_id}/login")
def login_again(conversation_id: str, body: Login, device: Device):
    """For a device that opened this work board before."""
    with db.connect() as con:
        board_ = opened_as(con, device, conversation_id)
        # Only with a password that exists: after a reset the new link is needed, or anyone at this device could choose one.
        if board_["type"] != "work" or not login.has_password(con, board_["my_person"]):
            raise not_found()
        problem = login.enter(con, device["id"], board_["my_person"], body.password)
    if problem:
        raise HTTPException(422, problem)
    return {"conversation_id": conversation_id}


@app.post("/api/logout")
def logout(device: Device):
    if device:
        with db.connect() as con:
            login.leave(con, device["id"])
    return {"done": True}


@app.post("/api/join/{token}")
def join(token: str, request: Request, response: Response, device: Device):
    with db.connect() as con:
        member = member_of(con, token)
        if member["type"] == "work" and not login.is_open(con, device, member["person_id"]):
            name = con.execute("SELECT name FROM people WHERE id = ?", (member["person_id"],)).fetchone()["name"]
            return {"conversation_id": None, "login": {"name": name, "title": member["title"], "new": not login.has_password(con, member["person_id"])}}
    return let_in(member, request, response, device)


def let_in(member, request, response, device):
    now = time.time()
    with db.connect() as con:
        device_id = ensure_device(con, device, request, response)
        con.execute("""INSERT INTO device_members VALUES (?, ?, ?)
                       ON CONFLICT DO UPDATE SET opened_at = excluded.opened_at""", (device_id, member["id"], now))
        con.execute("UPDATE members SET joined_at = COALESCE(joined_at, ?) WHERE id = ?", (now, member["id"]))
        if member["person_id"] == member["host_id"]:
            # The host on a second device: their saved people come along.
            con.execute("UPDATE devices SET person_id = COALESCE(person_id, ?) WHERE id = ?", (member["person_id"], device_id))
    return {"conversation_id": member["conversation_id"], "login": None}


# ---------- recordings of a memory conversation ----------

class Correction(BaseModel):
    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1000)]


def as_storyteller(con, device, conversation_id):
    """Like as_member, but never for a board: its notes are private and get their own endpoints."""
    conversation = as_member(con, device, conversation_id)
    if conversation["type"] != "memory":
        raise not_found()
    return conversation


def recording_for(con, device, recording_id, own):
    """A recording this device may play, or, with own, one it may change."""
    row = con.execute("""SELECT r.*, m.conversation_id FROM recordings r JOIN members m ON m.id = r.member_id
                         WHERE r.id = ?""", (recording_id,)).fetchone()
    if not row:
        raise not_found()
    conversation = as_storyteller(con, device, row["conversation_id"])
    if own and conversation["me"] != row["member_id"]:
        raise not_found()
    return row


def storyteller(conversation_id: str, device: Device):
    with db.connect() as con:
        return as_storyteller(con, device, conversation_id)["me"]


def known_language(language: str = "auto"):
    if language not in live.LANGUAGES:
        raise HTTPException(422, "This language is not supported.")
    return language


@app.post("/api/conversations/{conversation_id}/live")
async def live_words(request: Request, member_id: Annotated[str, Depends(storyteller)],
                     language: Annotated[str, Depends(known_language)], state: Literal["on", "paused", "end"] = "on"):
    """Raw sound in (16 kHz, 16-bit, mono), words out. Called a few times a second while recording."""
    return await hear(request, member_id, language, state)


async def hear(request, member_id, language, state):
    pcm = b""
    async for piece in request.stream():
        pcm += piece
        if len(pcm) > MAX_LIVE:
            raise HTTPException(413, "Too much sound at once.")
    if state == "paused":
        live.rest(member_id)
    return live.hear(member_id, language, pcm[:len(pcm) // 2 * 2] if state == "on" else b"", state == "end")


class Said(BaseModel):
    said: str = Field(max_length=6000)
    asked: list[Annotated[str, Field(max_length=300)]] = Field(default=[], max_length=10)


@app.post("/api/conversations/{conversation_id}/question")
def saathis_question(member_id: Annotated[str, Depends(storyteller)], body: Said):
    """One question about what this person just said, or none. It gets nothing but their own words and keeps nothing."""
    return {"question": live.question(member_id, body.said, body.asked)}


@app.post("/api/conversations/{conversation_id}/recordings")
def save_recording(conversation_id: str, jobs: BackgroundTasks, member_id: Annotated[str, Depends(storyteller)],
                   language: Annotated[str, Depends(known_language)], file: Annotated[UploadFile, File()]):
    original = audio.store(file)
    if not original:
        raise HTTPException(422, "This file is not a recording we can read, or it is larger than 95 MB.")
    with db.connect() as con:
        recording_id = audio.add(con, member_id, original, language)
    jobs.add_task(story.process, recording_id)
    return {"id": recording_id}


@app.post("/api/recordings/{recording_id}/retry")
def retry_recording(recording_id: str, jobs: BackgroundTasks, device: Device):
    with db.connect() as con:
        recording_for(con, device, recording_id, own=True)
        if con.execute("UPDATE recordings SET status = 'processing', error = NULL WHERE id = ? "
                       "AND (status IN ('failed', 'saved') OR status = 'ready' AND edited)",
                       (recording_id,)).rowcount:
            jobs.add_task(story.process, recording_id)
    return {"id": recording_id}


@app.delete("/api/recordings/{recording_id}")
def delete_recording(recording_id: str, jobs: BackgroundTasks, device: Device):
    """Deletes this person's story completely, with any older version still waiting to be replaced."""
    with db.connect() as con:
        row = recording_for(con, device, recording_id, own=True)
        rows = con.execute("SELECT * FROM recordings WHERE member_id = ?", (row["member_id"],)).fetchall()
        con.execute("DELETE FROM recordings WHERE member_id = ?", (row["member_id"],))
    for r in rows:
        audio.remove(r)
    jobs.add_task(comparison.when_everyone_is_ready, row["conversation_id"])
    return {"deleted": True}


@app.get("/api/recordings/{recording_id}/audio")
def play_recording(recording_id: str, device: Device):
    with db.connect() as con:
        row = recording_for(con, device, recording_id, own=False)
    if not row["playback_path"]:
        raise not_found()
    return FileResponse(audio.folder() / row["playback_path"], media_type="audio/mpeg",
                        headers={"Cache-Control": "private, no-cache"})


@app.get("/api/recordings/{recording_id}/points")
def get_points(recording_id: str, device: Device):
    """The title, the points and everything that was heard. Each point names its speaker by member id."""
    with db.connect() as con:
        row = recording_for(con, device, recording_id, own=False)
        points = con.execute("SELECT * FROM points WHERE recording_id = ? ORDER BY position", (recording_id,)).fetchall()
        heard = con.execute("SELECT id, number, text, start_sec, end_sec FROM sentences WHERE recording_id = ? ORDER BY number",
                            (recording_id,)).fetchall()
    return {"title": row["title"], "edited": bool(row["edited"]), "sentences": [dict(s) for s in heard],
            "points": [{"id": p["id"], "member_id": row["member_id"], "text": p["text"], "start_sec": p["start_sec"],
                        "end_sec": p["end_sec"], "clip_url": f"/api/points/{p['id']}/clip"} for p in points]}


@app.patch("/api/sentences/{sentence_id}")
def correct_sentence(sentence_id: str, body: Correction, device: Device):
    """The speaker corrects what was heard. The voice stays as it is, and so does the sentence's place in it."""
    with db.connect() as con:
        sentence = con.execute("SELECT recording_id FROM sentences WHERE id = ?", (sentence_id,)).fetchone()
        if not sentence:
            raise not_found()
        if recording_for(con, device, sentence["recording_id"], own=True)["status"] == "processing":
            raise HTTPException(409, "Your story is being prepared. Correct it when that is done.")
        con.execute("UPDATE sentences SET text = ? WHERE id = ?", (body.text, sentence_id))
        con.execute("UPDATE recordings SET edited = 1 WHERE id = ?", (sentence["recording_id"],))
    return {"id": sentence_id}


@app.get("/api/points/{point_id}/clip")
def play_point(point_id: str, device: Device):
    with db.connect() as con:
        point = con.execute("SELECT recording_id, clip_path FROM points WHERE id = ?", (point_id,)).fetchone()
        if not point:
            raise not_found()
        recording_for(con, device, point["recording_id"], own=False)
    return FileResponse(db.DATA / "clips" / point["clip_path"], media_type="audio/mpeg",
                        headers={"Cache-Control": "private, no-cache"})


# ---------- notes on a board. Only their speaker can see them ----------

def as_speaker(con, device, conversation_id):
    """Like as_member, but only for boards. On a work board only the manager records and sees notes."""
    conversation = as_member(con, device, conversation_id)
    if conversation["type"] == "memory" or conversation["type"] == "work" and not is_host(con, device, conversation):
        raise not_found()
    return conversation


def board_speaker(conversation_id: str, device: Device):
    with db.connect() as con:
        return as_speaker(con, device, conversation_id)["me"]


def note_for(con, device, recording_id):
    """A note this device's person recorded. For everyone else, the host included, it does not exist."""
    row = con.execute("""SELECT r.*, m.conversation_id, m.person_id, c.type FROM recordings r JOIN members m ON m.id = r.member_id
                         JOIN conversations c ON c.id = m.conversation_id WHERE r.id = ?""", (recording_id,)).fetchone()
    if not row or as_speaker(con, device, row["conversation_id"])["me"] != row["member_id"]:
        raise not_found()
    return row


def line_for(con, device, line_id):
    line = con.execute("SELECT * FROM board_lines WHERE id = ?", (line_id,)).fetchone()
    if not line:
        raise not_found()
    return line, note_for(con, device, line["recording_id"])


@app.post("/api/boards/{conversation_id}/live")
async def live_note_words(request: Request, member_id: Annotated[str, Depends(board_speaker)],
                          language: Annotated[str, Depends(known_language)], state: Literal["on", "paused", "end"] = "on"):
    return await hear(request, member_id, language, state)


@app.get("/api/boards/{conversation_id}/notes")
def get_notes(member_id: Annotated[str, Depends(board_speaker)]):
    """My own notes. It never says whether anyone else has recorded one."""
    with db.connect() as con:
        return sorting.notes(con, member_id)


@app.post("/api/boards/{conversation_id}/notes")
def save_note(jobs: BackgroundTasks, member_id: Annotated[str, Depends(board_speaker)],
              language: Annotated[str, Depends(known_language)], file: Annotated[UploadFile, File()]):
    """A new note. The ones before it stay."""
    original = audio.store(file)
    if not original:
        raise HTTPException(422, "This file is not a recording we can read, or it is larger than 95 MB.")
    with db.connect() as con:
        recording_id = audio.add(con, member_id, original, language)
    jobs.add_task(sorting.process, recording_id)
    return {"id": recording_id}


@app.get("/api/notes/{recording_id}/lines")
def get_lines(recording_id: str, device: Device):
    with db.connect() as con:
        note_for(con, device, recording_id)
        return sorting.lines(con, recording_id)


@app.get("/api/notes/{recording_id}/audio")
def play_note(recording_id: str, device: Device):
    with db.connect() as con:
        row = note_for(con, device, recording_id)
    if not row["playback_path"]:
        raise not_found()
    return FileResponse(audio.folder() / row["playback_path"], media_type="audio/mpeg",
                        headers={"Cache-Control": "private, no-store"})


@app.post("/api/notes/{recording_id}/retry")
def retry_note(recording_id: str, jobs: BackgroundTasks, device: Device):
    with db.connect() as con:
        note_for(con, device, recording_id)
        if con.execute("UPDATE recordings SET status = 'processing', error = NULL WHERE id = ? AND status = 'failed'",
                       (recording_id,)).rowcount:
            jobs.add_task(sorting.process, recording_id)
    return {"id": recording_id}


@app.delete("/api/notes/{recording_id}")
def delete_note(recording_id: str, device: Device):
    """The note, its lines and its clips are gone for everyone."""
    with db.connect() as con:
        row = note_for(con, device, recording_id)
        con.execute("DELETE FROM recordings WHERE id = ?", (recording_id,))
    audio.remove(row)
    return {"deleted": True}


class Receivers(BaseModel):
    people: list[str]


@app.patch("/api/lines/{line_id}")
def move_line(line_id: str, body: Receivers, jobs: BackgroundTasks, device: Device):
    """The speaker chooses who has a line: some people, everyone or, with an empty list, nobody. It disappears from the
    cards of everyone else at once. It also arrives at once, but on a work board only with Send all."""
    with db.connect() as con:
        line, note = line_for(con, device, line_id)
        everyone = sorting.receivers(con, note["conversation_id"], note["person_id"])
        if not set(body.people) <= set(everyone):
            raise HTTPException(422, "Choose people who are on this board.")
        if note["type"] == "work":
            private.plan(con, line, body.people)
        else:
            private.give(con, line, body.people, everyone)
    jobs.add_task(private.design, note["id"])
    return {"id": line_id}


class Checked(BaseModel):
    cards: dict[str, list[str]] = {}  # {person id: line ids}


@app.post("/api/notes/{recording_id}/send")
def send_note(recording_id: str, jobs: BackgroundTasks, device: Device, body: Checked = Checked()):
    """Send all: on a work board nothing reaches anyone before this. The manager's screen names every line it showed for every person,
    and only exactly that is sent. On other boards it sends notes from before there were cards."""
    with db.connect() as con:
        note = note_for(con, device, recording_id)
        if note["type"] == "work" and (note["status"] != "ready" or not body.cards
                                       or {p: set(ids) for p, ids in body.cards.items()} != private.waiting(con, recording_id)):
            raise HTTPException(409, "The cards have changed since you checked them. Check them again.")
        private.send(con, recording_id, sorting.receivers(con, note["conversation_id"], note["person_id"]))
    jobs.add_task(private.design, recording_id)
    return {"id": recording_id}


@app.get("/api/lines/{line_id}/clip")
def play_line(line_id: str, device: Device):
    """For the speaker, for whoever has the line, and for the board when its owner shared the card."""
    with db.connect() as con:
        if private.may_hear(con, device, line_id):
            line = con.execute("SELECT clip_path FROM board_lines WHERE id = ?", (line_id,)).fetchone()
        else:
            line, _ = line_for(con, device, line_id)
    return FileResponse(db.DATA / "clips" / line["clip_path"], media_type="audio/mpeg", headers={"Cache-Control": "private, no-store"})


# ---------- private cards ----------

@app.get("/api/me/cards")
def get_inbox(device: Device):
    """My private cards, and the cards others shared with a board I am on."""
    with db.connect() as con:
        return private.inbox(con, device, person_json)


@app.get("/api/cards/{card_id}")
def get_card(card_id: str, device: Device):
    with db.connect() as con:
        found = private.card(con, device, card_id, person_json)
    if not found:
        raise not_found()
    return found


@app.post("/api/cards/{card_id}/share")
@app.delete("/api/cards/{card_id}/share")
def share_card(card_id: str, request: Request, device: Device):
    """The receiver lets the whole board open this card, or stops that."""
    with db.connect() as con:
        if not private.share(con, device, card_id, request.method == "POST"):
            raise not_found()
    return {"id": card_id}


# ---------- postcards of a memory conversation ----------

@app.get("/api/conversations/{conversation_id}/postcards")
def get_postcards(conversation_id: str, device: Device):
    """Everyone's personal postcard. All members can see all of them."""
    with db.connect() as con:
        as_storyteller(con, device, conversation_id)
        return cards.personal(con, conversation_id)


@app.get("/api/conversations/{conversation_id}/words")
def get_words(conversation_id: str, language: str, jobs: BackgroundTasks, device: Device):
    """The words of the postcards and the comparison in another language: {original: translation}. Asking starts the work."""
    with db.connect() as con:
        as_storyteller(con, device, conversation_id)
        if language not in translation.LANGUAGES:
            raise HTTPException(422, "This language is not supported.")
        found, start = translation.words(con, conversation_id, language)
    if start:
        jobs.add_task(translation.run, conversation_id, language)
    return found


@app.post("/api/designs/{design_id}/remake")
def remake(design_id: str, jobs: BackgroundTasks, device: Device):
    """A new look for my own card. The points and voices never change."""
    with db.connect() as con:
        design = con.execute("SELECT * FROM card_designs WHERE id = ? AND card_type IN ('personal', 'private')", (design_id,)).fetchone()
        if not design:
            raise not_found()
        if design["card_type"] == "personal":
            recording_for(con, device, design["source_id"], own=True)
        elif not private.owns_design(con, device, design):
            raise not_found()
        if not con.execute("UPDATE card_designs SET status = 'designing' WHERE id = ? AND status != 'designing' AND remakes_left > 0",
                           (design_id,)).rowcount:
            raise HTTPException(409, "This card cannot get a new design right now.")
    jobs.add_task(cards.remake, design_id)
    return {"id": design_id}


# ---------- the comparison of a memory conversation ----------

@app.post("/api/conversations/{conversation_id}/compare")
def compare_now(conversation_id: str, jobs: BackgroundTasks, device: Device):
    """The host does not have to wait for someone who may never record."""
    with db.connect() as con:
        as_storyteller(con, device, conversation_id)
        as_host(con, device, conversation_id)
        if len(comparison.stories(con, conversation_id)) < 2:
            raise HTTPException(409, "A comparison needs at least two finished stories.")
        comparison.begin(con, conversation_id)
    jobs.add_task(comparison.run, conversation_id)
    return {"id": conversation_id}


@app.get("/api/conversations/{conversation_id}/shared")
def get_shared(conversation_id: str, device: Device):
    """One postcard with every moment of the conversation. All members can see it."""
    with db.connect() as con:
        as_storyteller(con, device, conversation_id)
        return shared.postcard(con, conversation_id)


@app.get("/api/conversations/{conversation_id}/missed/{member_id}")
def get_missed(conversation_id: str, member_id: str, device: Device):
    """What one person did not tell, and what others tell differently. Every member can see everyone's."""
    with db.connect() as con:
        as_storyteller(con, device, conversation_id)
        if not con.execute("SELECT 1 FROM members WHERE id = ? AND conversation_id = ?", (member_id, conversation_id)).fetchone():
            raise not_found()
        return comparison.missed(con, conversation_id, member_id)


@app.get("/api/conversations/{conversation_id}/board/{member_id}")
def get_board(conversation_id: str, member_id: str, device: Device):
    """The same as notes, with the proof of each one. Every member can see everyone's, without the marks its owner made."""
    with db.connect() as con:
        me = as_storyteller(con, device, conversation_id)["me"]
        if not con.execute("SELECT 1 FROM members WHERE id = ? AND conversation_id = ?", (member_id, conversation_id)).fetchone():
            raise not_found()
        return board.notes(con, conversation_id, member_id, me)


class NoteMark(BaseModel):
    key: Annotated[str, StringConstraints(max_length=40)]
    mark: Literal[board.MARKS] | None


@app.put("/api/conversations/{conversation_id}/board/marks")
def mark_note(conversation_id: str, body: NoteMark, device: Device):
    """Only on my own board."""
    with db.connect() as con:
        me = as_storyteller(con, device, conversation_id)["me"]
        if not board.mark(con, conversation_id, me, body.key, body.mark):
            raise not_found()
    return {"key": body.key, "mark": body.mark}


# ---------- photos of a memory conversation ----------

class PhotoChange(BaseModel):
    caption: Annotated[str, StringConstraints(strip_whitespace=True, max_length=120)]


def photo_for(con, device, photo_id, own, removed=False):
    """A photo this device may see, or, with own, one that its person added."""
    row = con.execute("SELECT * FROM photos WHERE id = ?", (photo_id,)).fetchone()
    if not row or (row["removed_at"] is not None) != removed:
        raise not_found()
    conversation = as_storyteller(con, device, row["conversation_id"])
    if own and conversation["me"] != row["added_by"]:
        raise not_found()
    return row


@app.post("/api/conversations/{conversation_id}/photos")
def add_photo(conversation_id: str, member_id: Annotated[str, Depends(storyteller)],
              photo: Annotated[UploadFile, File()], small: Annotated[UploadFile, File()]):
    """One photo per request, so that a bad one never stops the others."""
    large, little = photos.read(photo), photos.read(small)
    if not large or not little:
        raise HTTPException(422, "This photo could not be read, or it is too large.")
    with db.connect() as con:
        return {"id": photos.add(con, conversation_id, member_id, large, little)}


@app.get("/api/photos/{photo_id}/file")
def see_photo(photo_id: str, device: Device, small: bool = False):
    with db.connect() as con:
        row = photo_for(con, device, photo_id, own=False)
    return FileResponse(photos.path(row, small), media_type="image/jpeg", headers={"Cache-Control": "private, max-age=3600"})


@app.patch("/api/photos/{photo_id}")
def caption_photo(photo_id: str, body: PhotoChange, device: Device):
    with db.connect() as con:
        photo_for(con, device, photo_id, own=True)
        con.execute("UPDATE photos SET caption = ? WHERE id = ?", (body.caption, photo_id))
    return {"id": photo_id}


@app.delete("/api/photos/{photo_id}")
def remove_photo(photo_id: str, device: Device):
    """Gone for everyone at once. It can be put back for a minute, then its files are deleted."""
    with db.connect() as con:
        photo_for(con, device, photo_id, own=True)
        con.execute("UPDATE photos SET removed_at = ? WHERE id = ?", (time.time(), photo_id))
    photos.delete_later()
    return {"id": photo_id}


@app.post("/api/photos/{photo_id}/restore")
def restore_photo(photo_id: str, device: Device):
    with db.connect() as con:
        photo_for(con, device, photo_id, own=True, removed=True)
        con.execute("UPDATE photos SET removed_at = NULL WHERE id = ?", (photo_id,))
    return {"id": photo_id}


@app.api_route("/api/{rest:path}", methods=["GET", "POST", "PATCH", "DELETE"])
def unknown(rest: str):
    raise not_found()


# ---------- the pages ----------

class Pages(StaticFiles):
    """The built web app. Any other path is a screen of the app, so it gets index.html."""
    async def get_response(self, path, scope):
        try:
            return await super().get_response(path, scope)
        except StarletteHTTPException as error:
            if error.status_code != 404 or path.startswith("assets"):
                raise
            return await super().get_response("index.html", scope)


app.mount("/", Pages(directory=DIST, html=True, check_dir=False))
