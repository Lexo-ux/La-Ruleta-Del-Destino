/**
 * Pure deterministic math and game-rule helpers for La Ruleta Del Destino.
 * Decoupled from DOM and Canvas so every rule can be fast unit-tested.
 */

export const POINTER_ANGLE = -Math.PI / 2; // 12 o'clock (top)
export const MAX_OPTIONS = 200;
export const MAX_LABEL = 80;
export const MIN_WEIGHT = 1;
export const MAX_WEIGHT = 10;

export const GAME_MODES = {
  classic: {
    id: 'classic',
    label: 'Clásico',
    description: 'Giro estándar con eliminación opcional.',
  },
  royale: {
    id: 'royale',
    label: 'Último en pie',
    description: 'Elimina opciones hasta coronar un Gran Campeón.',
  },
  dramatic: {
    id: 'dramatic',
    label: 'Dramático',
    description: 'Suspenso extendido con latido final y desaceleración épica.',
  },
};

export function normalizeAngle(rad) {
  const twoPi = Math.PI * 2;
  return ((rad % twoPi) + twoPi) % twoPi;
}

export function clampWeight(raw) {
  const n = Math.round(Number(raw));
  if (!Number.isFinite(n)) return MIN_WEIGHT;
  return Math.max(MIN_WEIGHT, Math.min(MAX_WEIGHT, n));
}

export function normalizeOption(item) {
  if (typeof item === 'string') {
    const label = item.trim().slice(0, MAX_LABEL);
    return label ? { label, weight: 1 } : null;
  }
  if (item && typeof item === 'object' && typeof item.label === 'string') {
    const label = item.label.trim().slice(0, MAX_LABEL);
    if (!label) return null;
    return { label, weight: clampWeight(item.weight ?? 1) };
  }
  return null;
}

export function normalizeOptions(list) {
  if (!Array.isArray(list)) return [];
  const result = [];
  for (const item of list) {
    const clean = normalizeOption(item);
    if (clean) {
      result.push(clean);
      if (result.length >= MAX_OPTIONS) break;
    }
  }
  return result;
}

export function getTotalWeight(options) {
  let sum = 0;
  for (const opt of options) {
    sum += clampWeight(opt?.weight ?? 1);
  }
  return sum;
}

/**
 * Computes weighted angular spans [0 .. 2*PI] for each option.
 */
export function computeSliceLayout(options) {
  const clean = normalizeOptions(options);
  if (clean.length === 0) return [];
  const totalWeight = getTotalWeight(clean);
  const twoPi = Math.PI * 2;
  let cursor = 0;

  return clean.map((opt, index) => {
    const share = opt.weight / totalWeight;
    const arc = share * twoPi;
    const startAngle = cursor;
    const endAngle = index === clean.length - 1 ? twoPi : cursor + arc;
    cursor = endAngle;
    return {
      index,
      label: opt.label,
      weight: opt.weight,
      probability: share * 100,
      startAngle,
      endAngle,
      arc: endAngle - startAngle,
      midAngle: startAngle + (endAngle - startAngle) / 2,
    };
  });
}

/**
 * Computes exact winner index under the top pointer (-PI/2) for a weighted wheel at `angle`.
 */
export function getWeightedWinnerIndex(angle, options) {
  const layout = computeSliceLayout(options);
  if (layout.length === 0) return -1;
  const relative = normalizeAngle(POINTER_ANGLE - angle);

  for (let i = 0; i < layout.length; i++) {
    if (relative >= layout[i].startAngle && relative < layout[i].endAngle) {
      return i;
    }
  }
  return layout.length - 1;
}

/**
 * Picks a weighted winner and computes the exact forward targetRotation so the
 * pointer lands safely inside the winning slice interior.
 */
