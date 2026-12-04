/**
 * Keeps the shared wheel in sync through the app's own `/api/room` endpoint
 * (a Vercel Function), so no extra realtime server or Discord URL Mapping is
 * needed: inside Discord the request goes through the same `/` mapping as the
 * page itself.
 */

const POLL_VISIBLE_MS = 700;
const POLL_HIDDEN_MS = 3000;
const RETRY_MS = 2000;
const REQUEST_TIMEOUT_MS = 8000;

function makeClientId() {
  try {
    return crypto.randomUUID();
  } catch {
    return `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
  }
}

export class RoomSyncClient {
  constructor({ getHello, onState, onSpinStart, onParticipants, onConnectionChange }) {
    this.getHello = getHello || (() => ({ type: 'HELLO' }));
    this.onState = onState || (() => {});
    this.onSpinStart = onSpinStart || (() => {});
    this.onParticipants = onParticipants || (() => {});
    this.onConnectionChange = onConnectionChange || (() => {});

    this.clientId = makeClientId();
    this.roomId = 'local-test';
    this.baseUrl = '/api/room';
    this.status = 'disconnected';
    this.participants = 1;
    this.failedAttempts = 0;
    this.version = 0;
    this.lastSpinStartedAt = null;
    this.helloSent = false;
    this.pollTimer = null;
    this.inFlight = false;
    this.destroyed = false;
  }

  connect({ isDiscord, roomId }) {
    this.roomId = roomId || 'local-test';
    // Inside Discord every request must go through the `/.proxy` prefix.
    this.baseUrl = isDiscord ? '/.proxy/api/room' : '/api/room';
    this.destroyed = false;
    this.setStatus('connecting');
    this.tick();

    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) this.schedule(0);
    });
  }

  buildUrl() {
    const params = new URLSearchParams({ id: this.roomId, client: this.clientId });
    return `${this.baseUrl}?${params.toString()}`;
  }

  schedule(delay) {
    if (this.destroyed) return;
    if (this.pollTimer) clearTimeout(this.pollTimer);
    this.pollTimer = setTimeout(() => {
      this.pollTimer = null;
      this.tick();
    }, delay);
  }

  async tick() {
    if (this.destroyed) return;
    if (this.inFlight) {
      this.schedule(150);
      return;
    }

    // Until the server has seen our HELLO, keep sending it: it lets the first
    // person in the room (who launched the Activity) seed the shared wheel.
    const ok = this.helloSent
      ? await this.request('GET')
      : await this.request('POST', this.getHello());

    if (ok && !this.helloSent) this.helloSent = true;
    this.schedule(ok ? (document.hidden ? POLL_HIDDEN_MS : POLL_VISIBLE_MS) : RETRY_MS);
  }

  async request(method, action) {
    this.inFlight = true;
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeout = controller ? setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS) : null;

    try {
      const res = await fetch(this.buildUrl(), {
        method,
        headers: action ? { 'Content-Type': 'application/json' } : undefined,
        body: action ? JSON.stringify({ action }) : undefined,
        cache: 'no-store',
        signal: controller ? controller.signal : undefined,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (!data || !data.state) throw new Error('Respuesta inválida');

      this.failedAttempts = 0;
      if (this.status !== 'connected') this.setStatus('connected');
      this.handleResponse(data);
      return true;
    } catch (error) {
      if (!this.destroyed) {
        console.warn('[Sala] Error de sincronización:', error?.message || error);
        this.failedAttempts++;
        // A failed request may mean the server lost the room: re-send HELLO.
        this.helloSent = false;
        this.setStatus('disconnected');
      }
      return false;
    } finally {
      if (timeout) clearTimeout(timeout);
      this.inFlight = false;
    }
  }

  handleResponse({ version, elapsedMs = 0, state }) {
    if (typeof state.participants === 'number' && state.participants !== this.participants) {
      this.participants = state.participants;
      this.onParticipants(state.participants);
    }

    if (typeof version === 'number' && version === this.version) return;
    this.version = typeof version === 'number' ? version : this.version + 1;

    const spinStartedAt = state.spin ? state.spin.startedAt : null;
    if (spinStartedAt !== null && spinStartedAt !== this.lastSpinStartedAt) {
      this.lastSpinStartedAt = spinStartedAt;
      this.onSpinStart(state, elapsedMs);
    } else {
      this.onState(state, elapsedMs);
    }
  }

  setStatus(status) {
    this.status = status;
    this.onConnectionChange({
      status,
      participants: this.participants,
      roomId: this.roomId,
      failedAttempts: this.failedAttempts,
    });
  }

  isConnected() {
    return this.status === 'connected';
  }

  /** Sends an action. Returns false when offline (caller may act locally). */
  send(action) {
    if (!this.isConnected() || !action) return false;
    const run = async () => {
      // Wait for any poll in flight so responses are applied in order.
      while (this.inFlight) {
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      await this.request('POST', action);
    };
    run();
    return true;
  }

  destroy() {
    this.destroyed = true;
    if (this.pollTimer) {
      clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }
  }
}
