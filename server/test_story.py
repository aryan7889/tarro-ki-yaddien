"""python -m unittest server.test_story   (Sarvam is replaced by a stand-in; FFmpeg must be installed)"""
import json
import unittest
from unittest.mock import patch

from server.test_app import host_with, join, phone  # first: it points the app at an empty folder
from server.test_recordings import member, save, sound

import llm
import points
from server import audio, db, story

WORDS = [{"text": t, "start": a, "end": b} for t, a, b in [
    ("Train", 0.1, 0.3), ("रुकी।", 0.3, 0.5), ("Papa", 0.6, 0.8), ("ने", 0.8, 0.9), ("चाय", 0.9, 1.1), ("पिलाई।", 1.1, 1.3),
    ("मैं", 1.5, 1.6), ("हँसी।", 1.6, 1.8)]]


def point(text, *ids):
    return {"text": text, "sentence_ids": list(ids)}


def answers(*replies):
    """The language model gives these answers, one after another."""
    left = [r if isinstance(r, Exception) else {"title": "Train की रात", "points": r} for r in replies]

    def complete(*_):
        reply = left.pop(0)
        if isinstance(reply, Exception):
            raise reply
        return json.loads(json.dumps(reply))
    return patch.object(llm, "_complete", complete)


class Story(unittest.TestCase):
    def setUp(self):
        self.heard = []

        def transcriber(path, language):
            self.heard.append(language)
            if isinstance(self.words, Exception):
                raise self.words
            return self.words
        self.words = WORDS
        for target, name, value in ((story, "transcriber", transcriber), (story, "WAITS", (0, 0, 0)),
                                    (story.config, "get_client", lambda: None)):
            change = patch.object(target, name, value)
            change.start()
            self.addCleanup(change.stop)
        self.host, self.cid, self.links = host_with("Dadi")
        self.tone = sound("webm", "-c:a", "libopus")

    def record(self, *replies, data=None):
        with answers(*replies):
            save(self.host, self.cid, data or self.tone).raise_for_status()
        return member(self.host, self.cid, "Aarav")["recording"]

    def points(self, recording, client=None):
        return (client or self.host).get(f"/api/recordings/{recording['id']}/points").json()

    def test_every_point_has_its_own_clip_at_the_right_time(self):
        recording = self.record([point("Train रुकी", "s1"), point("Papa ने चाय पिलाई और मैं हँसी", "s2", "s3")])
        self.assertEqual((recording["status"], recording["can_retry"]), ("ready", False))
        story_ = self.points(recording)
        self.assertEqual(story_["title"], "Train की रात")
        self.assertEqual([s["text"] for s in story_["sentences"]], ["Train रुकी।", "Papa ने चाय पिलाई।", "मैं हँसी।"])
        # 0.3 s is added on each side, but never into the next sentence.
        self.assertEqual([(p["start_sec"], p["end_sec"]) for p in story_["points"]][0], (0, 0.6))
        self.assertAlmostEqual(story_["points"][1]["start_sec"], 0.5)
        for p in story_["points"]:
            self.assertEqual(p["member_id"], member(self.host, self.cid, "Aarav")["id"])
            clip = self.host.get(p["clip_url"])
            self.assertEqual(clip.headers["content-type"], "audio/mpeg")
            file = db.DATA / "test-clip.mp3"
            file.write_bytes(clip.content)
            self.assertAlmostEqual(audio.seconds(file), p["end_sec"] - p["start_sec"], delta=0.08)

    def test_a_point_without_proof_is_dropped_after_one_retry(self):
        bad = [point("Train रुकी", "s1"), point("Nobody said this", "s9"), point("Two places", "s1", "s3")]
        self.assertEqual([p["text"] for p in self.points(self.record(bad, bad))["points"]], ["Train रुकी"])
        self.assertEqual(len(self.points(self.record(bad, [point("मैं हँसी", "s3")]))["points"]), 1)

    def test_silence_and_no_story(self):
        silent = self.record(data=sound("wav", "-af", "volume=0"))
        self.assertEqual((silent["status"], silent["error"], silent["can_retry"]), ("failed", story.NOTHING_HEARD, False))
        self.assertEqual(self.heard, [])  # silence costs no credits
        self.words = []
        self.assertEqual(self.record()["error"], story.NOTHING_HEARD)
        self.words = WORDS
        self.assertEqual(self.record([])["error"], story.NOTHING_HEARD)

    def test_a_failure_is_tried_three_times_and_retry_uses_the_kept_transcript(self):
        failed = self.record(*[llm.NoAnswer("busy")] * 3)
        self.assertEqual((failed["status"], failed["can_retry"], failed["playable"]), ("failed", True, True))
        self.assertEqual(len(self.heard), 1)
        with answers([point("Train रुकी", "s1")]):
            self.host.post(f"/api/recordings/{failed['id']}/retry").raise_for_status()
        self.assertEqual(member(self.host, self.cid, "Aarav")["status"], "ready")
        self.assertEqual(len(self.heard), 1)

    def test_transcription_problems_leave_others_alone(self):
        dadi = join(self.links["Dadi"])
        with answers([point("Train रुकी", "s1")]):
            save(dadi, self.cid, self.tone)
        self.words = RuntimeError("Sarvam is down")
        self.assertEqual(self.record()["error"], story.NOT_PREPARED)
        self.assertEqual(len(self.heard), 4)
        self.assertEqual(member(self.host, self.cid, "Dadi")["status"], "ready")

    def test_old_stories_wait_for_their_speaker(self):
        recording = self.record([point("Train रुकी", "s1")])
        with db.connect() as con:
            con.execute("UPDATE recordings SET status = 'saved' WHERE id = ?", (recording["id"],))
        story.resume_unfinished()
        self.assertEqual(len(self.heard), 1)
        self.assertTrue(member(self.host, self.cid, "Aarav")["recording"]["can_retry"])

    def test_only_members_may_hear_and_everything_is_deleted(self):
        recording = self.record([point("Train रुकी", "s1")])
        clip = self.points(recording)["points"][0]["clip_url"]
        self.assertEqual(join(self.links["Dadi"]).get(clip).status_code, 200)
        for url in (clip, f"/api/recordings/{recording['id']}/points"):
            self.assertEqual(phone().get(url).status_code, 404)
        self.host.delete(f"/api/recordings/{recording['id']}").raise_for_status()
        self.assertEqual(self.host.get(clip).status_code, 404)
        self.assertFalse((db.DATA / "clips" / recording["id"]).exists())
        with db.connect() as con:
            self.assertEqual(con.execute("SELECT count(*) FROM sentences WHERE recording_id = ?", (recording["id"],)).fetchone()[0], 0)

    def test_deleting_while_it_is_prepared_leaves_nothing_behind(self):
        before = set(audio.folder().iterdir())

        def deleted_meanwhile(*_):
            self.host.delete(f"/api/recordings/{member(self.host, self.cid, 'Aarav')['recording']['id']}").raise_for_status()
            return "", [{"text": "Train रुकी", "first": 1, "last": 1}]
        with patch.object(story, "story_model", deleted_meanwhile):
            save(self.host, self.cid, self.tone).raise_for_status()
        self.assertIsNone(member(self.host, self.cid, "Aarav")["recording"])
        self.assertEqual(set(audio.folder().iterdir()), before)

    def test_languages(self):
        with patch.object(story.transcribe, "run_job") as job, patch.object(story.json, "loads", lambda _: {}), \
                patch.object(story.Path, "read_text", lambda *_, **__: ""):
            self.doCleanups()
            for chosen, sent in {"auto": "unknown", "or-IN": "od-IN", "ta-IN": "ta-IN"}.items():
                with patch.object(story.config, "get_client", lambda: None):
                    self.assertEqual(story.transcriber("x", chosen), [])
                self.assertEqual(job.call_args.args[-1], sent)


class Sentences(unittest.TestCase):
    def test_words_without_full_stops_are_split_at_pauses(self):
        words = [{"text": "w", "start": i + i // 30 * 5, "end": i + 0.5 + i // 30 * 5} for i in range(100)]
        found = points.sentences(words)
        self.assertEqual(sum(len(s["text"].split()) for s in found), 100)
        self.assertEqual([len(s["text"].split()) for s in found][:2], [30, 30])

    def test_words_without_times_stay(self):
        words = [{"text": "Um.", "start": None, "end": None}, {"text": "Hello.", "start": 1, "end": 2}, {"text": "Yes.", "start": None, "end": None}]
        self.assertEqual([s["text"] for s in points.sentences(words)], ["Um. Hello. Yes."])


if __name__ == "__main__":
    unittest.main()
