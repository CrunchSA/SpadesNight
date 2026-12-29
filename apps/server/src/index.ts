import cors from '@fastify/cors';
import websocket from '@fastify/websocket';
import { GameRulesSchema } from '@spades-night/shared';
import Fastify from 'fastify';
import { z } from 'zod';
import { RoomManager } from './rooms/roomManager.js';
import { ProfileStore } from './storage/profileStore.js';

const PORT = Number(process.env.PORT ?? 3001);
const HOST = process.env.HOST ?? '0.0.0.0';

const app = Fastify({ logger: true, bodyLimit: 2 * 1024 * 1024 });
const profileStore = new ProfileStore();
const roomManager = new RoomManager(profileStore);

await app.register(cors, {
  origin: true,
  credentials: true,
});

await app.register(websocket);

app.get('/api/health', async () => {
  return { ok: true, service: 'spades-night-server' };
});

app.get('/api/rtc-config', async () => {
  const iceServers: Array<{
    urls: string | string[];
    username?: string;
    credential?: string;
  }> = [{ urls: 'stun:stun.l.google.com:19302' }];

  const rawTurnUrls = process.env.TURN_URLS?.trim();
  if (rawTurnUrls) {
    const urls = rawTurnUrls
      .split(',')
      .map((u) => u.trim())
      .filter(Boolean);
    if (urls.length > 0) {
      iceServers.push({
        urls,
        ...(process.env.TURN_USERNAME
          ? { username: process.env.TURN_USERNAME }
          : {}),
        ...(process.env.TURN_CREDENTIAL
          ? { credential: process.env.TURN_CREDENTIAL }
          : {}),
      });
    }
  }

  return { iceServers };
});

app.post('/api/auth/guest', async (request, reply) => {
  const schema = z.object({
    displayName: z.string().trim().min(1).max(24),
    profileId: z.string().optional(),
  });
  const parsed = schema.safeParse(request.body);
  if (!parsed.success) {
    return reply.code(400).send({ error: 'Display name is required (1-24 chars)' });
  }
  const profile = profileStore.getOrCreateProfile(
    parsed.data.displayName,
    parsed.data.profileId
  );
  return {
    userId: profile.profileId,
    displayName: profile.displayName,
    profileCode: profile.profileCode,
    preferences: profile.preferences,
    authType: 'guest' as const,
  };
});

app.post('/api/profile/link', async (request, reply) => {
  const schema = z.object({
    profileCode: z.string().trim().min(4).max(16),
    displayName: z.string().trim().min(1).max(24).optional(),
  });
  const parsed = schema.safeParse(request.body);
  if (!parsed.success) {
    return reply.code(400).send({ error: 'Valid profile code is required' });
  }
  const profile = profileStore.linkByProfileCode(
    parsed.data.profileCode,
    parsed.data.displayName
  );
  if (!profile) {
    return reply.code(404).send({ error: 'Profile code not found' });
  }
  return {
    userId: profile.profileId,
    displayName: profile.displayName,
    profileCode: profile.profileCode,
    preferences: profile.preferences,
    authType: 'guest' as const,
  };
});

app.get('/api/profile/:id', async (request, reply) => {
  const { id } = request.params as { id: string };
  const profile = profileStore.getProfile(id);
  if (!profile) {
    return reply.code(404).send({ error: 'Profile not found' });
  }
  return profile;
});

app.patch('/api/profile/name', async (request, reply) => {
  const schema = z.object({
    userId: z.string().min(1),
    displayName: z.string().trim().min(1).max(24),
  });
  const parsed = schema.safeParse(request.body);
  if (!parsed.success) {
    return reply.code(400).send({ error: 'Display name is required (1-24 chars)' });
  }
  const updated = profileStore.updateDisplayName(
    parsed.data.userId,
    parsed.data.displayName
  );
  if (!updated) {
    return reply.code(404).send({ error: 'Profile not found' });
  }
  return {
    userId: updated.profileId,
    displayName: updated.displayName,
    profileCode: updated.profileCode,
    preferences: updated.preferences,
  };
});

app.get('/api/backup', async (_request, reply) => {
  reply.header('Content-Type', 'application/json');
  reply.header(
    'Content-Disposition',
    'attachment; filename="spadesnight-backup.json"'
  );
  return profileStore.exportData();
});

