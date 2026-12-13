/**
 * Pure deterministic 3D math, camera framing, and LED choreography helpers
 * for the Neo-Tokio Arcade Three.js stage. Decoupled from WebGL/DOM for unit tests.
 */

import { normalizeAngle, POINTER_ANGLE } from './wheel-math.js';

export const ARCADE_CAMERA_PRESETS = {
  hero: {
    id: 'hero',
    label: 'Ángulo 3D',
    position: [0, 3.22, 7.95],
    target: [0, 1.16, -0.75],
    fov: 52,
  },
  front: {
    id: 'front',
    label: 'Frontal',
    position: [0, 2.35, 7.25],
    target: [0, 1.46, -1.4],
    fov: 51,
  },
  cabinet: {
    id: 'cabinet',
    label: 'Cabina',
    position: [-2.85, 2.6, 7.65],
    target: [0, 1.12, -0.7],
    fov: 52,
  },
};

export const ARCADE_CAMERA_PRESET_LIST = Object.values(ARCADE_CAMERA_PRESETS);

/**
 * Maps a weighted roulette layout and continuous wheelAngle onto a cyclic horizontal
 * ribbon centered at 0.0 (the panoramic screen's central target-lock reticle).
 * Guaranteed 1:1 parity with getWeightedWinnerIndex(wheelAngle, options).
 */
