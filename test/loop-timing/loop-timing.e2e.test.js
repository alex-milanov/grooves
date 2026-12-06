/**
 * Web Audio loop-timing measurement (jam-station Playwright style).
 * Solo / hot overdub / two slots side by side.
 */

const { test, expect } = require('@playwright/test');

test.describe('loop timing Web Audio harness', () => {
  test('solo, hot overdub, and two slots side by side', async ({ page }) => {
    test.setTimeout(180_000);
    await page.goto('/harness.html');
    await page.waitForFunction(() => typeof window.__runLoopTimingHarness === 'function');

    const report = await page.evaluate(async () => window.__runLoopTimingHarness());

    // eslint-disable-next-line no-console
    console.log('\n[web-audio harness]\n' + JSON.stringify(report, null, 2));

    expect(report.solo?.length).toBeGreaterThan(0);
    expect(report.overdub?.length).toBeGreaterThan(0);
    expect(report.sideBySide?.length).toBeGreaterThan(0);

    for (const c of report.overdub) {
      expect(c.sameCycle).toBe(true);
      expect(c.triggerPhase).toBeGreaterThan(0);
      expect(c.triggerPhase).toBeLessThan(c.cycleEdge);
      expect(c.originMode).toBe('same-cycle');
    }

    for (const c of report.sideBySide) {
      expect(c.suite).toBe('side-by-side');
      // Hit record late-but-hot: still this cycle, not next bar.
      expect(c.sameCycle).toBe(true);
      expect(c.originMode).toBe('same-cycle');
      expect(c.triggerPhase).toBeGreaterThan(0.02);
      expect(c.triggerPhase).toBeLessThan(c.cycleEdge);
      if (c.applyLeadPad) {
        // Missed head of same cycle (trigger − origin) is in the pad.
        expect(c.leadPadMs).toBeGreaterThan(c.triggerPhase * c.cycleDurationMs * 0.5);
      }

      expect(c.slot1PeakCount).toBe(c.markerCount);
      expect(c.slot2PeakCount).toBeGreaterThan(0);
      expect(c.cycleReports.length).toBe(c.cycles);
      expect(c.meanOffsetCycle0Ms).not.toBeNull();
      expect(c.meanOffsetLastCycleMs).not.toBeNull();
      expect(c.driftAcrossCyclesMs).not.toBeNull();

      // Side-by-side: offset should be roughly constant (skew), not grow each cycle.
      expect(Math.abs(c.driftAcrossCyclesMs)).toBeLessThan(5);

      expect(c.performMode).toBe('hear-markers');

      // eslint-disable-next-line no-console
      console.log(
        `[sxs] ${c.label}: punch@${(c.triggerPhase * 100).toFixed(1)}%` +
          ` hearDelay=${c.hearDelayMs}ms leadPad=${c.leadPadMs}ms` +
          ` offset c0=${c.meanOffsetCycle0Ms}ms` +
          ` c${c.cycles - 1}=${c.meanOffsetLastCycleMs}ms` +
          ` drift=${c.driftAcrossCyclesMs}ms`,
      );
    }

    const compensated = report.sideBySide.filter((c) => c.applyLeadPad && c.applyLatencySkip);
    expect(compensated.length).toBeGreaterThan(0);
    for (const c of compensated) {
      // Late start is padded; hear-lag is skipped — leftover should be capture-block skew, not a full beat.
      expect(c.leadPadMs).toBeGreaterThan(0);
      expect(c.latencySkipMs).toBe(c.hearDelayMs);
      expect(Math.abs(c.meanOffsetCycle0Ms)).toBeLessThan(c.spBlockMs);
    }
  });
});
