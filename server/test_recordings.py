"""python -m unittest server.test_recordings   (FFmpeg must be installed; Sarvam is replaced by a stand-in)"""
import asyncio
import subprocess
import time
import unittest
from contextlib import asynccontextmanager
from types import SimpleNamespace
from unittest.mock import patch

from server.test_app import host_with, join, phone  # first: it points the app at an empty folder

import question as saathi
from server import audio, live, story


def setUpModule():
    """Sarvam hears one sentence and finds one point in it."""
    for name, stand_in in {"transcriber": lambda *_: [{"text": "Papa", "start": 0.2, "end": 0.8}, {"text": "laughed.", "start": 0.8, "end": 1.4}],
                           "story_model": lambda *_: ("Papa", [{"text": "Papa laughed", "first": 1, "last": 1}])}.items():
        change = patch.object(story, name, stand_in)
        change.start()
        unittest.addModuleCleanup(change.stop)


def sound(ending, *codec):
    """Two seconds of tone, in the format a phone would send."""
    path = audio.folder() / f"test-tone.{ending}"
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-f", "lavfi", "-i", "sine=440:duration=2", *codec, str(path)], check=True)
    data = path.read_bytes()
    path.unlink()
    return data


def save(client, cid, data, **kwargs):
    return client.post(f"/api/conversations/{cid}/recordings?language=hi-IN", files={"file": ("x", data)}, **kwargs)


def member(client, cid, name):
    return next(m for m in client.get(f"/api/conversations/{cid}").json()["members"] if m["person"]["name"] == name)


class Recordings(unittest.TestCase):
    def test_android_and_iphone_formats_both_play_back(self):
        _, cid, links = host_with("Android", "iPhone")
        formats = {"Android": sound("webm", "-c:a", "libopus"),
                   "iPhone": sound("mp4", "-c:a", "aac", "-movflags", "frag_keyframe+empty_moov")}
        for name, data in formats.items():
            client = join(links[name])
            save(client, cid, data).raise_for_status()
            recording = member(client, cid, name)["recording"]
            self.assertEqual(recording["status"], "ready")
            self.assertAlmostEqual(recording["duration_sec"], 2, delta=0.15)
            played = client.get(f"/api/recordings/{recording['id']}/audio", headers={"Range": "bytes=0-99"})
            self.assertEqual((played.status_code, played.headers["content-type"]), (206, "audio/mpeg"))
        self.assertEqual({p.read_bytes() for p in audio.folder().iterdir()} & set(formats.values()), set(formats.values()))

    def test_recording_again_replaces_the_old_one(self):
        host, cid, _ = host_with("Dadi")
        data = sound("webm", "-c:a", "libopus")
        before = set(audio.folder().iterdir())
        save(host, cid, data)
        old = member(host, cid, "Aarav")["recording"]["id"]
        save(host, cid, data)
        self.assertNotEqual(member(host, cid, "Aarav")["recording"]["id"], old)
        self.assertEqual(host.get(f"/api/recordings/{old}/audio").status_code, 404)
        self.assertEqual(len(set(audio.folder().iterdir()) - before), 2)
        host.delete(f"/api/recordings/{member(host, cid, 'Aarav')['recording']['id']}").raise_for_status()
        self.assertEqual(set(audio.folder().iterdir()), before)
        self.assertEqual(member(host, cid, "Aarav")["status"], "not_recorded")

    def test_gaps_in_the_sound_keep_their_length(self):
        host, cid, _ = host_with("Dadi")
        gap = sound("webm", "-af", "aselect='lt(t,0.5)+gt(t,1.5)'", "-c:a", "libopus")
        save(host, cid, gap)
        self.assertAlmostEqual(member(host, cid, "Aarav")["recording"]["duration_sec"], 2, delta=0.15)

    def test_a_broken_file_fails_and_keeps_the_good_one(self):
        host, cid, _ = host_with("Dadi")
        save(host, cid, sound("webm", "-c:a", "libopus"))
        good = member(host, cid, "Aarav")["recording"]["id"]
        save(host, cid, b"\x1aE\xdf\xa3 broken").raise_for_status()
        self.assertEqual(member(host, cid, "Aarav")["status"], "failed")
        self.assertEqual(host.get(f"/api/recordings/{good}/audio").status_code, 200)

    def test_only_audio_is_accepted(self):
        host, cid, _ = host_with("Dadi")
        for data in (b"", b"#EXTM3U\nfile:///C:/secret", b"<html>", b"ffconcat version 1.0"):
            self.assertEqual(save(host, cid, data).status_code, 422)

    def test_who_may_do_what(self):
        host, cid, links = host_with("Dadi")
        dadi, stranger = join(links["Dadi"]), phone()
        save(host, cid, sound("webm", "-c:a", "libopus"))
        url = f"/api/recordings/{member(host, cid, 'Aarav')['recording']['id']}"
        self.assertEqual(dadi.get(f"{url}/audio").status_code, 200)
        self.assertEqual(dadi.delete(url).status_code, 404)
        self.assertEqual(dadi.post(f"{url}/retry").status_code, 404)
        self.assertEqual(stranger.get(f"{url}/audio").status_code, 404)
        self.assertEqual(save(stranger, cid, b"x").status_code, 404)
        self.assertEqual(stranger.post(f"/api/conversations/{cid}/live").status_code, 404)

    def test_boards_are_refused(self):
        host, cid, _ = host_with("Dadi", type="family")
        self.assertEqual(save(host, cid, sound("webm", "-c:a", "libopus")).status_code, 404)
        self.assertEqual(host.post(f"/api/conversations/{cid}/live").status_code, 404)