export function pickWeightedSpinTarget(
  currentAngle,
  options,
  { dramatic = false, randomUnit = Math.random } = {}
) {
  const layout = computeSliceLayout(options);
  if (layout.length < 2) return null;

  const totalWeight = layout.reduce((acc, s) => acc + s.weight, 0);
  let pick = randomUnit() * totalWeight;
  let chosen = layout[layout.length - 1];

  for (const slice of layout) {
    pick -= slice.weight;
    if (pick < 0) {
      chosen = slice;
      break;
    }
  }

  // Keep landing comfortably inside the slice away from peg boundaries
  const intraFraction = 0.14 + randomUnit() * 0.72;
  const targetOffsetInWheel = chosen.startAngle + chosen.arc * intraFraction;
  const desiredMod = normalizeAngle(POINTER_ANGLE - targetOffsetInWheel);
  const currentMod = normalizeAngle(currentAngle);
  const forwardDiff = normalizeAngle(desiredMod - currentMod);

  const extraTurns = dramatic
    ? 9 + Math.floor(randomUnit() * 4)
    : 6 + Math.floor(randomUnit() * 4);
  const targetRotation = currentAngle + extraTurns * Math.PI * 2 + forwardDiff;
  const duration = dramatic
    ? 7000 + Math.floor(randomUnit() * 1100)
    : 4600 + Math.floor(randomUnit() * 900);

  const verifiedIndex = getWeightedWinnerIndex(targetRotation, options);
  const finalSlice = layout[verifiedIndex] || chosen;

  return {
    startRotation: currentAngle,
    targetRotation,
    duration,
    dramatic: Boolean(dramatic),
    winnerIndex: finalSlice.index,
    winnerLabel: finalSlice.label,
    winnerWeight: finalSlice.weight,
    winnerProbability: finalSlice.probability,
  };
}

export function formatProbability(probability) {
  if (!Number.isFinite(probability)) return '0%';
  if (probability >= 10 || Math.abs(probability - Math.round(probability)) < 0.05) {
    return `${Math.round(probability)}%`;
  }
  return `${probability.toFixed(1)}%`;
}

/**
 * Parses bulk textarea lines. Supports optional weight syntax at end of line:
 * "Nitro *3" or "Nitro x3" or "Nitro (x3)" -> { label: "Nitro", weight: 3 }.
 */
export function parseBulkOptions(text) {
  if (typeof text !== 'string') return [];
  const lines = text.split(/\r?\n/);
  const result = [];

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    let label = trimmed;
    let weight = 1;

    const match = trimmed.match(/^(.*?)\s*(?:\(\s*)?(?:\*|x|×)\s*(\d{1,2})\s*\)?$/i);
    if (match && match[1].trim()) {
      label = match[1].trim();
      weight = clampWeight(match[2]);
    }

    const clean = normalizeOption({ label, weight });
    if (clean) {
      result.push(clean);
      if (result.length >= MAX_OPTIONS) break;
    }
  }
  return result;
}

export function serializeBulkOptions(options) {
  return normalizeOptions(options)
    .map((opt) => (opt.weight > 1 ? `${opt.label} *${opt.weight}` : opt.label))
    .join('\n');
}

export function computeSessionStats(history) {
  if (!Array.isArray(history) || history.length === 0) {
    return { totalSpins: 0, leaderboard: [] };
  }
  const counts = new Map();
  for (const entry of history) {
    if (!entry || typeof entry.label !== 'string') continue;
    const prev = counts.get(entry.label) || {
      label: entry.label,
      color: entry.color || '#d4a843',
      wins: 0,
    };
    prev.wins += 1;
    counts.set(entry.label, prev);
  }
  const leaderboard = Array.from(counts.values())
    .sort((a, b) => b.wins - a.wins || a.label.localeCompare(b.label))
    .slice(0, 6);

  return {
    totalSpins: history.length,
    leaderboard,
  };
}

export function formatDiscordResult({ label, probability, isChampion = false, mode = 'classic' }) {
  const probText =
    typeof probability === 'number' && Number.isFinite(probability)
      ? ` · Probabilidad: **${formatProbability(probability)}**`
      : '';
  if (isChampion) {
    return `👑 **LA RULETA DEL DESTINO — GRAN CAMPEÓN**\nÚltimo en pie: **${label}** 🏆`;
  }
  const modeTag = mode === 'dramatic' ? ' *(Giro Dramático)*' : '';
  return `🎯 **La Ruleta Del Destino**${modeTag} ha elegido:\n> **${label}**${probText}`;
}

export function easeSpinProgress(t, dramatic = false) {
  const clamped = Math.max(0, Math.min(1, t));
  if (dramatic) {
    // Extra long, suspenseful deceleration curve
    return 1 - Math.pow(1 - clamped, 5.2);
  }
  return 1 - Math.pow(1 - clamped, 4.3);
}
