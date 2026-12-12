import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeSliceLayout,
  getWeightedWinnerIndex,
  pickWeightedSpinTarget,
  parseBulkOptions,
  serializeBulkOptions,
  formatProbability,
  computeSessionStats,
  formatDiscordResult,
} from './wheel-math.js';
import {
  applyAction,
  canEditOptions,
  createRoom,
  finalizeSpinIfDone,
  reconcileRoomHost,
  toClientState,
} from '../../server/room-logic.js';

test('computeSliceLayout distributes arcs strictly proportional to weight', () => {
  const layout = computeSliceLayout([
    { label: 'Común', weight: 3 },
    { label: 'Raro', weight: 1 },
  ]);
  assert.equal(layout.length, 2);
  assert.equal(Math.round(layout[0].probability), 75);
  assert.equal(Math.round(layout[1].probability), 25);
  assert.ok(Math.abs(layout[0].arc - Math.PI * 1.5) < 1e-9);
  assert.ok(Math.abs(layout[1].arc - Math.PI * 0.5) < 1e-9);
  assert.ok(Math.abs(layout[1].endAngle - Math.PI * 2) < 1e-9);
});

test('pickWeightedSpinTarget always lands on the exact winner verified by getWeightedWinnerIndex', () => {
  const options = [
    { label: 'Nitro', weight: 1 },
    { label: 'VIP', weight: 2 },
    { label: 'Castigo', weight: 5 },
    { label: 'Salvado', weight: 2 },
  ];
  const seeds = [0.01, 0.15, 0.35, 0.62, 0.89, 0.99];
  for (const seed of seeds) {
    let call = 0;
    const rng = () => ((seed + call++ * 0.13) % 0.999);
    const result = pickWeightedSpinTarget(1.23, options, {
      dramatic: seed > 0.5,
      randomUnit: rng,
    });
    assert.ok(result);
    assert.ok(result.targetRotation > result.startRotation + Math.PI * 10);
    const checked = getWeightedWinnerIndex(result.targetRotation, options);
    assert.equal(checked, result.winnerIndex);
    assert.equal(options[checked].label, result.winnerLabel);
  }
});

test('parseBulkOptions & serializeBulkOptions support weight multipliers', () => {
  const parsed = parseBulkOptions('Nitro *3\nMinecraft x2\nValorant\n  Castigo (x4)  \n');
  assert.deepEqual(parsed, [
    { label: 'Nitro', weight: 3 },
    { label: 'Minecraft', weight: 2 },
    { label: 'Valorant', weight: 1 },
    { label: 'Castigo', weight: 4 },
  ]);
  assert.equal(
    serializeBulkOptions(parsed),
    'Nitro *3\nMinecraft *2\nValorant\nCastigo *4'
  );
});

test('formatProbability and computeSessionStats aggregate wins cleanly', () => {
  assert.equal(formatProbability(25), '25%');
  assert.equal(formatProbability(8.333), '8.3%');
  const stats = computeSessionStats([
    { label: 'Valorant', color: '#962226' },
    { label: 'Minecraft', color: '#1e4a73' },
    { label: 'Valorant', color: '#962226' },
  ]);
  assert.equal(stats.totalSpins, 3);
  assert.equal(stats.leaderboard[0].label, 'Valorant');
  assert.equal(stats.leaderboard[0].wins, 2);
});

test('formatDiscordResult creates clean markdown for standard and champion outcomes', () => {
  const normal = formatDiscordResult({ label: 'Valorant', probability: 25, mode: 'dramatic' });
  assert.ok(normal.includes('**Valorant**'));
  assert.ok(normal.includes('25%'));

  const champ = formatDiscordResult({ label: 'Jugador 3', isChampion: true });
  assert.ok(champ.includes('GRAN CAMPEÓN'));
  assert.ok(champ.includes('**Jugador 3**'));
});

