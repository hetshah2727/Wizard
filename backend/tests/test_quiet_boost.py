import numpy as np

from audio.agc import QuietBoost
from audio.wake_word import match_wake_phrase
from config import settings

SR = 16_000


def _tone(rms: float, seconds: float, hz: float = 220.0) -> np.ndarray:
    t = np.arange(int(SR * seconds)) / SR
    return (np.sin(2 * np.pi * hz * t) * rms * np.sqrt(2)).astype(np.float32)


def _rms(x: np.ndarray) -> float:
    return float(np.sqrt(np.mean(x * x)))


def test_quiet_speech_is_raised_quickly():
    b = QuietBoost(max_gain=4.0)
    quiet = _tone(0.015, 0.8)  # ~-36 dBFS: a soft "hey wizard"
    out = b(quiet)
    # within ~200 ms the level is well up, and it ends near the full 4x boost
    assert _rms(out[int(0.2 * SR):int(0.3 * SR)]) > 0.015 * 2.5
    assert _rms(out[-SR // 10:]) > 0.015 * 3.5


def test_loud_speech_is_unchanged_and_never_clips():
    b = QuietBoost(max_gain=4.0)
    loud = _tone(0.2, 0.5)
    out = b(loud)
    assert np.allclose(out, loud)
    # after a quiet passage (gain high) a sudden loud word must not clip
    b2 = QuietBoost(max_gain=4.0)
    b2(_tone(0.015, 1.0))
    burst = b2(_tone(0.3, 0.2))
    assert np.max(np.abs(burst)) <= 0.99


def test_hiss_does_not_drive_gain_and_gain_is_held_through_silence():
    b = QuietBoost(max_gain=4.0)
    hiss = (np.random.default_rng(0).normal(0, 0.001, SR)).astype(np.float32)
    assert np.allclose(b(hiss), hiss)  # below the floor: nothing changes
    b(_tone(0.015, 1.0))
    g = b.gain
    b(np.zeros(SR // 2, np.float32))
    assert b.gain == g  # the next soft "hey wizard" starts already boosted


def test_disabled_when_max_gain_is_one():
    b = QuietBoost(max_gain=1.0)
    x = _tone(0.01, 0.2)
    assert not b.enabled and b(x) is x


def test_transcript_engine_accepts_hey_jarvis():
    phrases = [settings.wake_phrase] + ["hey jarvis", "hi jarvis", "hey jervis"]
    m = match_wake_phrase("Hey Jarvis, circle the login button.", phrases)
    assert m and m.phrase == "hey jarvis" and m.remainder.startswith("circle the login button")
    assert match_wake_phrase("hey jervis", phrases)
    assert match_wake_phrase("please circle the login button", phrases) is None


def test_transcript_engine_accepts_hey_wizard():
    # the default phrase and how Whisper tends to hear it, said in one breath with the command
    for heard in ("Hey Wizard, circle the login button.", "Hey wizards circle the login button",
                  "Okay wizard, circle the login button."):
        m = match_wake_phrase(heard, settings.wake_phrases)
        assert m, heard
        assert m.remainder.lower().startswith("circle the login button")


def test_old_name_no_longer_wakes():
    assert match_wake_phrase("Hey Jarvis, circle the login button.", settings.wake_phrases) is None


def test_ordinary_speech_about_a_wizard_does_not_wake():
    # "wizard" is a common UI word; only "hey/hi/okay wizard" addresses the agent
    for said in ("The wizard on this page looks wrong", "This wizard step is broken",
                 "Show the wizard dialog", "A wizard appears here", "Open the setup wizard"):
        assert match_wake_phrase(said, settings.wake_phrases) is None, said
