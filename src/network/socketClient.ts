import { io, type Socket } from 'socket.io-client';

let socketInstance: Socket | null = null;

const CLIENT_ID_KEY = '89_legends_client_id';

/**
 * Returns a stable per-tab player ID (stored in sessionStorage so each browser tab
 * is its own seat, while switching apps like WhatsApp or briefly dropping connection
 * keeps the exact same player identity).
 */
export function getClientId(): string {
  if (typeof window === 'undefined') return 'server';
  try {
    let existing = window.sessionStorage.getItem(CLIENT_ID_KEY);
    if (!existing) {
      const rand = Math.random().toString(36).slice(2, 10);
      existing = `p-${Date.now().toString(36)}-${rand}`;
      window.sessionStorage.setItem(CLIENT_ID_KEY, existing);
    }
    return existing;
  } catch {
    return `p-${Math.random().toString(36).slice(2, 10)}`;
  }
}

/**
 * Returns a shared Socket.IO client connected to the multiplayer server.
 */
export function getSocket(): Socket {
  if (!socketInstance) {
    const serverUrl =
      (import.meta.env.VITE_SERVER_URL as string | undefined) || undefined;
    socketInstance = io(serverUrl, {
      autoConnect: true,
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 800,
      reconnectionDelayMax: 4000,
      timeout: 25000,
    });
  } else if (socketInstance.disconnected) {
    socketInstance.connect();
  }
  return socketInstance;
}

/**
 * Waits until the Socket.IO client is actually connected before emitting room actions.
 * Handles Render free-tier cold-start wake-ups smoothly instead of timing out early.
 */
export function ensureConnected(timeoutMs = 25000): Promise<Socket> {
  const socket = getSocket();
  if (socket.connected) {
    return Promise.resolve(socket);
  }

  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      cleanup();
      reject(
        new Error(
          'Could not connect to the multiplayer server. If hosted on Render, make sure it is deployed as a Node Web Service (Start Command: npm start) and try again in a few seconds.'
        )
      );
    }, timeoutMs);

    const onConnect = () => {
      cleanup();
      resolve(socket);
    };

    const cleanup = () => {
      window.clearTimeout(timer);
      socket.off('connect', onConnect);
    };

    socket.on('connect', onConnect);
    if (socket.disconnected) {
      socket.connect();
    }
  });
}
