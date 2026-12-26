"""python -m unittest server.test_sorting   (Sarvam is replaced by a stand-in; FFmpeg must be installed)"""
import functools
import json
import unittest
from unittest.mock import patch

from server.test_app import host_with, join  # first: it points the app at an empty folder
from server.test_recordings import sound

import llm
import sorter
from server import audio, cards, db, scrapbook, sorting, story



@functools.cache
def tone():
    return sound("webm", "-c:a", "libopus")


def spoken(*sentences):
    """Timed words, a tenth of a second each."""
    return [{"text": t, "start": i / 10, "end": i / 10 + 0.08} for i, t in enumerate(" ".join(sentences).split())]


def reading(said_to=(), about=(), form="to", delicate=False, two=False, not_here="", called=""):
    return {"form": form, "called": called, "said_to": list(said_to), "about": list(about), "delicate": delicate,
            "two_messages": two, "not_here": not_here}


PEOPLE = {"p1": {"name": "Priya", "other_names": [], "relation": ""}, "p2": {"name": "Arjun", "other_names": ["Chhotu"], "relation": ""},
          "p3": {"name": "Papa", "other_names": ["Rajesh"], "relation": ""}}


def ai(split, readings):
    """The first answer splits the note, the others read one line each. readings: {start of the line: answer}."""
    def complete(client, messages, schema, temperature):
        if "lines" in schema["properties"]:
            return {"lines": [{"from": a, "to": b, "for": list(who)} for a, b, who in split]}
        line = messages[1]["content"].rsplit("The line:\n", 1)[1]
        return json.loads(json.dumps(next(r for start, r in readings.items() if line.startswith(start))))
    return patch.object(llm, "_complete", complete)


def sort(words, split, readings, people=PEOPLE):
    with ai(split, readings):
        return [(" ".join(w["text"] for w in words[x["from"]:x["to"] + 1]), x["people"], x["why"]) for x in sorter.sort(None, "Dadi", people, words)]