app.patch('/api/profile/preferences', async (request, reply) => {
  const schema = z.object({
    userId: z.string().min(1),
    preferences: z.object({
      feltColor: z.enum(['green', 'blue', 'burgundy', 'black', 'brown']).optional(),
      cardBack: z
        .enum(['royal', 'crimson', 'emerald', 'obsidian', 'artdeco', 'custom'])
        .optional(),
      customCardBackUrl: z.string().nullable().optional(),
    }),
  });
  const parsed = schema.safeParse(request.body);
  if (!parsed.success) {
    return reply.code(400).send({ error: parsed.error.message });
  }
  const updated = profileStore.updatePreferences(
    parsed.data.userId,
    parsed.data.preferences
  );
  if (!updated) {
    return reply.code(404).send({ error: 'Profile not found' });
  }
  return { preferences: updated.preferences };
});

app.post('/api/profile/card-back', async (request, reply) => {
  const schema = z.object({
    userId: z.string().min(1),
    mimeType: z.enum(['image/png', 'image/jpeg', 'image/webp']),
    base64: z.string().min(1),
  });
  const parsed = schema.safeParse(request.body);
  if (!parsed.success) {
    return reply.code(400).send({ error: 'Invalid card back upload payload' });
  }
  try {
    const bytes = Buffer.from(parsed.data.base64, 'base64');
    const updated = profileStore.saveCustomCardBack(
      parsed.data.userId,
      parsed.data.mimeType,
      bytes
    );
    return { preferences: updated.preferences };
  } catch (err) {
    return reply.code(400).send({
      error: err instanceof Error ? err.message : 'Failed to save card back',
    });
  }
});

app.get('/api/card-backs/:filename', async (request, reply) => {
  const { filename } = request.params as { filename: string };
  const file = profileStore.readCardBackFile(filename);
  if (!file) {
    return reply.code(404).send({ error: 'Card back not found' });
  }
  reply.header('Content-Type', file.mimeType);
  reply.header('Cache-Control', 'public, max-age=31536000');
  return reply.send(file.bytes);
});

app.get('/api/stats', async () => {
  return profileStore.getStatsSnapshot();
});

app.get('/api/games', async () => {
  return { games: profileStore.listGames(100) };
});

app.get('/api/games/:id', async (request, reply) => {
  const { id } = request.params as { id: string };
  const game = profileStore.getGameById(id);
  if (!game) {
    return reply.code(404).send({ error: 'Game not found' });
  }
  return { game };
});

app.get('/api/rooms', async () => {
  return { rooms: roomManager.listRooms() };
});

app.post('/api/rooms', async (request, reply) => {
  const schema = z.object({
    hostUserId: z.string().min(1),
    gameType: z.enum(['spades', 'euchre']).default('spades'),
    rules: GameRulesSchema.optional(),
  });
  const parsed = schema.safeParse(request.body);
  if (!parsed.success) {
    return reply.code(400).send({ error: parsed.error.message });
  }
  const room = roomManager.createRoom(
    parsed.data.hostUserId,
    parsed.data.gameType,
    parsed.data.rules
  );
  return {
    roomCode: room.roomCode,
    gameType: room.rules.gameType,
  };
});

app.get('/api/rooms/:code', async (request, reply) => {
  const { code } = request.params as { code: string };
  const room = roomManager.getRoom(code);
  if (!room) {
    return reply.code(404).send({ error: 'Room not found' });
  }
  return {
    roomCode: room.roomCode,
    status: room.status,
    gameType: room.rules.gameType,
  };
});

const aliveSockets = new WeakMap<object, boolean>();

const wsHeartbeatTimer = setInterval(() => {
  for (const client of app.websocketServer.clients) {
    if (aliveSockets.get(client) === false) {
      client.terminate();
      continue;
    }
    aliveSockets.set(client, false);
    if (client.readyState === 1) {
      client.ping();
    }
  }
}, 30_000);
wsHeartbeatTimer.unref();

app.get('/ws', { websocket: true }, (socket) => {
  aliveSockets.set(socket, true);
  socket.on('pong', () => {
    aliveSockets.set(socket, true);
  });
  socket.on('message', (raw) => {
    aliveSockets.set(socket, true);
    roomManager.handleMessage(socket, raw.toString());
  });
  socket.on('close', () => {
    roomManager.handleDisconnect(socket);
  });
});

try {
  await app.listen({ port: PORT, host: HOST });
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
