/*
 * AudioWorklet: converts microphone audio (any device sample rate) to
 * 16 kHz mono signed 16-bit PCM in 1280-sample (80 ms) frames for the backend.
 * Uses a box-filter anti-aliasing + linear interpolation resampler, which is
 * plenty for speech recognition and wake-word detection.
 */
const TARGET_RATE = 16000;
const FRAME = 1280;

class PcmRecorder extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ratio = sampleRate / TARGET_RATE; // `sampleRate` is a worklet global
    this.pos = 0; // fractional read position into `this.src`
    this.src = new Float32Array(0);
    this.out = new Int16Array(FRAME);
    this.outLen = 0;
    this.levelAcc = 0;
    this.levelN = 0;
    this.enabled = true;
    this.port.onmessage = (e) => {
      if (e.data && e.data.type === "enable") this.enabled = !!e.data.value;
    };
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || input.length === 0 || !input[0]) return true;
    const ch0 = input[0];
    const n = ch0.length;
    // mix down to mono
    const mono = new Float32Array(n);
    for (let c = 0; c < input.length; c++) {
      const ch = input[c];
      for (let i = 0; i < n; i++) mono[i] += ch[i] / input.length;
    }
    // level meter (RMS), posted ~every 50 ms
    for (let i = 0; i < n; i++) this.levelAcc += mono[i] * mono[i];
    this.levelN += n;
    if (this.levelN >= sampleRate / 20) {
      this.port.postMessage({ type: "level", rms: Math.sqrt(this.levelAcc / this.levelN) });
      this.levelAcc = 0;
      this.levelN = 0;
    }
    if (!this.enabled) return true;

    // append to source buffer
    const merged = new Float32Array(this.src.length + n);
    merged.set(this.src);
    merged.set(mono, this.src.length);
    this.src = merged;

    const r = this.ratio;
    const half = Math.max(0, Math.floor(r / 2));
    while (this.pos + r + 1 < this.src.length) {
      const i = Math.floor(this.pos);
      const frac = this.pos - i;
      let s;
      if (r > 1.5) {
        // box filter around the sample to reduce aliasing
        let acc = 0;
        let cnt = 0;
        for (let k = Math.max(0, i - half); k <= Math.min(this.src.length - 1, i + half); k++) {
          acc += this.src[k];
          cnt++;
        }
        s = acc / cnt;
      } else {
        s = this.src[i] * (1 - frac) + this.src[i + 1] * frac;
      }
      const v = Math.max(-1, Math.min(1, s));
      this.out[this.outLen++] = v < 0 ? v * 0x8000 : v * 0x7fff;
      if (this.outLen === FRAME) {
        const buf = this.out.buffer.slice(0);
        this.port.postMessage({ type: "pcm", buffer: buf }, [buf]);
        this.outLen = 0;
      }
      this.pos += r;
    }
    // drop consumed samples, keep a small tail for the filter window
    const consumed = Math.max(0, Math.floor(this.pos) - half - 1);
    if (consumed > 0) {
      this.src = this.src.slice(consumed);
      this.pos -= consumed;
    }
    return true;
  }
}

registerProcessor("pcm-recorder", PcmRecorder);
