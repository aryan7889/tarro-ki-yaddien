"""python -m unittest server.test_cards   (Sarvam is replaced by a stand-in; FFmpeg and Node must be installed)"""
import unittest
from unittest.mock import patch

from server.test_app import join, phone  # first: it points the app at an empty folder
from server.test_recordings import member, save
from server import test_story
from server.test_story import answers, point

import cards as designer
import llm
from server import cards, db

LOOKS = [("tall", "rainy-night"), ("wide", "lamp-gold"), ("poster", "river-blue"), ("letter", "snow-day"), ("split", "clay-earth")]


def program(layout, colours, points='["p2"]'):
    return f"""root = Postcard("{layout}", "{colours}", [scene, title, top, rest])
scene = Scene("night", "railway", [a, b])
a = Sticker("train", "left", "large")
b = Sticker("tea glass", "right", "small")
title = CardTitle("Train की रात")
top = Highlight("p1", "quote")
rest = VoicePoints({points}, "lines")"""


class Cards(test_story.Story):
    """Uses the stand-ins of the story tests, with a designer that gives these programs one after another."""
    def setUp(self):
        super().setUp()
        self.programs, self.asked = [program(*look) for look in LOOKS], []

        def write(_, messages):
            self.asked.append(messages)
            reply = self.programs.pop(0)
            if isinstance(reply, Exception):
                raise reply
            return reply
        real = lambda content, check: designer.compose(None, "PARTS", content, check)
        for target, name, value in ((llm, "write", write), (designer, "things", lambda *_: {"train": "Train", "tea glass": "चाय"}), (cards, "compose", real)):
            change = patch.object(target, name, value)
            change.start()
            self.addCleanup(change.stop)

    def tell(self, client=None):
        with answers([point("Train रुकी", "s1"), point("Papa ने चाय पिलाई", "s2")]):
            save(client or self.host, self.cid, self.tone).raise_for_status()

    def cards(self, client=None):
        return (client or self.host).get(f"/api/conversations/{self.cid}/postcards").json()

    def test_any_member_opens_anyones_card_and_hears_every_point(self):
        dadi = join(self.links["Dadi"])
        self.tell()
        self.tell(dadi)
        for client in (self.host, dadi):
            both = self.cards(client)
            self.assertEqual([c["member_id"] for c in both], [member(self.host, self.cid, n)["id"] for n in ("Aarav", "Dadi")])
            for card in both:
                self.assertEqual((card["design"]["status"], len(card["levels"]), max(card["levels"])), ("ready", 48, 1))
                self.assertEqual([p["ref"] for p in card["points"]], ["p1", "p2"])
                for url in [card["full_url"], *(p["clip_url"] for p in card["points"])]:
                    self.assertEqual(client.get(url).headers["content-type"], "audio/mpeg")
        self.assertNotEqual(both[0]["design"]["openui"], both[1]["design"]["openui"])
        self.assertNotIn("rainy-night", self.asked[1][1]["content"])  # the second card may not look like the first
        self.assertEqual(phone().get(f"/api/conversations/{self.cid}/postcards").status_code, 404)

    def test_a_bad_design_is_corrected_once_then_the_card_is_simple(self):
        self.programs = [program("tall", "rainy-night", '["p9"]'), "```\n" + program("tall", "rainy-night") + "\n```"]
        self.tell()
        self.assertEqual(self.cards()[0]["design"]["status"], "ready")
        self.assertIn("no point p9", self.asked[1][-1]["content"])
        for broken in ([program("tall", "rainy-night").replace("train", "moon")] * 2, [llm.NoAnswer("busy")]):
            self.programs = list(broken)
            self.tell()
            card = self.cards()[0]
            self.assertEqual((card["design"]["status"], card["design"]["openui"], len(card["points"])), ("simple", None, 2))
            self.assertEqual(member(self.host, self.cid, "Aarav")["status"], "ready")

    def test_only_the_owner_makes_a_new_design_three_times(self):
        dadi = join(self.links["Dadi"])
        self.tell()
        first = self.cards()[0]
        url = f"/api/designs/{first['design']['id']}/remake"
        self.assertEqual([dadi.post(url).status_code, phone().post(url).status_code], [404, 404])
        self.programs.insert(0, llm.NoAnswer("busy"))
        self.host.post(url).raise_for_status()
        self.assertEqual(self.cards()[0], first)  # a failed try costs nothing and keeps the look
        for left in (2, 1, 0):
            self.host.post(url).raise_for_status()
            card = self.cards()[0]
            self.assertEqual(card["design"]["remakes_left"], left)
            self.assertEqual(card["points"], first["points"])
        self.assertEqual(self.host.post(url).status_code, 409)

    def test_a_correction_changes_words_but_never_the_voice(self):
        dadi = join(self.links["Dadi"])
        self.tell()
        recording = member(self.host, self.cid, "Aarav")["recording"]
        url = f"/api/recordings/{recording['id']}"
        before = self.host.get(f"{url}/points").json()
        sentence = before["sentences"][0]
        change = {"json": {"text": "Train रुक गई।"}}
        self.assertEqual(dadi.patch(f"/api/sentences/{sentence['id']}", **change).status_code, 404)
        self.host.post(f"{url}/retry")  # nothing was corrected, so this does nothing
        self.assertEqual(self.host.get(f"{url}/points").json(), before)
        self.host.patch(f"/api/sentences/{sentence['id']}", **change).raise_for_status()
        with answers([point("Train रुक गई", "s1"), point("Papa ने चाय पिलाई", "s2")]):
            self.host.post(f"{url}/retry").raise_for_status()
        after = self.host.get(f"{url}/points").json()
        self.assertEqual((after["sentences"][0]["text"], after["points"][0]["text"], after["edited"]), ("Train रुक गई।", "Train रुक गई", False))
        self.assertEqual([p["start_sec"] for p in after["points"]], [p["start_sec"] for p in before["points"]])
        self.assertEqual(len(self.heard), 1)

    def test_a_deleted_story_takes_its_card_along_and_an_older_story_gets_one(self):
        self.tell()
        with db.connect() as con:
            con.execute("DELETE FROM card_designs WHERE conversation_id = ?", (self.cid,))
        self.assertIsNone(self.cards()[0]["design"])
        cards.resume_unfinished()
        self.assertEqual(self.cards()[0]["design"]["status"], "ready")
        self.host.delete(f"/api/recordings/{self.cards()[0]['recording_id']}").raise_for_status()
        self.assertEqual(self.cards(), [])
        with db.connect() as con:
            self.assertEqual(con.execute("SELECT count(*) FROM card_designs WHERE conversation_id = ?", (self.cid,)).fetchone()[0], 0)


# The story tests themselves run in test_story, not a second time here.
for name in [n for n in dir(test_story.Story) if n.startswith("test_")]:
    setattr(Cards, name, None)
del test_story

if __name__ == "__main__":
    unittest.main()
