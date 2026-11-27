import type { Server as HttpServer } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { verifyBearerToken } from './auth.ts';
import { getSystemStats, runWatchdogTick } from './telemetry.ts';

interface AuthedSocket extends WebSocket {
  isAuthed?: boolean;
}

let wss: WebSocketServer | null = null;

export function broadcastWs(event: string, data: unknown): void {
  if (!wss) return;
  const payload = JSON.stringify({ event, data });
  for (const client of wss.clients as Set<AuthedSocket>) {
    if (client.readyState === WebSocket.OPEN && client.isAuthed) {
      client.send(payload);
    }
  }
}

export function setupWebSocketHub(server: HttpServer): void {
  wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws: AuthedSocket) => {
    ws.isAuthed = false;

    const authTimeout = setTimeout(() => {
      if (!ws.isAuthed) ws.close(4001, 'Authentication timeout');
    }, 5000);

    ws.on('message', async (raw) => {
      try {
        const msg = JSON.parse(raw.toString('utf8')) as { type?: string; token?: string };
        if (msg.type === 'auth' && verifyBearerToken(msg.token)) {
          ws.isAuthed = true;
          clearTimeout(authTimeout);
          ws.send(JSON.stringify({ event: 'auth:ok', data: { connected: true } }));
          const stats = await getSystemStats();
          ws.send(JSON.stringify({ event: 'telemetry', data: stats }));
        }
      } catch {
        // ignore malformed frame
      }
    });

    ws.on('close', () => {
      clearTimeout(authTimeout);
    });
  });

  // Live 1.5s telemetry push only when at least one authenticated client is listening
  setInterval(async () => {
    if (!wss) return;
    const hasClients = Array.from(wss.clients as Set<AuthedSocket>).some(
      (c) => c.readyState === WebSocket.OPEN && c.isAuthed,
    );
    if (!hasClients) return;
    try {
      const stats = await getSystemStats();
      broadcastWs('telemetry', stats);
    } catch {
      // ignore tick errors
    }
  }, 1500);

  // Watchdog tick every 20s
  setInterval(() => {
    void runWatchdogTick((notif) => {
      broadcastWs('notification', notif);
    });
  }, 20_000);
}
