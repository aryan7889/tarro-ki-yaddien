"""python -m unittest server.test_board   (Sarvam is replaced by a stand-in; FFmpeg must be installed)"""
import unittest
from unittest.mock import patch

from server.test_app import phone  # first: it points the app at an empty folder
from server.test_recordings import member

import llm
import notes
from server import comparison, test_comparison  # as a module, so that its own tests are not run twice


class Board(unittest.TestCase):
    """The same four people and stand-ins as in test_comparison."""
    tell, status = test_comparison.Comparison.tell, test_comparison.Comparison.status

    def setUp(self):
        self.small, self.open = set(), []
        change = patch.object(comparison, "study", self.study)
        change.start()
        self.addCleanup(change.stop)
        test_comparison.Comparison.setUp(self)

    def study(self, words, points, heard):
        self.heard = heard
        by = {p["text"]: p["id"] for p in points}
        return {i for i, w in words.items() if any(s in w for s in self.small)}, [(by[t], ask) for t, ask in self.open]

    def board(self, name, client=None):
        return (client or self.clients[name]).get(f"/api/conversations/{self.cid}/board/{member(self.host, self.cid, name)['id']}").json()

    def kinds(self, name):
        return {(n["kind"], n["text"]) for n in self.board(name)["notes"]}

    def mark(self, client, key, mark):
        return client.put(f"/api/conversations/{self.cid}/board/marks", json={"key": key, "mark": mark})

    def test_every_note_has_a_voice_a_time_and_the_words_around_it(self):
        self.small, self.open = {"red shoe"}, [("Papa bought tea for everyone", "next")]
        self.tell(*self.told)
        self.assertEqual(self.kinds("Priya"), {("missed", "Papa bought tea for everyone"), ("detail", "Priya lost her red shoe"), ("open", "Papa bought tea for everyone")})
        names = {member(self.host, self.cid, n)["id"]: n for n in self.told}
        for note in self.board("Priya")["notes"]:
            self.assertTrue(note["points"])
            for p in note["points"]:
                self.assertIn(p["text"], self.told[names[p["member_id"]]])
                self.assertEqual(self.host.get(p["clip_url"]).status_code, 200)
                self.assertTrue(any(s["said"] for s in p["excerpt"]))
        self.assertIn(("Priya", "w1."), self.heard)  # the check for open ends reads everything that was said
        self.assertTrue(next(n for n in self.board("Priya")["notes"] if n["kind"] == "missed")["important"])  # two people told it

    def test_a_gap_is_only_what_someone_told_between_two_things_i_told(self):
        self.told = {"Aarav": ["We left", "The tyre burst", "We arrived", "We slept"], "Dadi": ["We left", "We arrived"],
                     "Papa": ["We arrived", "We left"], "Priya": ["We left"]}
        self.tell(*self.told)
        self.assertEqual(self.kinds("Dadi"), {("gap", "The tyre burst"), ("missed", "We slept")})
        gap = next(n for n in self.board("Dadi")["notes"] if n["kind"] == "gap")["between"]
        self.assertEqual((gap["before"]["text"], gap["after"]["text"], gap["before"]["member_id"]), ("We left", "We arrived", member(self.host, self.cid, "Dadi")["id"]))
        for name in ("Papa", "Priya"):  # told the other way round, or only one side of it
            self.assertNotIn("gap", {kind for kind, _ in self.kinds(name)})

    def test_both_versions_are_shown_and_neither_is_chosen(self):
        def compare(points):
            ids = [p["id"] for p in points if p["text"] == "The train stopped at night"]
            return [{**m, "differences": [{"points": ids[:2], "note": "Both tell this differently."}] if ids[0] in m["points"] else []} for m in test_comparison.by_text(points)]
        self.compare = compare
        self.tell(*self.told)
        note = next(n for n in self.board("Dadi")["notes"] if n["kind"] == "different")
        self.assertEqual(len({p["member_id"] for p in note["points"]}), 2)

    def test_the_words_are_always_someones_own_and_no_side_is_taken(self):
        def compare(points):  # the AI's summaries are wrong, and Dadi and Papa do not agree about the tea
            tea = [p["id"] for p in points if "tea" in p["text"]]
            return [{**m, "summary": "Priya stole the tea", "differences": [{"points": tea[:2], "note": "Papa is right"}] if tea[0] in m["points"] else []}
                    for m in test_comparison.by_text(points)]
        self.compare = compare
        self.tell(*self.told)
        seen = str([self.board(n) for n in self.told])
        self.assertNotIn("stole", seen)
        self.assertNotIn("is right", seen)
        self.assertIn(("different", "Papa bought tea for everyone"), self.kinds("Priya"))  # she did not tell it at all

    def test_marks_are_mine_and_stay_after_comparing_again(self):
        self.tell(*self.told)
        priya, notes_ = self.clients["Priya"], self.board("Priya")["notes"]
        self.assertEqual(self.mark(priya, notes_[0]["key"], "remembered").status_code, 200)
        self.assertEqual(self.mark(priya, notes_[1]["key"], "dismissed").status_code, 200)
        self.host.post(f"/api/conversations/{self.cid}/compare").raise_for_status()
        self.assertEqual([n["mark"] for n in self.board("Priya")["notes"]], ["remembered", "dismissed"])
        self.assertEqual([n["mark"] for n in self.board("Priya", self.host)["notes"]], [None, None])  # others see the board, not the marks
        self.mark(priya, notes_[1]["key"], None).raise_for_status()
        self.assertEqual([n["mark"] for n in self.board("Priya")["notes"]], ["remembered", None])
        self.assertEqual([self.mark(self.host, notes_[0]["key"], "remembered").status_code, self.mark(phone(), notes_[0]["key"], "remembered").status_code,
                          self.mark(priya, "no-such-note", "remembered").status_code, self.mark(priya, notes_[0]["key"], "wrong").status_code], [404, 404, 404, 422])

    def test_strangers_and_people_without_a_story(self):
        self.tell("Dadi", "Priya")
        self.assertEqual(self.board("Papa", self.host), {"included": False, "notes": []})
        self.assertEqual(phone().get(f"/api/conversations/{self.cid}/board/{member(self.host, self.cid, 'Priya')['id']}").status_code, 404)

    def test_a_problem_with_the_notes_never_blocks_the_comparison_and_is_tried_again(self):
        self.open = [("words nobody said", "next")]
        self.tell(*self.told)
        self.assertEqual((self.status(), len(self.kinds("Priya"))), ("ready", 2))
        self.open = [("The train stopped at night", "why")]
        comparison.resume_unfinished()
        self.assertEqual((self.calls, ("open", "The train stopped at night") in self.kinds("Priya")), (1, True))
        self.clients["Dadi"].delete(f"/api/recordings/{member(self.host, self.cid, 'Dadi')['recording']['id']}")
        self.assertTrue(all(n["points"] for n in self.board("Priya")["notes"]))


class OpenEnds(unittest.TestCase):
    def test_a_line_is_only_open_when_every_check_says_so(self):
        points = [{"id": f"p{n}", "name": "Dadi", "text": f"line {n}"} for n in (1, 2, 3)]

        def ask(client, system, user, schema, validate):
            if "open" in schema["required"]:
                return {"open": [{"point_id": i, "question": "why"} for i in ("P1", "p2", "p2", "p3", "p9")]}
            line = user.rsplit("The line, Dadi: ")[1][:6]
            return {"words": "", "answered": line == "line 2", "worth_asking": line != "line 3"}
        with patch.object(llm, "ask", ask):
            self.assertEqual(notes.open_ends(None, points, [("Dadi", "line 1")]), [("p1", "why")])


if __name__ == "__main__":
    unittest.main()
