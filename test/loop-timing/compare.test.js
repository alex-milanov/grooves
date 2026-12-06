'use strict';

/**
 * Measure js-loop-station vs grooves loop timing interaction (jam-station mocha style).
 *
 * Run: pnpm test
 */

const { expect } = require('chai');
const {
  jlsRecord,
  groovesRecord,
  sampleCyclePhases,
  sampleMismatchedPhases,
  maxUiVsBufferMs,
  barQuantize,
  withDurationMismatch,
  ms,
} = require('./models');

const BAR = 60 / 120; // 0.5s at 120bpm 4/4
const CYCLES = 8;

const fmt = (n, dig = 2) => (Number.isFinite(n) ? n.toFixed(dig) : '—');

const printTake = (label, take, rows) => {
  const drift = maxUiVsBufferMs(rows);
  // eslint-disable-next-line no-console
  console.log(
    [
      `  ${label}`,
      `    startLag=${fmt(ms(take.startLag))}ms  leadPad=${fmt(ms(take.leadPad))}ms` +
        `  preRoll=${fmt(ms(take.preRoll))}ms  skip=${fmt(ms(take.latencySkip || 0))}ms`,
      `    alignVsPress=${fmt(take.alignVsPressMs)}ms` +
        (take.padResidualMs != null ? `  padResidual=${fmt(take.padResidualMs)}ms` : ''),
      `    duration=${fmt(take.duration, 4)}s  phaseJoin=${take.phaseJoin}` +
        `  maxUiVsBuffer@${CYCLES}cyc=${fmt(drift)}ms`,
    ].join('\n'),
  );
  return drift;
};

