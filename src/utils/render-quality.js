/**
 * Adaptive render quality for the 3D arcade stage.
 *
 * Tier 0: software WebGL (SwiftShader, llvmpipe…): plain render, no post FX.
 * Tier 1: phones / weak GPUs: bloom + lens grade only, low pixel ratio.
 * Tier 2: typical laptops: + SMAA, shadows and a reflective floor.
 * Tier 3: desktop GPUs: + MSAA, full pixel ratio and sharper reflections.
 *
 * The starting tier comes from cheap device hints; a frame-time monitor then
 * steps it down if the device can't keep up, and Discord's mobile thermal
 * state caps it while the phone is hot.
 */

export const QUALITY_PRESETS = {
  0: { tier: 0, pixelRatioCap: 1, post: false, bloom: false, lens: false, smaa: false, msaa: 0, reflector: 0, shadows: false },
  1: { tier: 1, pixelRatioCap: 1.25, post: true, bloom: true, lens: true, smaa: false, msaa: 0, reflector: 0, shadows: false },
  2: { tier: 2, pixelRatioCap: 1.5, post: true, bloom: true, lens: true, smaa: true, msaa: 0, reflector: 0.35, shadows: true },
  3: { tier: 3, pixelRatioCap: 2, post: true, bloom: true, lens: true, smaa: false, msaa: 4, reflector: 0.5, shadows: true },
};

export const MAX_TIER = 3;

// Discord THERMAL_STATE_UPDATE values (iOS/Android): -1 unhandled, 0 nominal, 1 fair, 2 serious, 3 critical
export const THERMAL_STATE = { UNHANDLED: -1, NOMINAL: 0, FAIR: 1, SERIOUS: 2, CRITICAL: 3 };

const MOBILE_UA = /Android|iPhone|iPad|iPod|Mobile|Silk|Kindle/i;
const LOW_END_GPU = /Mali-4|Mali-T|Adreno \(TM\) [3-5]\d\d|PowerVR|Intel\(R\) HD Graphics [2-5]\d{2,3}\b|GMA/i;

export function isMobileDevice({ userAgent = '', maxTouchPoints = 0, platform = '' } = {}) {
  if (MOBILE_UA.test(userAgent)) return true;
  // iPadOS reports itself as a Mac with touch
  return /Mac/i.test(platform) && maxTouchPoints > 1;
}

/** Best guess before measuring any frames. */
export function estimateInitialTier({
  isSoftwareGl = false,
  isMobile = false,
  deviceMemory, // GB, undefined when the browser hides it
  cores, // navigator.hardwareConcurrency
  gpuName = '',
} = {}) {
  if (isSoftwareGl) return 0;
  if (isMobile || LOW_END_GPU.test(gpuName)) return 1;
  if ((deviceMemory && deviceMemory <= 4) || (cores && cores <= 4)) return 2;
  return 3;
}

/** Highest tier allowed for a given Discord thermal state. */
export function thermalTierCap(state) {
  if (state === THERMAL_STATE.SERIOUS || state === THERMAL_STATE.CRITICAL) return 1;
  if (state === THERMAL_STATE.FAIR) return 2;
  return MAX_TIER;
}

export function resolveTier({ baseTier, thermalState = THERMAL_STATE.UNHANDLED }) {
  if (baseTier <= 0) return 0; // software GL never climbs
  return Math.max(1, Math.min(baseTier, thermalTierCap(thermalState)));
}

/**
 * Watches frame times and asks for a downgrade when the average frame rate
 * stays under the target for two consecutive windows. Frames right after a
 * (re)start are ignored so shader compilation hitches don't count.
 */
export class FrameBudgetMonitor {
  constructor({ windowSec = 2, warmupSec = 1.5, targetFps = { 1: 24, 2: 40, 3: 45 } } = {}) {
    this.windowSec = windowSec;
    this.warmupSec = warmupSec;
    this.targetFps = targetFps;
    this.reset();
  }

  reset() {
    this.warmup = this.warmupSec;
    this.windowTime = 0;
    this.windowFrames = 0;
    this.slowWindows = 0;
  }

  /**
   * @param {number} dtSec real (unclamped) seconds since the previous frame
   * @param {number} tier current tier
   * @returns {boolean} true when the caller should drop one tier
   */
  sample(dtSec, tier) {
    if (tier <= 1) return false; // nothing cheaper to fall back to except tier 1 itself
    if (!(dtSec > 0) || dtSec > 0.5) return false; // tab switch / paused: not a perf signal
    if (this.warmup > 0) {
      this.warmup -= dtSec;
      return false;
    }
    this.windowTime += dtSec;
    this.windowFrames += 1;
    if (this.windowTime < this.windowSec) return false;

    const fps = this.windowFrames / this.windowTime;
    this.windowTime = 0;
    this.windowFrames = 0;
    this.slowWindows = fps < (this.targetFps[tier] ?? 30) ? this.slowWindows + 1 : 0;
    if (this.slowWindows >= 2) {
      this.reset();
      return true;
    }
    return false;
  }
}
