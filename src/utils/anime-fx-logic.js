/**
 * Pure math and styling helpers for 3D perspective tilt, anime hold-to-charge
 * curves, theme-aware FX palettes, and manga/anime onomatopoeias.
 */

export const ANIME_THEME_PALETTES = {
  imperial: {
    primary: '#f6dc88',
    secondary: '#e26a3b',
    ink: '#1a0c06',
    glow: 'rgba(246, 204, 102, 0.72)',
    speedline: 'rgba(246, 214, 128, 0.75)',
    particleKind: 'embers_gold',
    isLight: false,
  },
  cyber: {
    primary: '#00f5ff',
    secondary: '#ff2a85',
    ink: '#090717',
    glow: 'rgba(0, 245, 255, 0.78)',
    speedline: 'rgba(0, 245, 255, 0.82)',
    particleKind: 'cyber_rain',
    isLight: false,
  },
  sakura: {
    primary: '#d43a6c',
    secondary: '#ffb3c7',
    ink: '#2d121c',
    glow: 'rgba(212, 58, 108, 0.52)',
    speedline: 'rgba(180, 42, 86, 0.48)',
    particleKind: 'sakura_petals',
    isLight: true,
  },
  cosmic: {
    primary: '#b494ff',
    secondary: '#62e6ff',
    ink: '#09071e',
    glow: 'rgba(176, 138, 255, 0.78)',
    speedline: 'rgba(164, 212, 255, 0.72)',
    particleKind: 'starfield',
    isLight: false,
  },
  casino: {
    primary: '#f4d378',
    secondary: '#d63343',
    ink: '#0d1a14',
    glow: 'rgba(244, 211, 120, 0.74)',
    speedline: 'rgba(244, 211, 120, 0.72)',
    particleKind: 'champagne_glint',
    isLight: false,
  },
  abyss: {
    primary: '#4cf3d8',
    secondary: '#26a9ff',
    ink: '#041218',
    glow: 'rgba(76, 243, 216, 0.76)',
    speedline: 'rgba(76, 243, 216, 0.72)',
    particleKind: 'abyss_bubbles',
    isLight: false,
  },
  inferno: {
    primary: '#ff8a24',
    secondary: '#ffe26a',
    ink: '#1a0602',
    glow: 'rgba(255, 118, 28, 0.82)',
    speedline: 'rgba(255, 160, 56, 0.8)',
    particleKind: 'lava_sparks',
    isLight: false,
  },
  candy: {
    primary: '#ff3b8d',
    secondary: '#ffb800',
    ink: '#2b1332',
    glow: 'rgba(255, 59, 141, 0.52)',
    speedline: 'rgba(255, 76, 146, 0.46)',
    particleKind: 'candy_stars',
    isLight: true,
  },
};

const PHASE_ONOMATOPOEIAS = {
  charge: [
    { text: 'ゴゴゴ', subtext: 'CARGA' },
    { text: 'ドドド', subtext: 'KI' },
    { text: 'ビビビッ!', subtext: 'ENERGÍA' },
    { text: 'グォォォ', subtext: 'PODER' },
    { text: 'バチバチ!', subtext: 'CHISPA' },
  ],
  overdrive: [
    { text: '限界突破!!', subtext: '¡MAX OVERDRIVE!' },
    { text: 'ゴゴゴゴ!!', subtext: '¡100% PODER!' },
    { text: 'ドドドド!!', subtext: '¡SUELTA YA!' },
  ],
  launch: [
    { text: 'ドン!!', subtext: '¡IMPACTO!' },
    { text: 'ズバッ!!', subtext: '¡DESPEGUE!' },
    { text: 'バァン!!', subtext: '¡A GIRAR!' },
    { text: 'ギュイン!!', subtext: '¡TURBO!' },
  ],
  suspense: [
    { text: 'ドキドキ...', subtext: '' },
    { text: 'ゴゴゴ...', subtext: '' },
    { text: 'ジリリ...', subtext: '' },
    { text: 'カチッ...', subtext: '' },
  ],
  victory: [
    { text: 'ドーン!!', subtext: '¡DESTINO!' },
    { text: 'ババン!!', subtext: '¡VICTORIA!' },
    { text: 'キラッ★', subtext: '¡ELEGIDO!' },
  ],
};

export function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

export function getAnimeThemePalette(themeId) {
  return ANIME_THEME_PALETTES[themeId] || ANIME_THEME_PALETTES.imperial;
}

/**
 * Computes normalized anime charge level (0..1) from button/key hold duration.
 * Brief taps (< 70ms) stay at 0 so normal clicks remain instant and snappy.
 */
