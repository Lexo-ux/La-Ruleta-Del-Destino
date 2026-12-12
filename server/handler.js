import {
  applyAction,
  createRoom,
  finalizeSpinIfDone,
  reconcileRoomHost,
  toClientState,
} from './room-logic.js';
import { getDefaultStore } from './store.js';

const PRESENCE_TTL_MS = 12000;
const PRESENCE_REFRESH_MS = 4000;
const MAX_RETRIES = 6;

const ROOM_ID_RE = /^[A-Za-z0-9._:-]{1,128}$/;
const CLIENT_ID_RE = /^[A-Za-z0-9-]{8,64}$/;

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

/**
 * Reads the room, runs `mutate` on it and saves it with optimistic locking.
 * `mutate(room, now)` returns true when it changed the room.
 */
async function updateRoom(store, key, mutate) {
  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    const stored = await store.get(key);
    const room = stored || createRoom();
    const expectedVersion = stored ? stored.version : 0;
    const now = Date.now();

    const changedByFinalize = finalizeSpinIfDone(room, now);
    const changedByAction = mutate ? mutate(room, now) : false;

    if (!stored || changedByFinalize || changedByAction) {
      room.version = expectedVersion + 1;
      if (await store.compareAndSet(key, expectedVersion, room)) {
        return { room, now };
      }
      continue; // someone else wrote first: retry on fresh data
    }
    return { room, now };
  }
  throw new Error('Room is busy, try again');
}

async function touchPresence(store, key, clientId, now) {
  const presence = (await store.get(key)) || {};
  let dirty = false;
  for (const [id, seen] of Object.entries(presence)) {
    if (now - seen > PRESENCE_TTL_MS) {
      delete presence[id];
      dirty = true;
    }
  }
  if (clientId && (!presence[clientId] || now - presence[clientId] > PRESENCE_REFRESH_MS)) {
    presence[clientId] = now;
    dirty = true;
  }
  if (dirty) await store.set(key, presence, 600);
  const activeClientIds = Object.keys(presence);
  return {
    participants: Math.max(1, activeClientIds.length),
    activeClientIds,
  };
}

/**
 * GET  /api/room?id=<room>&client=<id>          → current state
 * POST /api/room?id=<room>&client=<id>  {action} → apply action, return state
 */
export async function handleRoomRequest(request, store = getDefaultStore()) {
  const url = new URL(request.url);
  const roomId = url.searchParams.get('id') || '';
  const clientId = url.searchParams.get('client') || '';

  if (!ROOM_ID_RE.test(roomId)) return json({ error: 'invalid room id' }, 400);
  const safeClient = CLIENT_ID_RE.test(clientId) ? clientId : '';

  let action = null;
  if (request.method === 'POST') {
    try {
      const body = await request.json();
      action = body && body.action;
    } catch {
      return json({ error: 'invalid json' }, 400);
    }
    if (!action || typeof action.type !== 'string') {
      return json({ error: 'missing action' }, 400);
    }
  } else if (request.method !== 'GET') {
    return json({ error: 'method not allowed' }, 405);
  }

  const roomKey = `room:${roomId}`;
  const presenceKey = `presence:${roomId}`;

  try {
    const presenceNow = Date.now();
    const { participants, activeClientIds } = await touchPresence(
      store,
      presenceKey,
      safeClient,
      presenceNow
    );
    const { room, now } = await updateRoom(store, roomKey, (r, t) => {
      const hostChanged = reconcileRoomHost(r, safeClient, activeClientIds);
      const actionChanged = action ? applyAction(r, action, t, safeClient) : false;
      return hostChanged || actionChanged;
    });
    const elapsedMs = room.spin ? Math.max(0, now - room.spin.startedAt) : 0;

    return json({
      version: room.version,
      elapsedMs,
      store: store.kind,
      state: toClientState(room, participants, safeClient),
    });
  } catch (error) {
    console.error('[room]', error);
    return json({ error: 'room unavailable' }, 503);
  }
}
