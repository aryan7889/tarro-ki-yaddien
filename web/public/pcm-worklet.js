/* Turns the microphone's sound into 16 kHz, 16-bit samples for the live words, 100 ms at a time. */
class Pcm extends AudioWorkletProcessor {
  constructor() {
    super();
    this.step = sampleRate / 16000;
    this.sum = 0; this.count = 0; this.next = this.step; this.seen = 0;
    this.out = new Int16Array(1600); this.filled = 0;
  }
  process([input]) {
    for (const v of input[0] ?? []) {
      this.sum += v; this.count++; this.seen++;
      if (this.seen < this.next) continue;
      this.next += this.step;
      this.out[this.filled++] = Math.max(-1, Math.min(1, this.sum / this.count)) * 32767;
      this.sum = 0; this.count = 0;
      if (this.filled === this.out.length) {
        this.port.postMessage(this.out.buffer, [this.out.buffer]);
        this.out = new Int16Array(1600); this.filled = 0;
      }
    }
    return true;
  }
}
registerProcessor('pcm', Pcm);