test('server room-logic handles weighted options, theme sync, and Battle Royale champion', () => {
  const room = createRoom();
  assert.equal(applyAction(room, { type: 'SET_THEME', themeId: 'astral' }, 1000), true);
  assert.equal(room.themeId, 'cosmic');
  assert.equal(applyAction(room, { type: 'SET_THEME', themeId: 'sakura' }, 1050), true);
  assert.equal(room.themeId, 'sakura');
  assert.equal(applyAction(room, { type: 'SET_THEME', themeId: 'abyss' }, 1060), true);
  assert.equal(room.themeId, 'abyss');
  assert.equal(applyAction(room, { type: 'SET_THEME', themeId: 'inferno' }, 1070), true);
  assert.equal(room.themeId, 'inferno');
  assert.equal(applyAction(room, { type: 'SET_THEME', themeId: 'candy' }, 1080), true);
  assert.equal(room.themeId, 'candy');

  assert.equal(
    applyAction(
      room,
      {
        type: 'LOAD_PRESET',
        gameMode: 'royale',
        options: [
          { label: 'Alpha', weight: 2 },
          { label: 'Beta', weight: 1 },
        ],
      },
      1100
    ),
    true
  );
  assert.equal(room.gameMode, 'royale');
  assert.equal(room.options.length, 2);

  assert.equal(applyAction(room, { type: 'UPDATE_OPTION', index: 0, label: 'Omega' }, 1150), true);
  assert.equal(room.options[0].label, 'Omega');
  assert.equal(applyAction(room, { type: 'UPDATE_OPTION', index: 0, label: '   ' }, 1160), false);
  assert.equal(room.options[0].label, 'Omega');

  assert.equal(applyAction(room, { type: 'SET_WEIGHT', index: 1, weight: 4 }, 1200), true);
  assert.equal(room.options[1].weight, 4);

  assert.equal(applyAction(room, { type: 'SPIN' }, 1300), true);
  assert.ok(room.spin);
  const finishedAt = room.spin.startedAt + room.spin.duration + 10;
  assert.equal(finalizeSpinIfDone(room, finishedAt), true);

  // In Royale mode starting with 2 players, 1 is eliminated and 1 Grand Champion remains
  assert.equal(room.options.length, 1);
  assert.equal(room.royaleRound, 1);
  assert.equal(room.history[0].isChampion, true);
  assert.equal(room.history[0].label, room.options[0].label);
});

import {
  computeChargeLevel,
  getChargeTier,
  pickAnimeOnomatopoeia,
  compute3DTilt,
  getAnimeThemePalette,
} from './anime-fx-logic.js';

test('computeChargeLevel & getChargeTier progress smoothly from tap to Max Overdrive', () => {
  assert.equal(computeChargeLevel(40), 0);
  assert.equal(getChargeTier(0).tier, 0);

  const mid = computeChargeLevel(550, 1500);
  assert.ok(mid > 0.2 && mid < 0.6);
  assert.equal(getChargeTier(mid).tier, 1);

  const high = computeChargeLevel(1100, 1500);
  assert.equal(getChargeTier(high).tier, 2);

  const max = computeChargeLevel(1700, 1500);
  assert.equal(max, 1);
  const maxTier = getChargeTier(max);
  assert.equal(maxTier.tier, 3);
  assert.ok(maxTier.label.includes('OVERDRIVE'));
});

test('pickAnimeOnomatopoeia returns themed katakana callouts for all phases and 8 themes', () => {
  const themeIds = ['imperial', 'cyber', 'sakura', 'cosmic', 'casino', 'abyss', 'inferno', 'candy'];
  for (const id of themeIds) {
    const pal = getAnimeThemePalette(id);
    assert.ok(pal.primary && pal.ink && pal.particleKind);
    const call = pickAnimeOnomatopoeia('launch', id, 0);
    assert.equal(call.text, 'ドン!!');
    assert.equal(call.strokeColor, pal.ink);
  }
  const chargeCall = pickAnimeOnomatopoeia('charge', 'cyber', 1);
  assert.equal(chargeCall.text, 'ドドド');
  const victoryCall = pickAnimeOnomatopoeia('victory', 'inferno', 0);
  assert.equal(victoryCall.text, 'ドーン!!');
  assert.ok(victoryCall.scale > 1.2);
});