class Rules(unittest.TestCase):
    """What plain code does with the AI's answers."""

    def test_a_line_goes_out_only_when_both_readings_agree(self):
        words = spoken("Priya, well done.", "Arjun, eat well.")
        split = [(0, 2, ["p1"]), (3, 5, ["p2"])]
        self.assertEqual(sort(words, split, {"Priya": reading(["p1"]), "Arjun": reading(["p1"])}),
                         [("Priya, well done.", ["p1"], ""), ("Arjun, eat well.", [], "unclear")])

    def test_a_line_said_to_one_person_about_another(self):
        words = spoken("Rajesh, make sure Arjun eats.")
        self.assertEqual(sort(words, [(0, 4, ["p2", "p3"])], {"Rajesh": reading(["p3"], ["p2"])})[0][1], ["p3"])

    def test_nobody_gets_a_line_that_calls_someone_else(self):
        """Even when both readings make the same mistake."""
        words = spoken("Rajesh, make sure Arjun eats.")
        self.assertEqual(sort(words, [(0, 4, ["p2"])], {"Rajesh": reading(["p2"])})[0][1:], ([], "unclear"))

    def test_a_delicate_line_about_someone_is_held(self):
        words = spoken("Priya failed in maths.")
        for delicate, people in ((False, ["p1"]), (True, [])):
            self.assertEqual(sort(words, [(0, 3, ["p1"])], {"Priya": reading(about=["p1"], form="about", delicate=delicate)})[0][1], people)

    def test_words_the_ai_leaves_out_or_uses_twice_are_held(self):
        words = spoken("Priya, well done today.", "Something was left out.", "Arjun, eat on time.")
        found = sort(words, [(0, 3, ["p1"]), (8, 11, ["p2"])], {"Priya": reading(["p1"]), "Something": reading(["p1"]), "Arjun": reading(["p2"])})
        self.assertEqual([x[1] for x in found], [["p1"], [], ["p2"]])
        self.assertEqual(" ".join(x[0] for x in found), " ".join(w["text"] for w in words))
        found = sort(words, [(0, 7, ["p1"]), (4, 11, ["p2"])], {"Priya": reading(["p1"]), "Something": reading(["p1"]), "Arjun": reading(["p2"])})
        self.assertEqual([x[1] for x in found], [[], [], []])

    def test_unknown_people_are_dropped(self):
        words = spoken("Priya, well done.")
        self.assertEqual(sort(words, [(0, 2, ["p9"])], {"Priya": reading(["p9"])})[0][1], [])

    def test_a_word_off_does_not_cut_a_sentence(self):
        words = spoken("Priya, well done today.", "Arjun, eat on time.")
        found = sort(words, [(0, 2, ["p1"]), (3, 6, ["p2"])], {"Priya": reading(["p1"]), "Arjun": reading(["p2"])})
        self.assertEqual([x[:2] for x in found], [("Priya, well done today.", ["p1"]), ("Arjun, eat on time.", ["p2"])])

    def test_one_sentence_for_two_people_is_cut(self):
        words = spoken("Priya I am proud Arjun you must eat")
        found = sort(words, [(0, 3, ["p1"]), (4, 7, ["p2"])], {"Priya": reading(["p1"]), "Arjun": reading(["p2"])})
        self.assertEqual([x[:2] for x in found], [("Priya I am proud", ["p1"]), ("Arjun you must eat", ["p2"])])

    def test_someone_who_is_not_on_the_board(self):
        with ai([(0, 2, ["p1"])], {"Kavita,": reading(["p1"], not_here="Kavita")}):
            line = sorter.sort(None, "Dadi", PEOPLE, spoken("Kavita, bring sweets."))[0]
        self.assertEqual((line["people"], line["why"], line["named"]), ([], "not_here", "Kavita"))

    def test_two_people_with_one_name(self):
        people = {**PEOPLE, "p4": {"name": "Priya", "other_names": ["Guddi"], "relation": ""}}
        self.assertEqual(sort(spoken("Priya, well done."), [(0, 2, ["p1"])], {"Priya": reading(["p1"])}, people)[0][1:], ([], "same_name"))
        self.assertEqual(sort(spoken("Guddi, well done."), [(0, 2, ["p4"])], {"Guddi": reading(["p4"])}, people)[0][1], ["p4"])

    def test_padding_never_reaches_a_neighbour(self):
        words = spoken("Priya, well done.", "Arjun, eat well.")
        self.assertEqual(sorting._times(words, {"from": 0, "to": 2}, 2), (0, 0.3))
        start, end = sorting._times(words, {"from": 3, "to": 5}, 2)
        self.assertAlmostEqual(start, 0.28)
        self.assertAlmostEqual(end, 0.88)
        words[3]["start"] = words[3]["end"] = None  # it is somewhere right after "done.", so nothing is added there
        self.assertEqual(sorting._times(words, {"from": 0, "to": 2}, 2)[1], words[2]["end"])