describe('loop timing: js-loop-station vs grooves', () => {
  describe('on-grid punch with capture lag', () => {
    const lags = [0, 0.03, 0.08];

    lags.forEach((captureDelay) => {
      it(`captureDelay=${ms(captureDelay)}ms — pad residual and ${CYCLES}-cycle phase lock`, () => {
        const triggerAt = 10;
        const recordSeconds = BAR * 2;
        const quantize = barQuantize(BAR);

        const jls = jlsRecord({
          triggerAt,
          captureDelay,
          recordSeconds,
          decodeDelay: 0.05,
          quantizeDuration: (raw) => {
            // first-take sample-ish: keep near raw (jls snaps to /4 samples; use identity-ish)
            return raw;
          },
        });
        const grooves = groovesRecord({
          triggerAt,
          origin: triggerAt,
          captureDelay,
          recordSeconds,
          decodeDelay: 0.05,
          latencySkip: 0.012,
          quantizeDuration: quantize,
        });

        const jlsRows = sampleCyclePhases(jls, CYCLES);
        const gRows = sampleCyclePhases(grooves, CYCLES);

        // eslint-disable-next-line no-console
        console.log(`\n[on-grid] captureDelay=${ms(captureDelay)}ms`);
        const jlsDrift = printTake('jls', jls, jlsRows);
        const gDrift = printTake('grooves', grooves, gRows);

        // Both native-loop + matching UI period → no progressive UI↔buffer drift
        expect(jlsDrift).to.be.below(0.05);
        expect(gDrift).to.be.below(0.05);

        // jls: first sample is late by the full capture delay (no pad)
        expect(jls.alignVsPressMs).to.be.closeTo(ms(captureDelay), 0.05);

        // grooves: leadPad cancels startLag so the played slot sits on the press/origin
        expect(grooves.leadPad).to.be.closeTo(captureDelay, 1e-9);
        expect(grooves.alignVsPressMs).to.be.closeTo(ms(captureDelay), 0.05);
        // monitor skip pulls trimmed audio earlier than the pad slot (−skip)
        expect(grooves.padResidualMs).to.be.closeTo(-12, 0.05);
      });
    });
  });

  describe('early-bar punch (origin = prevBar)', () => {
    it('grooves pads missed head + startLag; jls keeps press origin only', () => {
      const barStart = 10;
      const triggerAt = barStart + BAR * 0.05; // 5% into bar
      const captureDelay = 0.04;
      const origin = barStart;

      const jls = jlsRecord({
        triggerAt,
        captureDelay,
        recordSeconds: BAR,
        decodeDelay: 0.02,
      });
      const grooves = groovesRecord({
        triggerAt,
        origin,
        captureDelay,
        recordSeconds: BAR,
        decodeDelay: 0.02,
        latencySkip: 0,
        quantizeDuration: barQuantize(BAR),
      });

      // eslint-disable-next-line no-console
      console.log('\n[early-punch]');
      printTake('jls', jls, sampleCyclePhases(jls, CYCLES));
      printTake('grooves', grooves, sampleCyclePhases(grooves, CYCLES));

      expect(jls.pressOrigin).to.equal(triggerAt);
      expect(grooves.pressOrigin).to.equal(origin);
      expect(grooves.leadPad).to.be.closeTo(triggerAt - origin + captureDelay, 1e-9);
      expect(grooves.padResidualMs).to.be.closeTo(0, 0.05);
    });
  });

  describe('count-in (origin = next bar)', () => {
    it('grooves uses preRoll from capture; jls ignores grid', () => {
      const triggerAt = 10;
      const origin = triggerAt + BAR;
      const captureDelay = 0.05;

      const grooves = groovesRecord({
        triggerAt,
        origin,
        captureDelay,
        recordSeconds: BAR * 2,
        decodeDelay: 0.02,
        latencySkip: 0,
        quantizeDuration: barQuantize(BAR),
      });
      const jls = jlsRecord({
        triggerAt,
        captureDelay,
        recordSeconds: BAR * 2,
        decodeDelay: 0.02,
      });

      // eslint-disable-next-line no-console
      console.log('\n[count-in]');
      printTake('jls', jls, sampleCyclePhases(jls, CYCLES));
      printTake('grooves', grooves, sampleCyclePhases(grooves, CYCLES));

      expect(grooves.preRoll).to.be.closeTo(origin - (triggerAt + captureDelay), 1e-9);
      expect(grooves.leadPad).to.equal(0);
      expect(jls.leadPad).to.equal(0);
      expect(jls.preRoll).to.equal(0);
    });
  });

  describe('progressive drift when UI duration ≠ buffer period', () => {
    it('mismatch makes uiVsBuffer grow across cycles (grooves-style phase join)', () => {
      const triggerAt = 10;
      const take = groovesRecord({
        triggerAt,
        origin: triggerAt,
        captureDelay: 0.03,
        recordSeconds: BAR * 2,
        decodeDelay: 0.02,
        latencySkip: 0,
        quantizeDuration: (raw) => raw, // keep true length
      });
      // UI thinks it's 1% longer (bad quantize / tempo stretch mismatch)
      const mismatched = withDurationMismatch(take, take.duration * 1.01);
      const rows = sampleMismatchedPhases(mismatched, CYCLES);

      // eslint-disable-next-line no-console
      console.log('\n[duration mismatch +1%] uiVsBuffer per cycle:');
      rows.forEach((r) => {
        // eslint-disable-next-line no-console
        console.log(`    cycle ${r.cycle}: ${fmt(r.uiVsBufferMs)}ms`);
      });

      expect(rows[0].uiVsBufferMs).to.be.below(rows[CYCLES - 1].uiVsBufferMs);
      expect(rows[CYCLES - 1].uiVsBufferMs).to.be.above(1);
    });

    it('matched duration keeps uiVsBuffer ~0 across cycles for both models', () => {
      const triggerAt = 10;
      const captureDelay = 0.05;
      const jls = jlsRecord({
        triggerAt,
        captureDelay,
        recordSeconds: BAR * 2,
        decodeDelay: 0.05,
      });
      const grooves = groovesRecord({
        triggerAt,
        origin: triggerAt,
        captureDelay,
        recordSeconds: BAR * 2,
        decodeDelay: 0.05,
        latencySkip: 0.01,
        quantizeDuration: barQuantize(BAR),
      });

      expect(maxUiVsBufferMs(sampleCyclePhases(jls, CYCLES))).to.be.below(0.05);
      expect(maxUiVsBufferMs(sampleCyclePhases(grooves, CYCLES))).to.be.below(0.05);
    });
  });
});
