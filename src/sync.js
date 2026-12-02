/**
 * Native browser WebSocket client for PartyKit room synchronization.
 * Avoids external WebSocket libraries so Discord Activity CSP/proxy works reliably.
 */
export class RoomSyncClient {
  constructor({ onOpen, onState, onSpinStart, onParticipants, onConnectionChange }) {
    this.onOpen = onOpen || (() => {});
    this.onState = onState || (() => {});
    this.onSpinStart = onSpinStart || (() => {});
    this.onParticipants = onParticipants || (() => {});
    this.onConnectionChange = onConnectionChange || (() => {});

    this.ws = null;
    this.url = null;
    this.roomId = 'local-test';
    this.isDiscord = false;
    this.status = 'disconnected';
    this.participants = 1;
    this.reconnectTimer = null;
    this.destroyed = false;
    // Consecutive failed connection attempts (reset once a socket opens).
    this.failedAttempts = 0;
  }

  buildUrl(isDiscord, roomId) {
    const safeRoom = encodeURIComponent(roomId);
    if (isDiscord) {
      // Discord's proxy strips `/.proxy` and routes `/ws/*` according to the
      // Activity URL Mappings (see README).
      return `wss://${window.location.host}/.proxy/ws/parties/main/${safeRoom}`;
    }
    // Same origin: Vite dev/preview proxies `/ws/*` to the local PartyKit server.
    const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
    return `${protocol}://${window.location.host}/ws/parties/main/${safeRoom}`;
  }

  connect({ isDiscord, roomId }) {
    this.isDiscord = Boolean(isDiscord);
    this.roomId = roomId || 'local-test';
    this.url = this.buildUrl(this.isDiscord, this.roomId);
    this.destroyed = false;
    this.openSocket();
  }

  openSocket() {
    if (this.destroyed || !this.url) return;

    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    if (this.ws) {
      try {
        this.ws.onopen = null;
        this.ws.onmessage = null;
        this.ws.onclose = null;
        this.ws.onerror = null;
        this.ws.close();
      } catch {
        // Ignore cleanup errors
      }
      this.ws = null;
    }

    this.setStatus('connecting');

    let socket;
    try {
      socket = new WebSocket(this.url);
    } catch {
      this.failedAttempts++;
      this.setStatus('disconnected');
      this.scheduleReconnect();
      return;
    }

    this.ws = socket;

    socket.addEventListener('open', () => {
      if (this.ws !== socket || this.destroyed) return;
      this.failedAttempts = 0;
      this.setStatus('connected');
      this.onOpen();
    });

    socket.addEventListener('message', (event) => {
      if (this.ws !== socket || this.destroyed) return;
      if (typeof event.data !== 'string') return;

      let msg;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }

      if (!msg || typeof msg.type !== 'string') return;

      if (msg.type === 'STATE' && msg.state) {
        if (typeof msg.state.participants === 'number') {
          this.participants = msg.state.participants;
        }
        this.onState(msg.state, typeof msg.elapsedMs === 'number' ? msg.elapsedMs : 0);
      } else if (msg.type === 'SPIN_START' && msg.state) {
        if (typeof msg.state.participants === 'number') {
          this.participants = msg.state.participants;
        }
        this.onSpinStart(msg.state, typeof msg.elapsedMs === 'number' ? msg.elapsedMs : 0);
      } else if (msg.type === 'PARTICIPANTS' && typeof msg.participants === 'number') {
        this.participants = msg.participants;
        this.onParticipants(msg.participants);
      }
    });

    socket.addEventListener('close', () => {
      if (this.ws !== socket || this.destroyed) return;
      this.ws = null;
      this.failedAttempts++;
      this.setStatus('disconnected');
      this.scheduleReconnect();
    });

    socket.addEventListener('error', () => {
      // `close` will fire right after error and trigger reconnect
    });
  }

  scheduleReconnect() {
    if (this.destroyed || this.reconnectTimer) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.openSocket();
    }, 2000);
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
    return Boolean(this.ws && this.ws.readyState === WebSocket.OPEN);
  }

  send(payload) {
    if (!this.isConnected()) return false;
    try {
      this.ws.send(JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }

  destroy() {
    this.destroyed = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // Ignore
      }
      this.ws = null;
    }
  }
}
