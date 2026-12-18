import { describe, expect, it } from 'vitest';
import { RoomManager } from '../roomManager.js';

describe('RoomManager', () => {
  it('creates a private room with 4 open seats and valid code', () => {
    const manager = new RoomManager();
    const room = manager.createRoom('user-1', 'spades');

    expect(room.roomCode).toHaveLength(6);
    expect(room.status).toBe('LOBBY');
    expect(room.rules.gameType).toBe('spades');
    expect(room.seats).toHaveLength(4);
    expect(manager.getRoom(room.roomCode.toLowerCase())).toBe(room);
  });
});
