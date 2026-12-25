"""python -m unittest server.test_translation   (Sarvam is replaced by a stand-in; FFmpeg must be installed)"""
import unittest
from unittest.mock import patch

from server.test_app import host_with, join, phone  # first: it points the app at an empty folder
from server.test_recordings import member, save, sound
from server.test_story import WORDS, answers, point

import translate as translator
from server import comparison, db, story, translation


class Translation(unittest.TestCase):
    def setUp(self):
        change = patch.object(story, "transcriber", lambda *_: WORDS)
        change.start()
        self.addCleanup(change.stop)
        self.asked = []
        self.host, self.cid, self.links = host_with("Dadi")
        self.tone = sound("webm", "-c:a", "libopus")
        self.tell(self.host, "Papa ने चाय पिलाई", "The train stopped")

    def tell(self, client, *texts):
        with answers([point(t, f"s{n}") for n, t in enumerate(texts, 1)]):
            save(client, self.cid, self.tone).raise_for_status()

    def read(self, language="en-IN", client=None):
        def translate(text, source, target):
            self.asked.append((text, source, target))
            return f"{target}: {text}"
        with patch.object(translation, "translate", translate):
            return (client or self.host).get(f"/api/conversations/{self.cid}/words?language={language}")

    def rows(self):
        with db.connect() as con:
            return {r["original"] for r in con.execute("SELECT original FROM translations WHERE source_id IN (SELECT id FROM points UNION SELECT id FROM recordings)")}

    def test_every_line_is_translated_once_and_the_original_stays(self):
        self.assertEqual(self.read().json(), {"state": "working", "words": {}, "held": 0})
        done = self.read().json()
        self.assertEqual(done["state"], "ready")
        self.assertEqual(done["words"]["Papa ने चाय पिलाई"], "en-IN: Papa ने चाय पिलाई")
        self.assertNotIn("The train stopped", done["words"])  # it is English already
        self.assertEqual(self.asked.count(("Papa ने चाय पिलाई", "hi-IN", "en-IN")), 1)
        before = len(self.asked)
        self.read(client=join(self.links["Dadi"]))  # someone else reads the same words
        self.assertEqual(len(self.asked), before)
        card = self.host.get(f"/api/conversations/{self.cid}/postcards").json()[0]
        self.assertEqual([p["text"] for p in card["points"]], ["Papa ने चाय पिलाई", "The train stopped"])

    def test_the_comparison_is_translated_too(self):
        def compare(points):
            ids = [p["id"] for p in points]
            return [{"summary": "They had tea", "points": ids, "mentioned": [], "differences": [{"points": [ids[0], ids[-1]], "note": "Both tell this differently."}]}]
        with patch.object(comparison, "compare", compare):
            self.tell(join(self.links["Dadi"]), "चाय ठंडी थी")
        self.read("ta-IN")
        words = self.read("ta-IN").json()["words"]
        for text in ("They had tea", "Both tell this differently.", "चाय ठंडी थी", "Our Shimla trip"):
            self.assertEqual(words[text], f"ta-IN: {text}")

    def test_translations_are_deleted_with_the_story(self):
        self.read()
        self.assertIn("Papa ने चाय पिलाई", self.rows())
        self.host.delete(f"/api/recordings/{member(self.host, self.cid, 'Aarav')['recording']['id']}").raise_for_status()
        with db.connect() as con:
            self.assertEqual(con.execute("SELECT count(*) FROM translations WHERE original = 'Papa ने चाय पिलाई' AND source_id NOT IN (SELECT id FROM points)").fetchone()[0], 0)

    def test_nothing_is_saved_for_a_story_deleted_meanwhile(self):
        def slow(text, *_):
            with db.connect() as con:
                con.execute("DELETE FROM recordings WHERE member_id = ?", (member(self.host, self.cid, "Aarav")["id"],))
            return "late"
        with patch.object(translation, "translate", slow):
            translation.run(self.cid, "en-IN")
        with db.connect() as con:
            self.assertEqual(con.execute("SELECT count(*) FROM translations WHERE translated = 'late' AND source_id != ?", (self.cid,)).fetchone()[0], 0)

    def test_a_failure_keeps_the_good_lines_and_is_tried_again_later(self):
        def half(text, *_):
            if "Papa" in text:
                raise OSError
            return "ok"
        url = f"/api/conversations/{self.cid}/words?language=bn-IN"
        with patch.object(translation, "translate", half):
            self.host.get(url)
        found = self.host.get(url).json()
        self.assertEqual((found["state"], found["words"]["The train stopped"]), ("failed", "ok"))
        self.assertNotIn("Papa ने चाय पिलाई", found["words"])
        with patch.object(translation, "REST", 0):
            self.host.get(url)
        self.assertEqual(self.host.get(url).json()["state"], "ready")

    def test_a_translation_that_cannot_be_trusted_is_never_shown(self):
        url = f"/api/conversations/{self.cid}/words?language=gu-IN"
        with patch.object(translation, "translate", lambda text, *_: None if "Papa" in text else "ok"):
            self.host.get(url)
        found = self.host.get(url).json()
        self.assertEqual((found["state"], found["held"]), ("ready", 1))
        self.assertNotIn("Papa ने चाय पिलाई", found["words"])

    def test_every_translation_is_checked_and_a_second_try_is_made(self):
        for verdicts, want in (([True], "first"), ([False, True], "second"), ([False, False], None)):
            left = list(verdicts)
            with patch.object(translator, "_sarvam", lambda *_: "first"), patch.object(translator, "_careful", lambda *_: "second"), \
                    patch.object(translator, "_faithful", lambda *_: left.pop(0)):
                self.assertEqual(translator.line(None, "x", "hi-IN", "en-IN"), want)

    def test_strangers_and_unknown_languages(self):
        self.assertEqual(self.read(client=phone()).status_code, 404)
        self.assertEqual([self.read("auto").status_code, self.read("xx-IN").status_code], [422, 422])
        host, cid, _ = host_with("Dadi", type="family")  # the words of a board are private
        self.assertEqual(host.get(f"/api/conversations/{cid}/words?language=en-IN").status_code, 404)

    def test_the_language_of_a_line(self):
        for text, spoken, want in (("Papa ने चाय पिलाई", "auto", "hi-IN"), ("पाऊस पडत होता", "mr-IN", "mr-IN"), ("The train stopped", "hi-IN", "en-IN"),
                                   ("We ate लड्डू on the terrace", "", "en-IN"), ("ଟ୍ରେନ୍ ଅଟକିଗଲା", "", "or-IN"), ("ٹرین رک گئی", "ks-IN", "ks-IN"), ("1998", "", None)):
            self.assertEqual(translation.language_of(text, spoken), want, text)


if __name__ == "__main__":
    unittest.main()
