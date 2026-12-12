/**
 * Static same-origin AudioWorkletProcessor for Splendor server-relayed voice capture.
 *
 * Served from `/voice-capture-worklet.js` (instead of an inline Blob URL) for 100%
 * compatibility with Safari (macOS/iOS WebKit), strict CSP, and Android browsers.
 * Transfers raw ArrayBuffers (100% realm-safe, never breaks cross-realm instanceof).
 */
class SplendorMicCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._buf = new Float32Array(1024);
    this._len = 0;
  }

  process(inputs, outputs) {
    const input = inputs[0];
    if (input && input.length > 0) {
      const ch0 = input[0];
      const ch1 = input.length > 1 ? input[1] : null;
      if (ch0 && ch0.length > 0) {
        for (let i = 0; i < ch0.length; i++) {
          // Mix stereo mics cleanly to mono if a second channel exists (handles Android stereo HAL mics)
          const s = ch1 ? (ch0[i] + ch1[i]) * 0.5 : ch0[i];
          this._buf[this._len++] = s;
          if (this._len >= this._buf.length) {
            const out = this._buf;
            this.port.postMessage(out.buffer, [out.buffer]);
            this._buf = new Float32Array(1024);
            this._len = 0;
          }
        }
      }
    }

    // Explicitly zero output buffer so WebKit/Android never marks the node inactive
    const output = outputs[0];
    if (output && output[0]) {
      output[0].fill(0);
    }
    return true;
  }
}

registerProcessor('splendor-mic-capture', SplendorMicCaptureProcessor);
