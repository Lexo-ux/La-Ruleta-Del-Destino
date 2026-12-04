/**
 * Pure room logic for the shared wheel. Used by the Vercel function
 * (`api/room.js`) and by the Vite dev middleware, so both behave the same.
 */

const POINTER_ANGLE = -Math.PI / 2;

export const DEFAULT_OPTIONS = ['Opción 1', 'Opción 2', 'Opción 3', 'Opción 4'];

const MAX_OPTIONS = 200;
const MAX_LABEL = 80;

const SLICE_COLORS = [
  '#8e2426', // Royal Crimson
  '#1f4e79', // Knight Sapphire
  '#d4a238', // Burnished Gold
  '#275d38', // Sherwood Emerald
  '#5d346b', // Imperial Plum
  '#b55422', // Copper Amber
  '#d9c398', // Aged Parchment
  '#1f6363', // Verdigris Teal
  '#6b3b24', // Chestnut Oak
  '#9e7b22', // Antique Brass
];

function normalizeAngle(rad) {
  const twoPi = Math.PI * 2;
  return ((rad % twoPi) + twoPi) % twoPi;
}

function getSliceColor(index, total) {
  const len = SLICE_COLORS.length;
  if (total > 2 && index === total - 1 && index % len === 0) {
    return SLICE_COLORS[4];
  }
  return SLICE_COLORS[index % len];
}

function getWinnerIndex(angle, count) {
  if (!count || count <= 0) return -1;
  const sliceArc = (Math.PI * 2) / count;
  const relative = normalizeAngle(POINTER_ANGLE - angle);
  return Math.floor(relative / sliceArc) % count;
}

function randomUnit() {
  const arr = new Uint32Array(1);
  globalThis.crypto.getRandomValues(arr);
  return arr[0] / 4294967296;
}

function sanitizeOptions(list) {
  if (!Array.isArray(list)) return null;
  return list
    .filter((item) => typeof item === 'string')
    .map((item) => item.trim().slice(0, MAX_LABEL))
    .filter(Boolean)
    .slice(0, MAX_OPTIONS);
}

export function createRoom() {
  return {
    version: 1,
    seeded: false,
    options: [...DEFAULT_OPTIONS],
    removeWinner: false,
    history: [],
    rotation: 0,
    spin: null,
  };
}

/**
 * Applies the end of a finished spin (history, elimination, final angle).
 * Returns true when the room changed.
 */
export function finalizeSpinIfDone(room, now) {
  const spin = room.spin;
  if (!spin || now < spin.startedAt + spin.duration) return false;

  room.rotation = normalizeAngle(spin.targetRotation);
  room.history.unshift({
    label: spin.winner.label,
    color: spin.winner.color,
    at: spin.startedAt + spin.duration,
  });
  room.history = room.history.slice(0, 5);

  if (
    room.removeWinner &&
    spin.winner.index >= 0 &&
    spin.winner.index < room.options.length &&
    room.options[spin.winner.index] === spin.winner.label
  ) {
    room.options.splice(spin.winner.index, 1);
  }

  room.spin = null;
  return true;
}

function startSpin(room, now) {
  const count = room.options.length;
  if (count < 2) return false;

  const sliceArc = (Math.PI * 2) / count;
  const chosenIndex = Math.floor(randomUnit() * count);
  const intraFraction = 0.1 + randomUnit() * 0.8;

  const desiredMod = normalizeAngle(POINTER_ANGLE - (chosenIndex + intraFraction) * sliceArc);
  const startRotation = normalizeAngle(room.rotation);
  const forwardDiff = normalizeAngle(desiredMod - startRotation);
  const extraTurns = 6 + Math.floor(randomUnit() * 4);
  const targetRotation = startRotation + extraTurns * Math.PI * 2 + forwardDiff;
  const duration = 4800 + Math.floor(randomUnit() * 900);

  const winnerIndex = getWinnerIndex(targetRotation, count);

  room.spin = {
    startRotation,
    targetRotation,
    duration,
    startedAt: now,
    winner: {
      index: winnerIndex,
      label: room.options[winnerIndex],
      color: getSliceColor(winnerIndex, count),
    },
  };
  return true;
}

/**
 * Applies a client action to the room. Returns true when the room changed.
 */
export function applyAction(room, action, now) {
  if (!action || typeof action.type !== 'string') return false;

  if (action.type === 'HELLO') {
    // The first participant (whoever launched the Activity) seeds the wheel
    // with their saved options. Later HELLOs never overwrite it.
    if (room.seeded) return false;
    room.seeded = true;
    if (room.spin) return true;
    const options = sanitizeOptions(action.options);
    if (options && options.length > 0) room.options = options;
    if (typeof action.removeWinner === 'boolean') room.removeWinner = action.removeWinner;
    return true;
  }

  // Any real edit means the room already has its wheel.
  room.seeded = true;

  if (action.type === 'SPIN') {
    if (room.spin) return false;
    return startSpin(room, now);
  }

  if (action.type === 'CLEAR_HISTORY') {
    room.history = [];
    return true;
  }

  // Everything below edits the options: not allowed mid-spin.
  if (room.spin) return false;

  switch (action.type) {
    case 'ADD_OPTION': {
      const clean = typeof action.option === 'string' ? action.option.trim().slice(0, MAX_LABEL) : '';
      if (!clean || room.options.length >= MAX_OPTIONS) return false;
      room.options.push(clean);
      return true;
    }
    case 'REMOVE_OPTION': {
      const idx = Number(action.index);
      if (!Number.isInteger(idx) || idx < 0 || idx >= room.options.length) return false;
      room.options.splice(idx, 1);
      return true;
    }
    case 'SET_OPTIONS': {
      const options = sanitizeOptions(action.options);
      if (!options) return false;
      room.options = options;
      return true;
    }
    case 'TOGGLE_REMOVE_WINNER': {
      room.removeWinner =
        typeof action.value === 'boolean' ? action.value : !room.removeWinner;
      return true;
    }
    case 'REMOVE_WINNER_NOW': {
      const idx = Number(action.index);
      if (
        Number.isInteger(idx) &&
        idx >= 0 &&
        idx < room.options.length &&
        (!action.label || room.options[idx] === action.label)
      ) {
        room.options.splice(idx, 1);
        return true;
      }
      if (typeof action.label === 'string') {
        const fallbackIdx = room.options.indexOf(action.label);
        if (fallbackIdx !== -1) {
          room.options.splice(fallbackIdx, 1);
          return true;
        }
      }
      return false;
    }
    default:
      return false;
  }
}

/** Shape sent to clients (same fields the PartyKit server used to send). */
export function toClientState(room, participants) {
  return {
    options: room.options,
    removeWinner: room.removeWinner,
    history: room.history,
    rotation: room.rotation,
    participants,
    spin: room.spin,
  };
}