class Notes(unittest.TestCase):
    """Dadi speaks on a board with Aarav (the host), Priya and Papa."""

    def setUp(self):
        self.words = spoken("Priya, I am proud.", "He never listens.")
        self.asked = 0
        self.answer = lambda refs, words: [
            {"from": 0, "to": 3, "people": [refs["Priya"]], "why": "", "named": ""},
            {"from": 4, "to": 6, "people": [], "why": "unclear", "named": ""}]

        def transcriber(*_):
            self.asked += 1
            return self.words

        def sort_(speaker, people, words):
            self.assertEqual(speaker, "Dadi")
            self.assertNotIn("Dadi", [p["name"] for p in people.values()])
            return self.answer({p["name"]: ref for ref, p in people.items()}, words)
        for target, name, value in ((story, "transcriber", transcriber), (story, "WAITS", (0, 0, 0)), (sorting, "sort", sort_)):
            change = patch.object(target, name, value)
            change.start()
            self.addCleanup(change.stop)
        self.host, self.cid, links = host_with("Dadi", "Priya", "Papa", type="family")
        self.dadi, self.priya, self.papa = (join(links[n]) for n in ("Dadi", "Priya", "Papa"))
        self.ids = {m["person"]["name"]: m["person"]["id"] for m in self.host.get(f"/api/conversations/{self.cid}").json()["members"]}

    def record(self, client=None, data=None):
        saved = (client or self.dadi).post(f"/api/boards/{self.cid}/notes?language=hi-IN", files={"file": ("x", data or tone())})
        saved.raise_for_status()
        return saved.json()["id"]

    def lines(self, note):
        return self.dadi.get(f"/api/notes/{note}/lines").json()

    def test_clear_lines_find_their_person_and_unclear_ones_are_held(self):
        note = self.record()
        listed = self.dadi.get(f"/api/boards/{self.cid}/notes").json()
        self.assertEqual([(n["id"], n["status"], n["held"], n["playable"]) for n in listed], [(note, "ready", 1, True)])
        lines = self.lines(note)
        self.assertEqual([(x["text"], x["people"], x["status"], x["why"]) for x in lines],
                         [("Priya, I am proud.", [self.ids["Priya"]], "delivered", ""), ("He never listens.", [], "held", "unclear")])
        for line, length in zip(lines, (0.4, 0.62)):
            clip = self.dadi.get(line["clip_url"])
            self.assertEqual(clip.headers["content-type"], "audio/mpeg")
            file = db.DATA / "test-clip.mp3"
            file.write_bytes(clip.content)
            self.assertAlmostEqual(audio.seconds(file), length, delta=0.08)

    def test_the_speaker_decides(self):
        line = self.lines(self.record())[1]
        everyone = [self.ids[n] for n in ("Aarav", "Priya", "Papa")]
        for people, status in (([self.ids["Papa"]], "delivered"), (everyone, "delivered"), ([], "taken_back")):
            self.dadi.patch(f"/api/lines/{line['id']}", json={"people": people}).raise_for_status()
            now = self.lines_by_id(line["id"])
            self.assertEqual((sorted(now["people"]), now["status"], now["why"]), (sorted(people), status, ""))
        _, _, other = host_with("Stranger", type="family")
        stranger = join(other["Stranger"]).get("/api/conversations").json()[0]["members"][1]["person"]["id"]
        for wrong in (stranger, self.ids["Dadi"], "nobody"):
            self.assertEqual(self.dadi.patch(f"/api/lines/{line['id']}", json={"people": [wrong]}).status_code, 422)
        self.assertEqual(self.lines_by_id(line["id"])["people"], [])

    def lines_by_id(self, line_id):
        note = self.dadi.get(f"/api/boards/{self.cid}/notes").json()[0]["id"]
        return next(x for x in self.lines(note) if x["id"] == line_id)

    def test_nobody_else_can_find_out_about_a_note(self):
        others = (self.host, self.priya, self.papa)
        before = [(c.get(f"/api/conversations/{self.cid}").json(), c.get("/api/conversations").json()) for c in others]
        self.dadi.post(f"/api/boards/{self.cid}/live?language=hi-IN&state=on", content=b"").raise_for_status()
        during = [(c.get(f"/api/conversations/{self.cid}").json(), c.get("/api/conversations").json()) for c in others]
        note = self.record()
        line = self.lines(note)[1]  # held, so nobody has it. What a receiver may see is tested in test_private.py
        after = [(c.get(f"/api/conversations/{self.cid}").json(), c.get("/api/conversations").json()) for c in others]
        self.assertEqual(before, during)
        self.assertEqual(before, after)
        for client in (*others, join(host_with("Stranger")[2]["Stranger"])):
            for method, path in (("GET", f"/api/notes/{note}/lines"), ("GET", f"/api/notes/{note}/audio"), ("POST", f"/api/notes/{note}/retry"),
                                 ("DELETE", f"/api/notes/{note}"), ("POST", f"/api/notes/{note}/send"), ("GET", f"/api/lines/{line['id']}/clip"),
                                 ("GET", f"/api/recordings/{note}/audio"), ("GET", f"/api/recordings/{note}/points"), ("DELETE", f"/api/recordings/{note}")):
                answer = client.request(method, path)
                self.assertEqual((answer.status_code, answer.json()), (404, {"detail": "Not found"}), path)
            self.assertEqual(client.patch(f"/api/lines/{line['id']}", json={"people": []}).status_code, 404)
        for client in others:
            self.assertEqual(client.get(f"/api/boards/{self.cid}/notes").json(), [])
        self.assertEqual(self.dadi.get(f"/api/notes/{note}/audio").status_code, 200)

    def test_boards_and_memory_conversations_stay_apart(self):
        note = self.record()
        for path in (f"/api/recordings/{note}/audio", f"/api/recordings/{note}/points", f"/api/conversations/{self.cid}/postcards"):
            self.assertEqual(self.dadi.get(path).status_code, 404)
        host, cid, _ = host_with("Dadi")
        self.assertEqual(host.get(f"/api/boards/{cid}/notes").status_code, 404)
        self.assertEqual(host.post(f"/api/boards/{cid}/notes?language=hi-IN", files={"file": ("x", tone())}).status_code, 404)
        self.assertEqual(host.post(f"/api/boards/{cid}/live?language=hi-IN").status_code, 404)

    def test_a_work_board_opens_only_with_a_login(self):
        note = self.record()
        with db.connect() as con:
            con.execute("UPDATE conversations SET type = 'work' WHERE id = ?", (self.cid,))
        for path in (f"/api/boards/{self.cid}/notes", f"/api/notes/{note}/lines", f"/api/notes/{note}/audio"):
            self.assertEqual(self.dadi.get(path).status_code, 401)

    def test_every_note_stays_and_deleting_one_removes_everything(self):
        first, second = self.record(), self.record()
        self.assertEqual([n["id"] for n in self.dadi.get(f"/api/boards/{self.cid}/notes").json()], [second, first])
        clip = self.lines(first)[0]["clip_url"]
        with db.connect() as con:
            files = con.execute("SELECT original_path, playback_path FROM recordings WHERE id = ?", (first,)).fetchone()
        self.dadi.delete(f"/api/notes/{first}").raise_for_status()
        self.assertEqual(self.dadi.get(clip).status_code, 404)
        self.assertFalse((db.DATA / "clips" / first).exists() or any((audio.folder() / f).exists() for f in files))
        with db.connect() as con:
            for table in ("words", "board_lines"):
                self.assertEqual(con.execute(f"SELECT count(*) FROM {table} WHERE recording_id = ?", (first,)).fetchone()[0], 0)
        self.assertEqual(len(self.lines(second)), 2)

    def test_when_sorting_fails_the_speaker_sorts_by_hand(self):
        def broken(*_):
            raise llm.NoAnswer
        self.answer = broken
        lines = self.lines(self.record())
        self.assertEqual([(x["text"], x["people"], x["status"], x["why"]) for x in lines],
                         [("Priya, I am proud.", [], "held", "not_sorted"), ("He never listens.", [], "held", "not_sorted")])

    def test_trying_again_does_not_transcribe_again(self):
        with patch.object(audio, "cut_clips", side_effect=RuntimeError):
            note = self.record()
        listed = self.dadi.get(f"/api/boards/{self.cid}/notes").json()[0]
        self.assertEqual((listed["status"], listed["can_retry"], self.lines(note)), ("failed", True, []))
        self.dadi.post(f"/api/notes/{note}/retry").raise_for_status()
        self.assertEqual((len(self.lines(note)), self.asked), (2, 1))

    def test_a_note_without_words(self):
        self.words = []
        self.record()
        listed = self.dadi.get(f"/api/boards/{self.cid}/notes").json()[0]
        self.assertEqual((listed["status"], listed["error"], listed["can_retry"]), ("failed", sorting.NOTHING_HEARD, False))

    def test_a_restart_finishes_notes_and_never_makes_a_postcard_of_one(self):
        note = self.record()
        with db.connect() as con:
            con.execute("UPDATE recordings SET status = 'processing' WHERE id = ?", (note,))
        for job in (cards, scrapbook):
            job.resume_unfinished()
        story.resume_unfinished()
        with db.connect() as con:
            self.assertEqual(con.execute("SELECT status FROM recordings WHERE id = ?", (note,)).fetchone()["status"], "processing")
        sorting.resume_unfinished()
        story.resume_unfinished()
        with db.connect() as con:
            self.assertEqual(con.execute("SELECT status FROM recordings WHERE id = ?", (note,)).fetchone()["status"], "ready")
            for table, column in (("card_designs WHERE card_type = 'personal' AND", "source_id"), ("scrapbooks WHERE", "recording_id"), ("points WHERE", "recording_id")):
                self.assertEqual(con.execute(f"SELECT count(*) FROM {table} {column} = ?", (note,)).fetchone()[0], 0)


if __name__ == "__main__":
    unittest.main()
