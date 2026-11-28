"""Quiet-voice boost for the microphone stream.

The wake-word model and the VAD both score quiet speech lower, so "hey wizard" said in a
soft voice (or from further away) often never crosses their thresholds. This stage raises
quiet speech towards a normal speaking level before detection.

* It only ever boosts (gain >= 1); loud speech passes through unchanged.
* The gain follows a peak-hold envelope of *speech-level* blocks, so near-silence/hiss
  (below ``floor``) never drives the gain up — background noise stays where it was
  relative to speech.
* Gain falls instantly when speech gets louder (no clipping), rises over ~100 ms when it
  gets quieter, and is *held* through silence so a soft speaker is already boosted when
  they start the next "hey wizard". Output is hard-limited to [-1, 1].
"""

from __future__ import annotations

import numpy as np

BLOCK = 512  # 32 ms @ 16 kHz


class QuietBoost:
    def __init__(self, max_gain: float = 4.0, target_rms: float = 0.06, floor: float = 0.004,
                 hold_s: float = 1.5, sample_rate: int = 16_000) -> None:
        self.max_gain = max(1.0, float(max_gain))
        self.target = target_rms
        self.floor = floor
        blocks_per_s = sample_rate / BLOCK
        # peak envelope decays to ~10% over hold_s
        self.decay = 0.1 ** (1 / max(1.0, hold_s * blocks_per_s))
        self.attack_up = 0.25  # per block: ~100 ms to approach a higher gain
        self.env = 0.0
        self.gain = 1.0

    @property
    def enabled(self) -> bool:
        return self.max_gain > 1.0

    def reset(self) -> None:
        self.env = 0.0
        self.gain = 1.0

    def __call__(self, x: np.ndarray) -> np.ndarray:
        """x: float32 mono in [-1, 1]; returns boosted copy (same length)."""
        if not self.enabled or x.size == 0:
            return x
        out = np.empty_like(x)
        for i in range(0, len(x), BLOCK):
            blk = x[i:i + BLOCK]
            rms = float(np.sqrt(np.mean(blk * blk)))
            if rms >= self.floor:  # only speech-level blocks move the envelope up
                self.env = max(rms, self.env * self.decay)
            else:
                self.env *= self.decay
            # silence (or the envelope fading after speech): hold the current gain, so the next soft
            # "hey wizard" starts boosted and pauses never inflate it beyond what speech needed
            if rms < self.floor or self.env < self.floor:
                want = self.gain
            else:
                want = min(self.max_gain, max(1.0, self.target / self.env))
            # never let one block clip badly: cap by the block's own peak
            peak = float(np.max(np.abs(blk))) if blk.size else 0.0
            if peak > 0:
                want = min(want, max(1.0, 0.98 / peak))
            if want < self.gain:
                self.gain = want  # fall instantly
            else:
                self.gain += (want - self.gain) * self.attack_up
            out[i:i + BLOCK] = np.clip(blk * self.gain, -1.0, 1.0)
        return out
