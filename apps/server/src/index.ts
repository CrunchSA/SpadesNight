import crypto from 'node:crypto';
import cors from '@fastify/cors';
import websocket from '@fastify/websocket';
import { GameRulesSchema } from '@spades-night/shared';
import Fastify from 'fastify';
import { z } from 'zod';
import { RoomManager } from './rooms/roomManager.js';

const PORT = Number(process.env.PORT ?? 3001);
const HOST = process.env.HOST ?? '0.0.0.0';

const app = Fastify({ logger: true });
const roomManager = new RoomManager();

await app.register(cors, {
  origin: true,
  credentials: true,
});

await app.register(websocket);

app.get('/api/health', async () => {
  return { ok: true, service: 'spades-night-server' };
});

app.post('/api/auth/guest', async (request, reply) => {
  const schema = z.object({
    displayName: z.string().trim().min(1).max(24),
  });
  const parsed = schema.safeParse(request.body);
  if (!parsed.success) {
    return reply.code(400).send({ error: 'Display name is required (1-24 chars)' });
  }
  return {
    userId: crypto.randomUUID(),
    displayName: parsed.data.displayName,
    authType: 'guest' as const,
  };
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

app.get('/ws', { websocket: true }, (socket) => {
  socket.on('message', (raw) => {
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
