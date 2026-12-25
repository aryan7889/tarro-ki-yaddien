"""python -m unittest server.test_scrapbook   (Sarvam is replaced by a stand-in; FFmpeg and Node must be installed)"""
import unittest
from unittest.mock import patch

from server.test_app import join, phone  # first: it points the app at an empty folder
from server.test_recordings import save
from server import test_story
from server.test_story import answers, point

import cards as designer
import llm
import scrapbook as sorter
from server import db, scrapbook


class Scrapbook(test_story.Story):
    def tell(self, *texts, client=None):
        with answers([point(t, f"s{n}") for n, t in enumerate(texts, 1)]):
            save(client or self.host, self.cid, self.tone).raise_for_status()

    def books(self, client=None):
        return [c["scrapbook"] for c in (client or self.host).get(f"/api/conversations/{self.cid}/postcards").json()]

    def test_everyone_has_their_own_book_and_a_new_story_gets_a_new_one(self):
        dadi = join(self.links["Dadi"])
        self.tell("Train रुकी", "Papa ने चाय पिलाई")
        self.tell("Train रुकी", client=dadi)
        self.assertEqual([list(b) for b in self.books(dadi)], [["p1", "p2"], ["p1"]])
        self.tell("Train फिर रुकी")
        self.assertEqual([list(b) for b in self.books()], [["p1"], ["p1"]])
        with db.connect() as con:
            self.assertEqual(con.execute("SELECT count(*) FROM scrapbooks WHERE recording_id NOT IN (SELECT id FROM recordings)").fetchone()[0], 0)
        self.assertEqual(phone().get(f"/api/conversations/{self.cid}/postcards").status_code, 404)

    def test_a_problem_never_hides_the_story_and_is_tried_again(self):
        def broken(_):
            raise llm.NoAnswer("busy")
        with patch.object(scrapbook, "sort", broken):
            self.tell("Train रुकी")
        self.assertEqual(self.books(), [None])
        self.assertEqual(len(self.host.get(f"/api/conversations/{self.cid}/postcards").json()[0]["points"]), 1)
        scrapbook.resume_unfinished()
        self.assertEqual(self.books(), [{"p1": {"page": "memories", "drawings": []}}])

    def test_a_drawing_belongs_only_to_the_points_that_name_it(self):
        with patch.object(llm, "ask", lambda *_: {"p1": "memories", "p2": "thoughts"}), \
                patch.object(designer, "things", lambda *_: {"train": "train", "tea glass": "tea"}):
            book = sorter.sort(None, {"p1": "The Train stopped", "p2": "That tea was the best"}, [])
        self.assertEqual(book, {"p1": {"page": "memories", "drawings": ["train"]}, "p2": {"page": "thoughts", "drawings": ["tea glass"]}})


for name in [n for n in dir(test_story.Story) if n.startswith("test_")]:
    setattr(Scrapbook, name, None)
del test_story

if __name__ == "__main__":
    unittest.main()