class FakeSarvam:
    """Answers each piece of sound with one more word, and ends the way Sarvam does."""
    def __init__(self):
        self.out, self.words, self.bytes = asyncio.Queue(), 0, 0

    async def send_realtime_audio_input(self, message):
        self.words += 1
        self.out.put_nowait(SimpleNamespace(event="transcript.partial", utterance_idx=0, text=" ".join(["word"] * self.words)))

    async def send_realtime_end(self, _):
        self.out.put_nowait(SimpleNamespace(event="session.end"))

    async def __aiter__(self):
        while True:
            yield await self.out.get()


@asynccontextmanager
async def fake_connect(_language):
    yield FakeSarvam()


class Live(unittest.TestCase):
    def hear(self, client, cid, state="on", sound=b"\0" * 6400):
        answer = client.post(f"/api/conversations/{cid}/live?state={state}", content=sound)
        answer.raise_for_status()
        return answer.json()

    def test_words_come_back_only_to_the_speaker(self):
        host, cid, links = host_with("Dadi")
        dadi = join(links["Dadi"])
        with patch.object(live, "connect", fake_connect):
            self.hear(host, cid)
            time.sleep(0.2)
            self.assertEqual([e["text"] for e in self.hear(host, cid)["events"]], ["word", "word word"])
            self.assertEqual(self.hear(dadi, cid, sound=b"")["events"], [])
            self.assertEqual(member(dadi, cid, "Aarav")["status"], "recording")
            self.hear(host, cid, "paused", b"")
            self.assertEqual(member(dadi, cid, "Aarav")["status"], "recording")
            self.hear(host, cid, "end", b"")
            self.assertEqual(member(dadi, cid, "Aarav")["status"], "not_recorded")

    def test_a_sarvam_problem_is_reported_but_nothing_breaks(self):
        host, cid, _ = host_with("Dadi")

        def broken(_):
            raise RuntimeError("no key")
        with patch.object(live, "connect", broken):
            self.hear(host, cid)
            time.sleep(0.1)
            self.assertFalse(self.hear(host, cid)["available"])
        self.hear(host, cid, "end", b"")

    def test_limits(self):
        host, cid, _ = host_with("Dadi")
        self.assertEqual(host.post(f"/api/conversations/{cid}/live", content=b"\0" * 700_000).status_code, 413)
        self.assertEqual(host.post(f"/api/conversations/{cid}/live?language=xx").status_code, 422)

    def test_saathi_reads_only_what_the_speaker_sent(self):
        host, cid, links = host_with("Dadi")
        dadi, heard = join(links["Dadi"]), []
        ask = lambda client, conversation=cid, **body: client.post(f"/api/conversations/{conversation}/question", json=body)
        with patch.object(live, "ask", lambda said, asked: heard.append((said, asked)) or "What did you see?"):
            self.assertEqual(ask(dadi, said="We saw the sea", asked=["Who came?"]).json(), {"question": "What did you see?"})
            self.assertEqual(ask(dadi, said=" ").json(), {"question": None})
            self.assertEqual(ask(phone(), said="We saw the sea").status_code, 404)
            board_host, board, _ = host_with("Dadi", type="family")
            self.assertEqual(ask(board_host, board, said="We saw the sea").status_code, 404)
        self.assertEqual(heard, [("We saw the sea", ["Who came?"])])

        def broken(*_):
            raise RuntimeError("busy")
        with patch.object(live, "ask", broken):
            self.assertEqual(ask(host, said="We saw the sea").json(), {"question": None})

    def test_a_question_that_breaks_a_rule_is_not_shown(self):
        said = "In Shimla everything was white with snow"
        good = lambda question, about="snow", asked=(), hurts=False: saathi.usable({"hurts": hurts, "about": about, "question": question}, said, asked)
        self.assertEqual(good("What did you do in the snow?"), "What did you do in the snow?")
        self.assertEqual(good("Who was with you in Shimla?"), "Who was with you in Shimla?")
        self.assertIsNone(good("What did Papa say about the snow?"))
        self.assertIsNone(good("Did you like the tea?", about="tea"))
        self.assertIsNone(good("Tell me more about the snow."))
        self.assertIsNone(good("Was it cold? Who was with you?"))
        self.assertIsNone(good("What did you do when you saw all of that white snow in the morning?"))
        self.assertIsNone(good("What did you do in the snow?", asked=["what did you do in the snow"]))
        self.assertIsNone(good("What did you do in the snow?", hurts=True))
        self.assertIsNone(good(""))


if __name__ == "__main__":
    unittest.main()
