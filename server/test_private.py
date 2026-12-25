"""python -m unittest server.test_private   (Sarvam is replaced by a stand-in; FFmpeg and Node must be installed)"""
import json
import unittest
from unittest.mock import patch

from server.test_app import host_with, join, phone  # first: it points the app at an empty folder
from server import test_sorting
from server.test_sorting import spoken

from server import cards, db, private, sorting, story

NOT_FOUND = (404, {"detail": "Not found"})
DESIGN = """root = Postcard("tall", "rainy-night", [scene, title, top])
scene = Scene("night", "railway", [])
title = CardTitle("Proud")
top = Highlight("p1", "quote")"""


class Private(unittest.TestCase):
    """Dadi speaks on a board with Aarav (the host), Priya, Arjun and Papa."""

    def setUp(self):
        self.designed = []

        def compose(content, check):
            self.designed.append(content["points"])
            self.assertEqual(content["photos"], {})
            return DESIGN, {"version": "1", "look": {"layout": "tall", "colours": "rainy-night"}}

        def sort(speaker, people, words):
            ref = {p["name"]: r for r, p in people.items()}
            who = [list(people), [ref["Priya"]], [ref["Priya"], ref["Arjun"]], []]
            return [{"from": n * 3, "to": n * 3 + 2, "people": w, "why": "" if w else "unclear", "named": ""} for n, w in enumerate(who)]
        words = spoken("I miss everyone.", "Priya, well done.", "Both, call me.", "He never listens.")
        for target, name, value in ((story, "transcriber", lambda *_: words), (story, "WAITS", (0, 0, 0)), (sorting, "sort", sort),
                                    (cards, "compose", compose), (cards, "_node", lambda *_: {"layouts": [], "colours": [], "stickers": []})):
            change = patch.object(target, name, value)
            change.start()
            self.addCleanup(change.stop)
        self.host, self.cid, self.links = host_with("Dadi", "Priya", "Arjun", "Papa", type="family")
        self.dadi, self.priya, self.arjun, self.papa = (join(self.links[n]) for n in ("Dadi", "Priya", "Arjun", "Papa"))
        self.ids = {m["person"]["name"]: m["person"]["id"] for m in self.host.get(f"/api/conversations/{self.cid}").json()["members"]}

    def record(self):
        saved = self.dadi.post(f"/api/boards/{self.cid}/notes?language=hi-IN", files={"file": ("x", test_sorting.tone())})
        saved.raise_for_status()
        return saved.json()["id"]

    def lines(self, note):
        return self.dadi.get(f"/api/notes/{note}/lines").json()

    def inbox(self, client):
        return client.get("/api/me/cards").json()

    def open(self, client):
        return client.get(f"/api/cards/{self.inbox(client)[0]['id']}").json()

    def texts(self, client):
        return [x["text"] for x in self.open(client)["lines"]]

    def give(self, line, *names):
        self.dadi.patch(f"/api/lines/{line['id']}", json={"people": [self.ids[n] for n in names]}).raise_for_status()

    def refused(self, client, method, path):
        answer = client.request(method, path)
        self.assertEqual((answer.status_code, answer.json()), NOT_FOUND, f"{method} {path}")

    def everything_seen_by(self, client):
        """Every reply this person can get without knowing a secret id."""
        paths = [f"/api/conversations/{self.cid}", "/api/conversations", f"/api/boards/{self.cid}/notes", "/api/me/cards", "/api/me"]
        paths += [f"/api/cards/{c['id']}" for c in self.inbox(client)]
        return json.dumps([client.get(p).json() for p in paths])

    # ---------- the "Done when" check of step 9 ----------

    def test_the_privacy_test(self):
        note = self.record()
        priyas = self.inbox(self.priya)[0]
        lines = self.lines(note)
        with db.connect() as con:
            design = con.execute("SELECT id FROM card_designs WHERE source_id = ? AND person_id = ?", (note, self.ids["Priya"])).fetchone()["id"]
        # Signed in as Papa: Priya's card, lines, clips and the full recording. The same for the host and for strangers.
        for client in (self.papa, self.host, join(host_with("Stranger")[2]["Stranger"]), phone()):
            for method, path in (("GET", f"/api/cards/{priyas['id']}"), ("POST", f"/api/cards/{priyas['id']}/share"), ("DELETE", f"/api/cards/{priyas['id']}/share"),
                                 ("POST", f"/api/designs/{design}/remake"), ("GET", f"/api/notes/{note}/lines"), ("GET", f"/api/notes/{note}/audio"),
                                 ("POST", f"/api/notes/{note}/send"), ("GET", f"/api/recordings/{note}/audio"), ("GET", f"/api/recordings/{note}/points"),
                                 *(("GET", f"/api/lines/{x['id']}/clip") for x in lines[1:])):
                self.refused(client, method, path)
        # Nothing in Papa's own replies mentions that Priya has a card.
        seen = self.everything_seen_by(self.papa)
        for secret in (priyas["id"], design, "well done", "call me", "never listens", *(x["id"] for x in lines[1:])):
            self.assertNotIn(secret, seen)
        self.assertEqual(self.texts(self.papa), ["I miss everyone."])
        self.assertEqual(self.papa.get(f"/api/lines/{lines[0]['id']}/clip").status_code, 200)
        # Priya shares her card. Papa can open that card and its clips, and nothing else.
        self.priya.post(f"/api/cards/{priyas['id']}/share").raise_for_status()
        shared = self.papa.get(f"/api/cards/{priyas['id']}").json()
        self.assertEqual([x["text"] for x in shared["lines"]], ["Priya, well done.", "Both, call me.", "I miss everyone."])
        for line in shared["lines"]:
            self.assertEqual(self.papa.get(line["clip_url"]).headers["content-type"], "audio/mpeg")
        arjuns = next(c["id"] for c in self.inbox(self.arjun) if c["mine"])
        for method, path in (("GET", f"/api/cards/{arjuns}"), ("GET", f"/api/lines/{lines[3]['id']}/clip"), ("GET", f"/api/notes/{note}/audio"),
                             ("GET", f"/api/notes/{note}/lines"), ("POST", f"/api/cards/{priyas['id']}/share"), ("DELETE", f"/api/cards/{priyas['id']}/share"),
                             ("POST", f"/api/designs/{design}/remake")):
            self.refused(self.papa, method, path)
        self.refused(phone(), "GET", f"/api/cards/{priyas['id']}")
        self.refused(join(host_with("Stranger")[2]["Stranger"]), "GET", f"/api/cards/{priyas['id']}")
        # She can stop sharing.
        self.priya.delete(f"/api/cards/{priyas['id']}/share").raise_for_status()
        self.refused(self.papa, "GET", f"/api/cards/{priyas['id']}")
        self.refused(self.papa, "GET", f"/api/lines/{lines[1]['id']}/clip")

    def test_someone_the_note_says_nothing_about_learns_nothing(self):
        before = self.everything_seen_by(self.papa)
        with patch.object(sorting, "sort", lambda speaker, people, words: [
                {"from": 0, "to": 11, "people": [next(r for r, p in people.items() if p["name"] == "Priya")], "why": "", "named": ""}]):
            self.record()
        self.assertEqual(self.everything_seen_by(self.papa), before)
        self.assertEqual(self.inbox(self.papa), [])
        self.assertEqual(len(self.inbox(self.priya)), 1)

    # ---------- the card ----------

    def test_a_card_has_only_my_lines_with_everyones_last(self):
        self.record()
        first = self.inbox(self.priya)[0]
        self.assertEqual((first["sender"]["name"], first["mine"], first["new"], first["title"]), ("Dadi", True, True, "Our Shimla trip"))
        card = self.open(self.priya)
        self.assertEqual([(x["text"], x["to_everyone"]) for x in card["lines"]],
                         [("Priya, well done.", False), ("Both, call me.", False), ("I miss everyone.", True)])
        self.assertEqual((card["design"]["openui"], card["design"]["status"], card["shared"]), (DESIGN, "ready", False))
        self.assertFalse(self.inbox(self.priya)[0]["new"])
        self.assertEqual(self.inbox(self.dadi), [])
        # The designer reads one person's lines at a time.
        self.assertIn({"p1": "Priya, well done.", "p2": "Both, call me."}, self.designed)
        self.assertIn({"p1": "Both, call me."}, self.designed)
        self.assertNotIn("never", json.dumps(self.designed))

    def test_the_owner_can_ask_for_a_new_design(self):
        self.record()
        design = self.open(self.priya)["design"]
        self.refused(self.arjun, "POST", f"/api/designs/{design['id']}/remake")
        self.priya.post(f"/api/designs/{design['id']}/remake").raise_for_status()
        self.assertEqual(self.open(self.priya)["design"]["remakes_left"], design["remakes_left"] - 1)

    def test_every_note_makes_its_own_card_and_old_ones_stay(self):
        first, second = self.record(), self.record()
        self.assertEqual(len(self.inbox(self.priya)), 2)
        self.dadi.delete(f"/api/notes/{first}").raise_for_status()
        self.assertEqual(len(self.inbox(self.priya)), 1)
        with db.connect() as con:
            self.assertEqual(con.execute("SELECT count(*) FROM private_cards WHERE recording_id = ?", (first,)).fetchone()[0], 0)
            self.assertEqual(con.execute("SELECT count(*) FROM card_designs WHERE source_id = ?", (first,)).fetchone()[0], 0)
        self.assertEqual(len(self.lines(second)), 4)

    # ---------- take back, and choosing later ----------

    def test_a_held_line_arrives_when_the_speaker_chooses(self):
        note = self.record()
        self.open(self.papa)
        self.give(self.lines(note)[3], "Papa")
        self.assertTrue(self.inbox(self.papa)[0]["new"])
        self.assertEqual(self.texts(self.papa), ["He never listens.", "I miss everyone."])
        self.assertNotIn("He never listens.", self.texts(self.priya))

    def test_taking_a_line_back(self):
        note = self.record()
        line, clip = self.lines(note)[1], f"/api/lines/{self.lines(note)[1]['id']}/clip"
        self.assertEqual(self.priya.get(clip).status_code, 200)
        old = self.open(self.priya)["design"]["id"]
        self.designed.clear()
        self.give(line)
        self.assertEqual(self.lines(note)[1]["status"], "taken_back")
        self.assertEqual(self.texts(self.priya), ["Both, call me.", "I miss everyone."])
        self.refused(self.priya, "GET", clip)
        self.assertEqual(self.designed, [{"p1": "Both, call me."}])  # the old picture could still tell of that line
        self.assertNotEqual(self.open(self.priya)["design"]["id"], old)
        self.assertFalse(self.inbox(self.priya)[0]["new"])  # nothing tells her that something is gone
        self.give(line, "Priya")
        self.assertEqual(self.priya.get(clip).status_code, 200)

    def test_a_card_without_lines_is_gone(self):
        note = self.record()
        card, share = self.inbox(self.arjun)[0]["id"], self.lines(note)
        self.arjun.post(f"/api/cards/{card}/share").raise_for_status()
        self.give(share[0], "Priya")
        self.give(share[2], "Priya")
        self.assertEqual(self.inbox(self.arjun), [])
        self.refused(self.arjun, "GET", f"/api/cards/{card}")
        self.refused(self.papa, "GET", f"/api/cards/{card}")
        self.give(share[2], "Priya", "Arjun")  # a new card is not shared, although the old one was
        self.assertEqual([c for c in self.inbox(self.papa) if c["receiver"]["name"] == "Arjun"], [])

    def test_the_others_never_notice_that_one_person_lost_a_line(self):
        note = self.record()
        self.open(self.papa)
        before = self.open(self.papa)
        self.give(self.lines(note)[0], "Papa", "Priya", "Aarav")
        self.assertEqual(self.open(self.papa), before)

    # ---------- share ----------

    def test_a_line_that_comes_after_sharing_is_not_shared(self):
        note = self.record()
        card = self.inbox(self.priya)[0]["id"]
        self.priya.post(f"/api/cards/{card}/share").raise_for_status()
        held = self.lines(note)[3]
        self.give(held, "Priya")
        for client in (self.papa, self.host, self.dadi):
            seen = client.get(f"/api/cards/{card}").json()
            self.assertNotIn("never", json.dumps(seen))
            self.assertEqual((seen["not_shared"], seen["design"]), (0, None))
        self.refused(self.papa, "GET", f"/api/lines/{held['id']}/clip")
        self.assertEqual(self.priya.get(f"/api/cards/{card}").json()["not_shared"], 1)
        self.priya.post(f"/api/cards/{card}/share").raise_for_status()
        self.assertIn("never", json.dumps(self.papa.get(f"/api/cards/{card}").json()))

    def test_the_speaker_cannot_share_someones_card(self):
        self.record()
        self.refused(self.dadi, "POST", f"/api/cards/{self.inbox(self.priya)[0]['id']}/share")

    # ---------- one phone for two people, older notes and work boards ----------

    def test_a_shared_phone_shows_only_the_person_it_was_last_opened_as(self):
        self.record()
        card = self.inbox(self.priya)[0]["id"]
        self.papa.post(f"/api/join/{self.links['Priya']['url'].rsplit('/', 1)[1]}").raise_for_status()
        self.assertEqual(self.papa.get(f"/api/cards/{card}").status_code, 200)
        self.papa.post(f"/api/join/{self.links['Papa']['url'].rsplit('/', 1)[1]}").raise_for_status()
        self.refused(self.papa, "GET", f"/api/cards/{card}")

    def test_notes_from_before_there_were_cards_wait_for_their_speaker(self):
        with patch.object(private, "send"):
            note = self.record()
        self.assertEqual([x["status"] for x in self.lines(note)], ["ready", "ready", "ready", "held"])
        self.assertEqual(self.inbox(self.priya), [])
        self.refused(self.priya, "GET", f"/api/lines/{self.lines(note)[1]['id']}/clip")
        self.dadi.post(f"/api/notes/{note}/send").raise_for_status()
        self.assertEqual([x["status"] for x in self.lines(note)], ["delivered", "delivered", "delivered", "held"])
        self.assertEqual(len(self.texts(self.priya)), 3)

    def test_nothing_leaves_a_work_board(self):
        """Two locks: nothing is sent by itself, and no card opens."""
        with patch.object(sorting, "process"):
            note = self.record()
        with db.connect() as con:
            con.execute("UPDATE conversations SET type = 'work' WHERE id = ?", (self.cid,))
        sorting.process(note)
        with db.connect() as con:
            self.assertEqual({r["status"] for r in con.execute("SELECT status FROM board_lines WHERE recording_id = ?", (note,))}, {"ready", "held"})
            self.assertEqual(con.execute("SELECT count(*) FROM private_cards WHERE recording_id = ?", (note,)).fetchone()[0], 0)
            private.send(con, note, list(self.ids.values()))
        self.assertEqual(self.inbox(self.priya), [])


if __name__ == "__main__":
    unittest.main()
