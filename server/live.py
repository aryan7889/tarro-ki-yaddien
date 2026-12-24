"""Words on screen while someone speaks. Sound goes phone -> this server -> Sarvam, so the key never leaves the server.
These words are only for the speaker to see. Postcards use the transcript of the saved recording."""
import asyncio
import base64
import os
import time
from pathlib import Path

from dotenv import load_dotenv
from sarvamai import AsyncSarvamAI
from sarvamai.types import RealtimeAudioInput, RealtimeEnd

ROOT = Path(__file__).resolve().parent.parent
MODEL = "saaras:v4"
CHUNK = 3200           # 100 ms of 16 kHz, 16-bit, mono
IDLE_SECONDS = 20      # after a pause the connection is closed; speaking again opens a new one
PRESENT_SECONDS = 12   # how long someone counts as recording after the last sign of life

# Codes of Sarvam's realtime page. "auto" detects the language.
LANGUAGES = {"auto", *(f"{code}-IN" for code in (
    "en hi bn kn ml mr or pa ta te gu as ur ne kok ks sd sa sat mni brx mai doi").split())}


def api_key():
    for folder in (ROOT, ROOT / "engine"):
        load_dotenv(folder / ".env")
        key = os.environ.get("SARVAM_API_KEY", "").strip()
        if key and key != "your_key_here":
            return key
        os.environ.pop("SARVAM_API_KEY", None)
    return None


def connect(language):
    key = api_key()
    if not key:
        raise RuntimeError("SARVAM_API_KEY is missing")
    return AsyncSarvamAI(api_subscription_key=key).speech_to_text_realtime_streaming.connect(
        language_code=language, model=MODEL, stream_type="fast", encoding="linear16", sample_rate="16000")


class Listener:
    """One connection to Sarvam."""

    def __init__(self, language, name):
        self.name, self.events, self.failed = name, [], False
        self._sound = asyncio.Queue()
        self._task = asyncio.create_task(self._run(language))

    @property
    def done(self):
        return self._task.done()

    def hear(self, pcm):
        self._sound.put_nowait(pcm)

    def finish(self):
        self._sound.put_nowait(None)

    def take(self):
        events, self.events = self.events, []
        return events

    async def _run(self, language):
        try:
            async with connect(language) as socket:
                reader = asyncio.create_task(self._read(socket))
                try:
                    await self._send(socket, reader)
                    await asyncio.wait_for(reader, 3)
                except asyncio.TimeoutError:
                    pass
                finally:
                    reader.cancel()
        except Exception as error:
            # Never print the error itself: Sarvam's carries the request headers, and the key is one of them.
            print(f"live words stopped: {type(error).__name__} {getattr(error, 'status_code', '') or ''}")
            self.failed = True

    async def _send(self, socket, reader):
        while not reader.done():
            try:
                pcm = await asyncio.wait_for(self._sound.get(), IDLE_SECONDS)
            except asyncio.TimeoutError:
                pcm = None
            if pcm is None:
                await socket.send_realtime_end(RealtimeEnd())
                return
            for i in range(0, len(pcm), CHUNK):
                await socket.send_realtime_audio_input(
                    RealtimeAudioInput(audio=base64.b64encode(pcm[i:i + CHUNK]).decode()))

    async def _read(self, socket):
        async for message in socket:
            event = getattr(message, "event", None)
            if event in ("transcript.partial", "transcript.final"):
                self.events.append({"id": f"{self.name}-{message.utterance_idx}", "text": message.text,
                                    "final": event == "transcript.final"})
            elif event == "error" and message.is_fatal:
                raise RuntimeError(message.code)
            elif event == "session.end":
                return


_listeners: dict[str, Listener] = {}
_present: dict[str, float] = {}
_count = 0


def is_recording(member_id):
    return time.monotonic() - _present.get(member_id, -PRESENT_SECONDS) < PRESENT_SECONDS


def hear(member_id, language, pcm, end):
    """Takes the next piece of sound and gives back what was understood since the last one."""
    global _count
    listener = _listeners.get(member_id)
    if end:
        _present.pop(member_id, None)
    else:
        _present[member_id] = time.monotonic()
        if pcm and (listener is None or (listener.done and not listener.failed)):
            _count += 1
            listener = _listeners[member_id] = Listener(language, str(_count))
    if listener is None:
        return {"events": [], "available": True}
    if end:
        listener.finish()
        _listeners.pop(member_id, None)
    elif pcm and not listener.done:
        listener.hear(pcm)
    return {"events": listener.take(), "available": not listener.failed}


def rest(member_id):
    """A pause: close the connection but stay present."""
    listener = _listeners.pop(member_id, None)
    if listener:
        listener.finish()
