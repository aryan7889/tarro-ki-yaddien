"""python -m unittest server.test_work   (Sarvam is replaced by a stand-in; FFmpeg and Node must be installed)"""
import json
import unittest
from unittest.mock import patch

from server.test_app import phone, token  # first: it points the app at an empty folder
from server import test_sorting
from server.test_sorting import spoken

from server import cards, db, login, sorting, story

SECRET = "correct horse"


def enter(link, password, client=None):
    client = client or phone()
    return client, client.post(f"/api/join/{token(link)}/login", json={"password": password})


class Work(unittest.TestCase):
    """Meera is the manager. She speaks about Priya, Arjun and Papa."""

    def setUp(self):
        self.designed = []

        def sort(speaker, people, words):
            ref = {p["name"]: r for r, p in people.items()}
            who = [list(people), [ref["Priya"]], [ref["Priya"], ref["Arjun"]], []]
            return [{"from": n * 3, "to": n * 3 + 2, "people": w, "why": "" if w else "unclear", "named": ""} for n, w in enumerate(who)]
        words = spoken("Thank you everyone.", "Priya, well done.", "Both, call me.", "He is late.")
        for target, name, value in ((story, "transcriber", lambda *_: words), (story, "WAITS", (0, 0, 0)), (sorting, "sort", sort),
                                    (cards, "compose", lambda *a: self.designed.append(a))):
            change = patch.object(target, name, value)
            change.start()
            self.addCleanup(change.stop)
        self.meera = phone()
        self.meera.post("/api/me", data={"name": "Meera"}).raise_for_status()
        self.ids = {n: self.meera.post("/api/people", data={"name": n}).json()["id"] for n in ("Priya", "Arjun", "Papa")}
        self.cid, self.links = self.create(SECRET)
        self.priya, self.arjun, self.papa = (self.first(n) for n in ("Priya", "Arjun", "Papa"))

    def create(self, password=None, client=None):
        body = {"type": "work", "title": "June feedback", "people": [{"id": i} for i in self.ids.values()]}
        made = (client or self.meera).post("/api/conversations", json=body | ({"password": password} if password else {}))
        made.raise_for_status()
        return made.json()["id"], {x["name"]: x for x in made.json()["links"]}

    def first(self, name):
        client, answer = enter(self.links[name], f"password of {name}")
        answer.raise_for_status()
        return client

    def record(self):
        saved = self.meera.post(f"/api/boards/{self.cid}/notes?language=en-IN", files={"file": ("x", test_sorting.tone())})
        saved.raise_for_status()
        return saved.json()["id"]

    def lines(self, note):
        return self.meera.get(f"/api/notes/{note}/lines").json()

    def shown(self, note):
        """What the manager's screen shows for checking: for each person the lines they do not have yet."""
        cards = {}
        for line in self.lines(note):
            for person in set(line["people"]) - set(line["has"]):
                cards.setdefault(person, []).append(line["id"])
        return cards

    def send(self, note, shown=None):
        return self.meera.post(f"/api/notes/{note}/send", json={"cards": self.shown(note) if shown is None else shown})

    def give(self, line, *names):
        self.meera.patch(f"/api/lines/{line['id']}", json={"people": [self.ids[n] for n in names]}).raise_for_status()

    def texts(self, client):
        return [[x["text"] for x in client.get(f"/api/cards/{c['id']}").json()["lines"]] for c in client.get("/api/me/cards").json()]

    # ---------- the "Done when" check of step 10 ----------

    def test_nothing_is_delivered_before_the_manager_sends_it(self):
        everyone = (self.priya, self.arjun, self.papa)
        paths = (f"/api/conversations/{self.cid}", "/api/conversations", "/api/me/cards")
        before = [[c.get(p).json() for p in paths] for c in everyone]
        note = self.record()
        lines = self.lines(note)
        self.assertEqual([(x["status"], x["has"]) for x in lines], [("ready", []), ("ready", []), ("ready", []), ("held", [])])

        def nobody_has_anything():
            self.assertEqual([[c.get(p).json() for p in paths] for c in everyone], before)
            for client in everyone:
                for path in (f"/api/notes/{note}/lines", f"/api/notes/{note}/audio", f"/api/boards/{self.cid}/notes", *(x["clip_url"] for x in lines)):
                    self.assertEqual(client.get(path).status_code, 404)
                self.assertEqual(client.post(f"/api/notes/{note}/send", json={"cards": self.shown(note)}).status_code, 404)
            with db.connect() as con:
                self.assertEqual(con.execute("SELECT count(*) FROM private_cards WHERE recording_id = ?", (note,)).fetchone()[0], 0)
        nobody_has_anything()
        # Choosing is not sending, and neither is a server that starts again.
        self.give(lines[3], "Papa")
        self.give(lines[2], "Arjun")
        sorting.resume_unfinished()
        nobody_has_anything()
        # Only what the manager was shown can be sent.
        whole = self.shown(note)
        for wrong in ({}, {self.ids["Priya"]: whole[self.ids["Priya"]]}, {**whole, self.ids["Papa"]: [lines[0]["id"]]}):
            self.assertEqual(self.send(note, wrong).status_code, 409)
        self.assertEqual(self.meera.post(f"/api/notes/{note}/send").status_code, 409)
        nobody_has_anything()
        # Send all.
        self.send(note, whole).raise_for_status()
        self.assertEqual([self.texts(c) for c in everyone], [[["Priya, well done.", "Thank you everyone."]], [["Both, call me.", "Thank you everyone."]],
                                                            [["He is late.", "Thank you everyone."]]])
        self.assertEqual(self.priya.get(lines[1]["clip_url"]).status_code, 200)
        for line in lines[2:]:
            self.assertEqual(self.priya.get(line["clip_url"]).status_code, 404)
        self.assertEqual(self.priya.get(f"/api/notes/{note}/audio").status_code, 404)

    def test_changes_after_sending_wait_too_but_taking_back_does_not(self):
        note = self.record()
        self.send(note).raise_for_status()
        line = self.lines(note)[1]
        self.give(line, "Arjun")  # it was Priya's
        self.assertEqual(self.texts(self.priya), [["Both, call me.", "Thank you everyone."]])
        self.assertEqual(self.priya.get(line["clip_url"]).status_code, 404)
        self.assertEqual(self.texts(self.arjun), [["Both, call me.", "Thank you everyone."]])
        self.assertEqual(self.arjun.get(line["clip_url"]).status_code, 404)
        self.assertEqual(self.shown(note), {self.ids["Arjun"]: [line["id"]]})
        self.send(note).raise_for_status()
        self.assertEqual(self.texts(self.arjun), [["Priya, well done.", "Both, call me.", "Thank you everyone."]])
        self.assertEqual(self.send(note).status_code, 409)  # nothing is left to send
        self.give(line)
        self.assertEqual((self.lines(note)[1]["status"], self.lines(note)[1]["people"]), ("taken_back", []))
        self.give(line, "Priya", "Arjun")
        self.give(line, "Arjun")
        self.send(note).raise_for_status()
        self.assertNotIn("Priya, well done.", self.texts(self.priya)[0])

    def test_a_held_line_stays_when_the_rest_is_sent(self):
        note = self.record()
        self.send(note).raise_for_status()
        self.assertEqual(self.lines(note)[3]["status"], "held")
        self.assertEqual([n["held"] for n in self.meera.get(f"/api/boards/{self.cid}/notes").json()], [1])

    def test_only_the_manager_records(self):
        for client in (self.priya, self.papa):
            self.assertEqual(client.post(f"/api/boards/{self.cid}/notes?language=en-IN", files={"file": ("x", test_sorting.tone())}).status_code, 404)
            self.assertEqual(client.post(f"/api/boards/{self.cid}/live?language=en-IN").status_code, 404)

    def test_a_work_card_is_plain_and_cannot_be_shared(self):
        self.send(self.record()).raise_for_status()
        card = self.priya.get("/api/me/cards").json()[0]
        self.assertEqual((card["type"], card["sender"]["name"], card["new"]), ("work", "Meera", True))
        self.assertIsNone(self.priya.get(f"/api/cards/{card['id']}").json()["design"])
        self.assertEqual(self.designed, [])
        self.assertEqual(self.priya.post(f"/api/cards/{card['id']}/share").status_code, 404)
        for client in (self.papa, self.meera):
            self.assertEqual(client.get(f"/api/cards/{card['id']}").status_code, 404)

    # ---------- the login ----------

    def test_a_forwarded_link_opens_nothing(self):
        self.send(self.record()).raise_for_status()
        thief = phone()
        opened = thief.post(f"/api/join/{token(self.links['Priya'])}").json()
        self.assertEqual(opened, {"conversation_id": None, "login": {"name": "Priya", "title": "June feedback", "new": False}})
        _, answer = enter(self.links["Priya"], "a wrong guess", thief)
        self.assertEqual(answer.status_code, 422)
        self.assertEqual((thief.get(f"/api/conversations/{self.cid}").status_code, thief.get("/api/me/cards").json(), thief.get("/api/conversations").json()),
                         (404, [], []))
        # Priya's own second phone.
        second, answer = enter(self.links["Priya"], "password of Priya")
        self.assertEqual(answer.json()["conversation_id"], self.cid)
        self.assertEqual(len(self.texts(second)[0]), 3)

    def test_after_logging_out_the_device_knows_only_the_title(self):
        self.send(self.record()).raise_for_status()
        card, clip = self.priya.get("/api/me/cards").json()[0]["id"], None
        clip = self.priya.get(f"/api/cards/{card}").json()["lines"][0]["clip_url"]
        self.priya.post("/api/logout").raise_for_status()
        self.assertEqual(self.priya.get("/api/me/cards").json(), [])
        self.assertEqual([self.priya.get(p).status_code for p in (f"/api/conversations/{self.cid}", f"/api/cards/{card}", clip)], [401, 404, 401])
        listed = self.priya.get("/api/conversations").json()[0]
        self.assertEqual((listed["title"], listed["locked"], [m["person"]["name"] for m in listed["members"]]), ("June feedback", True, ["Priya"]))
        self.assertEqual(self.priya.post(f"/api/conversations/{self.cid}/login", json={"password": "nonsense"}).status_code, 422)
        self.priya.post(f"/api/conversations/{self.cid}/login", json={"password": "password of Priya"}).raise_for_status()
        self.assertEqual(self.priya.get(f"/api/cards/{card}").status_code, 200)

    def test_a_login_ends_by_itself(self):
        with db.connect() as con:
            con.execute("UPDATE logins_open SET ends_at = unixepoch() + 5 WHERE person_id = ?", (self.ids["Priya"],))
        self.assertEqual(self.priya.get(f"/api/conversations/{self.cid}").status_code, 200)  # using it keeps it open
        with db.connect() as con:
            self.assertGreater(con.execute("SELECT ends_at - unixepoch() FROM logins_open WHERE person_id = ?", (self.ids["Priya"],)).fetchone()[0], 3600)
            con.execute("UPDATE logins_open SET ends_at = unixepoch() - 1 WHERE person_id = ?", (self.ids["Priya"],))
        self.assertEqual(self.priya.get(f"/api/conversations/{self.cid}").status_code, 401)

    def test_guessing_is_stopped(self):
        client = phone()
        for _ in range(login.TRIES):
            self.assertEqual(enter(self.links["Priya"], "guess guess", client)[1].status_code, 422)
        self.assertIn("Too many", enter(self.links["Priya"], "password of Priya", client)[1].json()["detail"])
        with db.connect() as con:
            con.execute("UPDATE logins SET wait_until = 0")
        enter(self.links["Priya"], "password of Priya", client)[1].raise_for_status()

    def test_a_short_password_is_refused_and_none_is_saved_as_text(self):
        cid, links = self.create()  # Meera is logged in, so she is not asked again
        with db.connect() as con:
            con.execute("DELETE FROM logins WHERE person_id = ?", (self.ids["Papa"],))
        self.assertEqual(enter(links["Papa"], "short")[1].status_code, 422)
        with db.connect() as con:
            self.assertNotIn(SECRET.encode(), b"".join(bytes(r["salt"]) + bytes(r["hash"]) for r in con.execute("SELECT * FROM logins")))

    def test_two_people_on_one_computer(self):
        self.send(self.record()).raise_for_status()
        enter(self.links["Arjun"], "password of Arjun", self.meera)[1].raise_for_status()
        seen = self.meera.get(f"/api/conversations/{self.cid}").json()
        self.assertFalse(seen["is_host"])
        self.assertEqual(self.meera.get(f"/api/boards/{self.cid}/notes").status_code, 404)
        self.assertEqual(self.meera.post(f"/api/members/{seen['me']}/link").status_code, 404)
        self.assertEqual(len(self.texts(self.meera)), 1)  # Arjun's card
        with db.connect() as con:  # and Meera is logged out there
            self.assertIsNone(con.execute("SELECT 1 FROM logins_open o JOIN people p ON p.id = o.person_id WHERE p.name = 'Meera' AND o.device_id IN "
                                          "(SELECT device_id FROM logins_open WHERE person_id = ?)", (self.ids["Arjun"],)).fetchone())

    def test_a_new_link_keeps_the_password_and_a_reset_does_not(self):
        member = next(m["id"] for m in self.meera.get(f"/api/conversations/{self.cid}").json()["members"] if m["person"]["name"] == "Priya")
        other = self.create()[1]["Priya"]
        link = self.meera.post(f"/api/members/{member}/link").json()
        self.assertFalse(phone().post(f"/api/join/{token(link)}").json()["login"]["new"])
        self.assertEqual(self.priya.get(f"/api/conversations/{self.cid}").status_code, 200)
        self.assertEqual(self.priya.post(f"/api/members/{member}/link?forget=true").status_code, 404)
        reset = self.meera.post(f"/api/members/{member}/link?forget=true").json()
        self.assertEqual(self.priya.get(f"/api/conversations/{self.cid}").status_code, 401)
        # Nobody may choose the new password with an old link or an old device.
        self.assertEqual([phone().post(f"/api/join/{token(x)}").status_code for x in (link, other)], [404, 404])
        self.assertEqual(self.priya.post(f"/api/conversations/{self.cid}/login", json={"password": "something new"}).status_code, 404)
        enter(reset, "something new", self.priya)[1].raise_for_status()
        self.assertEqual(self.priya.get(f"/api/conversations/{self.cid}").status_code, 200)
        me = self.meera.get(f"/api/conversations/{self.cid}").json()["me"]
        self.assertEqual(self.meera.post(f"/api/members/{me}/link?forget=true").status_code, 404)

    def test_creating_needs_my_password(self):
        self.assertEqual(self.meera.get("/api/me").json()["work"], "open")
        self.meera.post("/api/logout")
        self.assertEqual(self.meera.get("/api/me").json()["work"], "password")
        body = {"type": "work", "title": "T", "people": [{"id": self.ids["Priya"]}]}
        for extra in ({}, {"password": "not the one"}):
            self.assertEqual(self.meera.post("/api/conversations", json=body | extra).status_code, 422)
        self.create(SECRET)

    def test_memory_conversations_and_family_boards_have_no_login(self):
        made = self.meera.post("/api/conversations", json={"type": "family", "title": "T", "people": [{"id": self.ids["Priya"]}]}).json()
        link = made["links"][0]
        self.assertEqual(enter(link, "password of Priya")[1].status_code, 404)
        self.assertEqual(phone().post(f"/api/join/{token(link)}").json(), {"conversation_id": made["id"], "login": None})
        self.assertNotIn("password", json.dumps(self.meera.get(f"/api/conversations/{made['id']}").json()))


if __name__ == "__main__":
    unittest.main()
