"""python -m unittest server.test_shared   (Sarvam is replaced by a stand-in; FFmpeg must be installed)"""
import unittest
from unittest.mock import patch

from server.test_app import phone  # first: it points the app at an empty folder
from server.test_recordings import member

from server import cards, db, shared, test_comparison  # as a module, so that its own tests are not run twice


class Shared(unittest.TestCase):
    """The same four people and stand-ins as in test_comparison."""
    tell, setUp = test_comparison.Comparison.tell, test_comparison.Comparison.setUp

    def card(self, client=None):
        return (client or self.host).get(f"/api/conversations/{self.cid}/shared").json()

    def names(self):
        return {member(self.host, self.cid, n)["id"]: n for n in self.told}

    def test_every_moment_is_there_once_with_everyone_who_told_it(self):
        self.assertEqual(self.card()["moments"], [])
        self.tell(*self.told)
        names = self.names()
        for client in self.clients.values():
            card = self.card(client)
            self.assertEqual([(m["points"][0]["text"], sorted(names[p["member_id"]] for p in m["points"]), sorted(names[i] for i in m["not_told"])) for m in card["moments"]], [
                ("The train stopped at night", ["Aarav", "Dadi", "Papa", "Priya"], []),
                ("Papa bought tea for everyone", ["Aarav", "Dadi"], ["Papa", "Priya"]),
                ("Priya lost her red shoe", ["Aarav", "Papa"], ["Dadi", "Priya"])])
            for p in (p for m in card["moments"] for p in m["points"]):
                self.assertIn(p["text"], self.told[names[p["member_id"]]])
                self.assertEqual(client.get(p["clip_url"]).headers["content-type"], "audio/mpeg")
        self.assertEqual(phone().get(f"/api/conversations/{self.cid}/shared").status_code, 404)

    def test_differences_show_and_a_passing_mention_is_not_missing(self):
        def compare(points):
            found = test_comparison.by_text(points)
            dadi, papa = (next(p for p in points if p["name"] == n and "train" not in p["text"]) for n in ("Dadi", "Papa"))
            found[1] |= {"mentioned": [papa["person"]], "summary": "Priya drank it all", "differences": [{"points": found[1]["points"], "note": "Dadi is right"}]}
            return found
        self.compare = compare
        self.tell(*self.told)
        card, names = self.card(), self.names()
        self.assertEqual([m["different"] for m in card["moments"]], [False, True, False])
        self.assertEqual([names[i] for i in card["moments"][1]["not_told"]], ["Priya"])
        self.assertNotIn("is right", str(card))
        self.assertNotIn("drank", str(card))
        with db.connect() as con:  # a picture of the tea would take a side
            self.assertEqual(shared.content(con, {"conversation_id": self.cid})[1], {"p1": "The train stopped at night", "p2": "Priya lost her red shoe"})

    def test_the_order_follows_everyones_telling(self):
        self.assertEqual(shared.in_order([["a", "c"], ["a", "b", "c", "d"], ["x", "c", "y"]]), ["x", "a", "b", "c", "y", "d"])
        self.assertEqual(shared.in_order([["a", "b"], ["b", "z", "a"]]), ["b", "z", "a"])

    def test_the_picture_is_made_once_and_goes_with_any_story(self):
        looks = [{"look": {"layout": "tall", "colours": "rainy-night"}, "version": "1"}]
        with patch.object(cards, "compose", lambda content, _: (f"root = {len(content['points'])}", looks[0])):
            self.tell(*self.told)
            self.assertEqual(self.card()["design"], {"openui": "root = 3", "status": "ready"})
            shared.resume_unfinished()
            with db.connect() as con:
                self.assertEqual(con.execute("SELECT count(*) FROM card_designs WHERE conversation_id = ? AND card_type = 'shared'", (self.cid,)).fetchone()[0], 1)
        self.compare = lambda _: 1 / 0  # the next comparison fails, so the last one stays
        papa = member(self.host, self.cid, "Papa")
        self.clients["Papa"].delete(f"/api/recordings/{papa['recording']['id']}").raise_for_status()
        card = self.card()
        self.assertIsNone(card["design"])
        self.assertNotIn(papa["id"], str(card))
        self.assertEqual(len(card["moments"]), 3)


if __name__ == "__main__":
    unittest.main()