export function computeScreenReelWindow(layout, wheelAngle, visibleSpanRad = Math.PI * 1.18) {
  if (!Array.isArray(layout) || layout.length === 0) {
    return { centerPhase: 0, activeIndex: -1, visibleItems: [] };
  }

  const twoPi = Math.PI * 2;
  const span = Math.max(0.4, Number(visibleSpanRad) || Math.PI * 1.18);
  const centerPhase = normalizeAngle(POINTER_ANGLE - (Number(wheelAngle) || 0));

  let activeIndex = layout.length - 1;
  for (let i = 0; i < layout.length; i++) {
    if (centerPhase >= layout[i].startAngle && centerPhase < layout[i].endAngle) {
      activeIndex = i;
      break;
    }
  }

  const visibleItems = [];
  const halfMargin = 0.62;
  const maxCycles = Math.max(1, Math.ceil((span * halfMargin) / twoPi) + 1);

  for (let cycle = -maxCycles; cycle <= maxCycles; cycle++) {
    const cycleOffset = cycle * twoPi;
    for (let i = 0; i < layout.length; i++) {
      const slice = layout[i];
      // Increasing wheelAngle decreases centerPhase -> cards sweep briskly right-to-left
      const leftRad = centerPhase - (slice.endAngle + cycleOffset);
      const rightRad = centerPhase - (slice.startAngle + cycleOffset);
      const startNorm = leftRad / span;
      const endNorm = rightRad / span;

      if (endNorm < -halfMargin || startNorm > halfMargin) continue;

      const isCenter = cycle === 0 && i === activeIndex;
      visibleItems.push({
        slice,
        index: i,
        cycle,
        startNorm,
        endNorm,
        widthNorm: endNorm - startNorm,
        centerNorm: (startNorm + endNorm) * 0.5,
        isCenter,
      });
    }
  }

  return { centerPhase, activeIndex, visibleItems };
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

/**
 * Converts a Canvas2D clockwise wheel rotation (radians) to Three.js right-handed rotation.z.
 * In Canvas2D +angle rotates clockwise; in Three.js (+Z toward viewer), clockwise is -angle.
 */
export function canvasAngleToThreeZ(canvasAngle) {
  const n = Number(canvasAngle);
  if (!Number.isFinite(n)) return 0;
  return -n;
}

/**
 * Maps a Canvas2D polar angle (0 = 3 o'clock, +PI/2 = 6 o'clock, -PI/2 = 12 o'clock)
 * to local XY coordinates on the Three.js wheel rotor (+X right, +Y up).
 */
export function canvasPolarToThreeXY(theta, radius) {
  const a = Number(theta) || 0;
  const r = Number(radius) || 0;
  return {
    x: Math.cos(a) * r,
    y: -Math.sin(a) * r,
  };
}

/**
 * Transforms a local Three.js rotor point (x, y) by rotation.z = -wheelAngle,
 * returning its rotated world XY offset around the wheel hub.
 */
export function rotateThreeXY(x, y, rotationZ) {
  const c = Math.cos(rotationZ);
  const s = Math.sin(rotationZ);
  return {
    x: x * c - y * s,
    y: x * s + y * c,
  };
}

/**
 * Computes responsive 3D camera pose (position, target, fov) with pointer parallax,
 * anime Ki charge push-in, launch burst punch, and narrow-aspect auto-pullback.
 */
export function computeArcadeCameraPose({
  presetId = 'hero',
  pointerX = 0,
  pointerY = 0,
  chargeLevel = 0,
  spinBurst = 0,
  aspect = 1.25,
} = {}) {
  const preset = ARCADE_CAMERA_PRESETS[presetId] || ARCADE_CAMERA_PRESETS.hero;
  const px = clamp(Number(pointerX) || 0, -1, 1);
  const py = clamp(Number(pointerY) || 0, -1, 1);
  const charge = clamp(Number(chargeLevel) || 0, 0, 1);
  const burst = clamp(Number(spinBurst) || 0, 0, 1);
  const safeAspect = clamp(Number(aspect) || 1.2, 0.55, 2.6);

  // Pull camera back automatically on narrow containers so the 3D octagon + pylons never clip
  const narrowPullback = safeAspect < 1.05 ? (1.05 - safeAspect) * 4.4 : 0;

  const parallaxX = px * 0.72;
  const parallaxY = -py * 0.44;
  const chargePushZ = -charge * 0.62 + burst * 0.48;
  const chargeLiftY = -charge * 0.18 + burst * 0.14;

  return {
    position: [
      preset.position[0] + parallaxX,
      preset.position[1] + parallaxY + chargeLiftY,
      preset.position[2] + narrowPullback + chargePushZ,
    ],
    target: [
      preset.target[0] + px * 0.1,
      preset.target[1] - py * 0.06,
      preset.target[2],
    ],
    fov: clamp(preset.fov - charge * 2.8 + burst * 3.6, 42, 60),
  };
}

/**
 * Deterministic arcade bezel LED bar chase intensity & palette channel.
 */
export function computeLedBarState(
  index,
  total,
  {
    timeSec = 0,
    isSpinning = false,
    isCharging = false,
    chargeLevel = 0,
    isCelebrating = false,
    spinSpeedRatio = 0,
  } = {}
) {
  const n = Math.max(1, total);
  const i = ((index % n) + n) % n;

  if (isCelebrating) {
    const strobe = Math.floor(timeSec * 14) % 2 === i % 2;
    return {
      intensity: strobe ? 1.0 : 0.32,
      channel: strobe ? 'white' : i % 3 === 0 ? 'magenta' : 'cyan',
    };
  }

  if (isCharging) {
    const c = clamp(chargeLevel, 0, 1);
    const fillFrac = i / n;
    const isLit = fillFrac <= c + 0.08;
    const wave = 0.7 + 0.3 * Math.sin(timeSec * 18 + i * 0.6);
    return {
      intensity: isLit ? (c > 0.82 ? 1.0 : 0.85 * wave) : 0.18,
      channel: c > 0.84 ? 'white' : i % 2 === 0 ? 'cyan' : 'magenta',
    };
  }

  const chaseSpeed = isSpinning ? 6.5 + spinSpeedRatio * 18 : 2.8;
  const head = ((timeSec * chaseSpeed) % n + n) % n;
  let dist = Math.abs(i - head);
  dist = Math.min(dist, n - dist);

  const glow = Math.max(0.22, 1 - dist / 4.2);
  const channel = i % 4 === 0 ? 'magenta' : 'cyan';
  return {
    intensity: clamp(glow, 0.22, 1),
    channel,
  };
}
