/**
 * 8-line feedback delay network for the reverb send bus.
 * Classic worklet script so Chrome 83 / WebView 83 can load it with addModule().
 * Hall length is T60: cost stays flat as the tail grows.
 */
const LINE_COUNT = 8;
const DELAY_SECONDS = [0.0297, 0.0371, 0.0411, 0.0473, 0.0539, 0.0611, 0.0683, 0.0761];
const TAP_L = [1, -1, 1, -1, 1, -1, 1, -1];
const TAP_R = [1, 1, -1, -1, 1, 1, -1, -1];
const OUTPUT_SCALE = 0.35;

class FdnProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.delays = DELAY_SECONDS.map((seconds) => Math.max(1, Math.round(seconds * sampleRate)));
    this.buffers = this.delays.map((length) => new Float32Array(length));
    this.writeIndex = new Int32Array(LINE_COUNT);
    this.lp = new Float32Array(LINE_COUNT);
    this.gains = new Float32Array(LINE_COUNT);
    this.feedback = new Float32Array(LINE_COUNT);
    this.t60 = 0;
  }

  static get parameterDescriptors() {
    return [
      { name: 't60', defaultValue: 3, minValue: 0.1, maxValue: 8, automationRate: 'k-rate' },
      {
        name: 'damping',
        defaultValue: 0.32,
        minValue: 0,
        maxValue: 0.95,
        automationRate: 'k-rate',
      },
    ];
  }

  setT60(t60) {
    if (t60 === this.t60) return;
    this.t60 = t60;
    for (let i = 0; i < LINE_COUNT; i++) {
      this.gains[i] = 0.001 ** (DELAY_SECONDS[i] / t60);
    }
  }

  process(inputs, outputs, parameters) {
    const input = inputs[0];
    const output = outputs[0];
    if (!output?.[0]) return true;

    const outL = output[0];
    const outR = output[1] ?? output[0];
    const inL = input?.[0];
    const inR = input?.[1] ?? inL;
    const frames = outL.length;
    const t60 = parameters.t60[0] ?? 3;
    const damping = parameters.damping[0] ?? 0.32;
    this.setT60(Math.max(0.1, t60));
    const dampKeep = damping;
    const dampPass = 1 - damping;

    for (let n = 0; n < frames; n++) {
      const dry = inL ? (inR ? 0.5 * (inL[n] + inR[n]) : inL[n]) : 0;
      let sum = 0;

      for (let i = 0; i < LINE_COUNT; i++) {
        const delayed = this.buffers[i][this.writeIndex[i]];
        const filtered = delayed * dampPass + this.lp[i] * dampKeep;
        this.lp[i] = filtered;
        const gained = filtered * this.gains[i];
        this.feedback[i] = gained;
        sum += gained;
      }

      const house = (2 / LINE_COUNT) * sum;
      let wetL = 0;
      let wetR = 0;

      for (let i = 0; i < LINE_COUNT; i++) {
        const mixed = this.feedback[i] - house;
        this.buffers[i][this.writeIndex[i]] = dry + mixed;
        this.writeIndex[i] = this.writeIndex[i] + 1 === this.delays[i] ? 0 : this.writeIndex[i] + 1;
        wetL += TAP_L[i] * this.feedback[i];
        wetR += TAP_R[i] * this.feedback[i];
      }

      outL[n] = wetL * OUTPUT_SCALE;
      if (outR !== outL) outR[n] = wetR * OUTPUT_SCALE;
    }

    return true;
  }
}

registerProcessor('grooves-fdn', FdnProcessor);
