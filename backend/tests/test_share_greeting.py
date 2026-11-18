"""Tab sharing starts -> Jarvis greets and then listens for the answer without the wake word."""

import asyncio

import pytest

import agent.session as S
from realtime.events import Playback, SessionStart, SessionUpdate


class _Seg:
    in_speech = False

    def __init__(self, *a, **k):
        pass

    def reset(self):
        pass

    def feed(self, f):
        return []


@pytest.fixture
def session(monkeypatch):
    monkeypatch.setattr(S, "synthesize", lambda text: None)  # no TTS network
    monkeypatch.setattr(S, "SpeechSegmenter", _Seg)
    monkeypatch.setattr(type(S.registry), "speech_ready", property(lambda self: True))
    monkeypatch.setattr(type(S.registry), "oww_ready", property(lambda self: False), raising=False)
    S.registry.ready_event.set()
    sent = []

    async def send(e):
        sent.append(e)

    s = S.AgentSession("t", send)

    async def no_audio():
        await asyncio.sleep(3600)

    s._audio_loop = no_audio
    return s, sent


def _says(sent):
    return [e["text"] for e in sent if e.get("type") == "agent.say"]


def _start(sharing: bool, wake: bool = True):
    return SessionStart(type="session.start", cloud_consent=False, wake_word_enabled=wake, screen_sharing=sharing)


async def _settle():
    await asyncio.sleep(0.1)  # spawned tasks + the TTS thread hop


def test_greets_when_sharing_starts_then_records_the_answer(session):
    asyncio.run(_greets_when_sharing_starts(*session))


async def _greets_when_sharing_starts(s, sent):
    await s.handle_event(_start(sharing=False))
    await _settle()
    assert _says(sent) == []
    await s.handle_event(SessionUpdate(type="session.update", screen_sharing=True))
    await _settle()
    assert _says(sent) == [S.settings.share_greeting]
    assert next(e for e in sent if e["type"] == "agent.say")["expects_reply"] is True
    # same share reported again: no second greeting
    await s.handle_event(SessionUpdate(type="session.update", screen_sharing=True))
    await _settle()
    assert len(_says(sent)) == 1
    # greeting finished playing -> recording starts with no wake word, with the longer answer window
    await s.handle_event(Playback(type="playback", playing=True))
    await s.handle_event(Playback(type="playback", playing=False))
    started = [e for e in sent if e["type"] == "recording.started"]
    assert started and started[-1]["followup"] is True and s.mode == "record"
    assert s._record_followup_limit == S.settings.share_greeting_reply_seconds
    await s.close()


def test_greets_on_connect_when_already_sharing_and_after_resharing(session):
    asyncio.run(_greets_on_connect(*session))


async def _greets_on_connect(s, sent):
    await s.handle_event(_start(sharing=True, wake=False))
    await _settle()
    assert _says(sent) == [S.settings.share_greeting]
    # wake word off: the greeting still listens for the answer
    await s.handle_event(Playback(type="playback", playing=False))
    assert s.mode == "record"
    s.mode = "listen"
    await s.handle_event(SessionUpdate(type="session.update", screen_sharing=False))
    await s.handle_event(SessionUpdate(type="session.update", screen_sharing=True))
    await _settle()
    assert len(_says(sent)) == 2
    await s.close()