test('compute3DTilt produces clamped perspective tilt, opposite parallax, and 3D extrusion', () => {
  const idle = compute3DTilt(0, 0, 0, 0);
  assert.equal(idle.rotateX, 0);
  assert.equal(idle.rotateY, 0);
  assert.ok(idle.extrudeY >= 9);

  const tilted = compute3DTilt(1, -1, 0, 0);
  assert.ok(tilted.rotateY > 8);
  assert.ok(tilted.rotateX > 6);
  assert.ok(tilted.bgShiftX < 0);
  assert.ok(tilted.extrudeX < 0);

  const charged = compute3DTilt(0, 0, 1, 0);
  assert.ok(charged.rotateX > 10);
  assert.ok(charged.scale < 1);

  const burst = compute3DTilt(0, 0, 0, 1);
  assert.ok(burst.rotateX < -8);
  assert.ok(burst.scale > 1);
});

test('host-only options lock enforces server-side authorization and never leaks hostClientId', () => {
  const room = createRoom();
  const hostId = 'host-client-1111';
  const guestId = 'guest-client-2222';

  // First participant becomes initiator/host
  assert.equal(reconcileRoomHost(room, hostId, [hostId]), true);
  assert.equal(room.hostClientId, hostId);
  assert.equal(reconcileRoomHost(room, guestId, [hostId, guestId]), false);
  assert.equal(room.hostClientId, hostId);

  // Guest can edit when unlocked (default)
  assert.equal(canEditOptions(room, guestId), true);
  assert.equal(applyAction(room, { type: 'ADD_OPTION', option: 'Pizza' }, 1000, guestId), true);
  assert.equal(room.options.some((o) => o.label === 'Pizza'), true);

  // Guest CANNOT toggle host-only lock
  assert.equal(
    applyAction(room, { type: 'TOGGLE_HOST_ONLY_OPTIONS', value: true }, 1050, guestId),
    false
  );
  assert.equal(room.hostOnlyOptions, false);

  // Host CAN enable host-only lock
  assert.equal(
    applyAction(room, { type: 'TOGGLE_HOST_ONLY_OPTIONS', value: true }, 1100, hostId),
    true
  );
  assert.equal(room.hostOnlyOptions, true);
  assert.equal(canEditOptions(room, hostId), true);
  assert.equal(canEditOptions(room, guestId), false);

  // Guest option edits are strictly blocked on the server
  const countBefore = room.options.length;
  assert.equal(applyAction(room, { type: 'ADD_OPTION', option: 'Hacker' }, 1200, guestId), false);
  assert.equal(applyAction(room, { type: 'REMOVE_OPTION', index: 0 }, 1210, guestId), false);
  assert.equal(applyAction(room, { type: 'UPDATE_OPTION', index: 0, label: 'Edit' }, 1220, guestId), false);
  assert.equal(applyAction(room, { type: 'SET_WEIGHT', index: 0, weight: 8 }, 1230, guestId), false);
  assert.equal(applyAction(room, { type: 'SET_OPTIONS', options: [] }, 1240, guestId), false);
  assert.equal(
    applyAction(room, { type: 'LOAD_PRESET', options: [{ label: 'X', weight: 1 }] }, 1250, guestId),
    false
  );
  assert.equal(room.options.length, countBefore);

  // Host can still add and modify options while locked
  assert.equal(applyAction(room, { type: 'ADD_OPTION', option: 'Sushi' }, 1300, hostId), true);
  assert.equal(room.options.some((o) => o.label === 'Sushi'), true);

  // Client state returns caller-scoped isHost without exposing raw hostClientId
  const hostView = toClientState(room, 2, hostId);
  const guestView = toClientState(room, 2, guestId);
  assert.equal(hostView.isHost, true);
  assert.equal(guestView.isHost, false);
  assert.equal(hostView.hostOnlyOptions, true);
  assert.equal(guestView.hostOnlyOptions, true);
  assert.equal('hostClientId' in hostView, false);
  assert.equal('hostClientId' in guestView, false);
  assert.equal(toClientState(room, 2, '').isHost, false);
  assert.equal(applyAction(room, { type: 'ADD_OPTION', option: 'Anon' }, 1350, ''), false);

  // If host leaves presence, remaining participant cleanly takes over host role
  assert.equal(reconcileRoomHost(room, guestId, [guestId]), true);
  assert.equal(room.hostClientId, guestId);
  assert.equal(
    applyAction(room, { type: 'TOGGLE_HOST_ONLY_OPTIONS', value: false }, 1400, guestId),
    true
  );
  assert.equal(room.hostOnlyOptions, false);
});

