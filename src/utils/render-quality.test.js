import test from 'node:test';
import assert from 'node:assert/strict';
import {
  QUALITY_PRESETS,
  THERMAL_STATE,
  FrameBudgetMonitor,
  estimateInitialTier,
  isMobileDevice,
  resolveTier,
  thermalTierCap,
} from './render-quality.js';

test('initial tier from device hints', () => {
  assert.equal(estimateInitialTier({ isSoftwareGl: true }), 0);
  assert.equal(estimateInitialTier({ isMobile: true, cores: 8, deviceMemory: 8 }), 1);
  assert.equal(estimateInitialTier({ gpuName: 'ANGLE (Intel(R) HD Graphics 520)' }), 1);
  assert.equal(estimateInitialTier({ cores: 4, deviceMemory: 8 }), 2);
  assert.equal(estimateInitialTier({ cores: 8, deviceMemory: 4 }), 2);
  assert.equal(estimateInitialTier({ cores: 12, deviceMemory: 16, gpuName: 'NVIDIA GeForce RTX 3060' }), 3);
  assert.equal(estimateInitialTier({}), 3, 'unknown hints default to full quality; the monitor corrects it');
});

test('mobile detection covers iPadOS desktop UA', () => {
  assert.equal(isMobileDevice({ userAgent: 'Mozilla/5.0 (Linux; Android 14)' }), true);
  assert.equal(isMobileDevice({ userAgent: 'Mozilla/5.0 (Macintosh)', platform: 'MacIntel', maxTouchPoints: 5 }), true);
  assert.equal(isMobileDevice({ userAgent: 'Mozilla/5.0 (Macintosh)', platform: 'MacIntel', maxTouchPoints: 0 }), false);
});

test('thermal state caps the tier but never below 1 on a real GPU', () => {
  assert.equal(thermalTierCap(THERMAL_STATE.NOMINAL), 3);
  assert.equal(thermalTierCap(THERMAL_STATE.FAIR), 2);
  assert.equal(thermalTierCap(THERMAL_STATE.SERIOUS), 1);
  assert.equal(resolveTier({ baseTier: 3, thermalState: THERMAL_STATE.CRITICAL }), 1);
  assert.equal(resolveTier({ baseTier: 2, thermalState: THERMAL_STATE.FAIR }), 2);
  assert.equal(resolveTier({ baseTier: 0, thermalState: THERMAL_STATE.NOMINAL }), 0);
});

test('presets get strictly richer with each tier', () => {
  assert.equal(QUALITY_PRESETS[0].post, false);
  assert.ok(QUALITY_PRESETS[1].bloom && !QUALITY_PRESETS[1].reflector);
  assert.ok(QUALITY_PRESETS[2].reflector > 0 && QUALITY_PRESETS[2].smaa);
  assert.ok(QUALITY_PRESETS[3].msaa > 0 && QUALITY_PRESETS[3].reflector > QUALITY_PRESETS[2].reflector);
});

const feed = (monitor, fps, seconds, tier) => {
  let downgrade = false;
  for (let t = 0; t < seconds; t += 1 / fps) downgrade = monitor.sample(1 / fps, tier) || downgrade;
  return downgrade;
};

test('monitor downgrades only after two slow windows past warmup', () => {
  const m = new FrameBudgetMonitor();
  assert.equal(feed(m, 20, 1.4, 3), false, 'warmup frames ignored');
  assert.equal(feed(m, 20, 2.1, 3), false, 'one slow window is not enough');
  assert.equal(feed(m, 20, 2.1, 3), true, 'second slow window triggers');
});

test('monitor stays put when fast, on tier 1, or across long pauses', () => {
  const fast = new FrameBudgetMonitor();
  assert.equal(feed(fast, 60, 10, 3), false);
  const low = new FrameBudgetMonitor();
  assert.equal(feed(low, 10, 10, 1), false);
  const paused = new FrameBudgetMonitor({ warmupSec: 0 });
  assert.equal(paused.sample(3, 3), false);
  assert.equal(paused.windowFrames, 0, 'a 3 s gap is ignored, not averaged in');
});