export function computeChargeLevel(heldMs, maxHoldMs = 1500) {
  const safeHeld = Math.max(0, Number(heldMs) || 0);
  const safeMax = Math.max(250, Number(maxHoldMs) || 1500);
  if (safeHeld <= 70) return 0;
  const linear = clamp((safeHeld - 70) / (safeMax - 70), 0, 1);
  // Slight exponential acceleration so the final overdrive surge feels dramatic
  return clamp(Math.pow(linear, 0.88), 0, 1);
}

/**
 * Classifies charge level into expressive anime power tiers.
 */
export function getChargeTier(level) {
  const c = clamp(Number(level) || 0, 0, 1);
  if (c < 0.05) {
    return {
      tier: 0,
      label: '',
      colorRole: 'idle',
      shakePx: 0,
      speedlineAlpha: 0,
      boostFactor: 0,
    };
  }
  if (c < 0.42) {
    return {
      tier: 1,
      label: 'CARGANDO KI',
      colorRole: 'accent',
      shakePx: 1.5,
      speedlineAlpha: 0.3,
      boostFactor: 0.28,
    };
  }
  if (c < 0.86) {
    return {
      tier: 2,
      label: '¡PODER AL LÍMITE!',
      colorRole: 'bright',
      shakePx: 3.4,
      speedlineAlpha: 0.62,
      boostFactor: 0.68,
    };
  }
  return {
    tier: 3,
    label: '¡MÁXIMO OVERDRIVE!',
    colorRole: 'overdrive',
    shakePx: 5.8,
    speedlineAlpha: 0.92,
    boostFactor: 1,
  };
}

/**
 * Selects a styled anime/manga onomatopoeia callout for a given phase & theme.
 */
export function pickAnimeOnomatopoeia(phase, themeId = 'imperial', index = 0) {
  const pool = PHASE_ONOMATOPOEIAS[phase] || PHASE_ONOMATOPOEIAS.launch;
  const safeIndex = Math.abs(Math.floor(Number(index) || 0)) % pool.length;
  const entry = pool[safeIndex];
  const palette = getAnimeThemePalette(themeId);

  const isMajor = phase === 'launch' || phase === 'victory' || phase === 'overdrive';
  const tiltPattern = [-11, 9, -7, 12, -5];
  const rotationDeg = tiltPattern[safeIndex % tiltPattern.length];

  return {
    text: entry.text,
    subtext: entry.subtext,
    scale: phase === 'victory' ? 1.32 : isMajor ? 1.18 : phase === 'suspense' ? 0.86 : 1.0,
    rotationDeg,
    primaryColor: phase === 'overdrive' || phase === 'launch' ? palette.secondary : palette.primary,
    secondaryColor: palette.primary,
    strokeColor: palette.ink,
    glowColor: palette.glow,
    isLight: palette.isLight,
  };
}

/**
 * Computes physical 3D perspective tilt, opposite-depth backdrop parallax, and
 * canvas drum extrusion vector from normalized pointer + charge/launch impulse.
 */
export function compute3DTilt(normX = 0, normY = 0, chargeLevel = 0, spinBurst = 0) {
  const nx = clamp(Number(normX) || 0, -1, 1);
  const ny = clamp(Number(normY) || 0, -1, 1);
  const charge = clamp(Number(chargeLevel) || 0, 0, 1);
  const burst = clamp(Number(spinBurst) || 0, 0, 1);

  // Coils back in X during anime charge, snaps forward on launch impulse
  const rotateY = clamp(nx * 12, -14, 14);
  const rotateX = clamp(-ny * 10 + charge * 13 - burst * 11, -18, 22);
  const scale = clamp(1 - charge * 0.036 + burst * 0.042, 0.92, 1.08);

  // Opposite-depth parallax on stage backdrop for true 3D room illusion
  const bgShiftX = Number((-nx * 16).toFixed(2));
  const bgShiftY = Number((-ny * 12 - charge * 6).toFixed(2));

  // 3D drum thickness extrusion direction on the 2D canvas
  const extrudeX = Number(clamp(-rotateY * 0.54, -10, 10).toFixed(2));
  const extrudeY = Number(clamp(13.5 + rotateX * 0.4, 5, 22).toFixed(2));

  return {
    rotateX: Number(rotateX.toFixed(2)),
    rotateY: Number(rotateY.toFixed(2)),
    scale: Number(scale.toFixed(4)),
    bgShiftX,
    bgShiftY,
    extrudeX,
    extrudeY,
  };
}
