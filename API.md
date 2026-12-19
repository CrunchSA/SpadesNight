# SpadesNight API Reference

Base URL in local development: `http://localhost:3001` (or proxied via `/api` and `/ws` on `http://localhost:5173` / Nginx).

---

## HTTP Endpoints

### Health

#### `GET /api/health`
Returns server health status.

**Response `200 OK`**
```json
{
  "ok": true,
  "service": "spades-night-server"
}
```

---

### Profiles & Customization

#### `POST /api/auth/guest`
Creates a new persistent player profile or retrieves/updates an existing profile when `profileId` is provided.

**Request Body**
```json
{
  "displayName": "Chris",
  "profileId": "optional-existing-uuid"
}
```
- `displayName`: `string` (trimmed, 1–24 chars, required)
- `profileId`: `string` (optional)

**Response `200 OK`**
```json
{
  "userId": "uuid",
  "displayName": "Chris",
  "profileCode": "ABCD1234",
  "preferences": {
    "feltColor": "green",
    "cardBack": "royal",
    "customCardBackUrl": null
  },
  "authType": "guest"
}
```

**Errors**
- `400 Bad Request`: Missing or invalid `displayName`.

---

#### `POST /api/profile/link`
Links another browser or device to an existing profile using its 8-character `profileCode`.

**Request Body**
```json
{
  "profileCode": "ABCD1234",
  "displayName": "OptionalNewName"
}
```
- `profileCode`: `string` (4–16 chars, case-insensitive, required)
- `displayName`: `string` (1–24 chars, optional; updates profile display name if provided)

**Response `200 OK`**
Same shape as `POST /api/auth/guest`.

**Errors**
- `400 Bad Request`: Invalid `profileCode` format.
- `404 Not Found`: Profile code not found.

---

#### `GET /api/profile/:id`
Fetches a player's full profile, preferences, and Spades/Euchre statistics.

**Response `200 OK`**
Returns `PlayerProfileSummary` (`profileId`, `displayName`, `profileCode`, `preferences`, `spades`, `euchre`).

**Errors**
- `404 Not Found`: Profile not found.

---

#### `PATCH /api/profile/name`
Updates the saved `displayName` on an existing profile.

**Request Body**
```json
{
  "userId": "uuid",
  "displayName": "NewNickname"
}
```

**Response `200 OK`**
```json
{
  "userId": "uuid",
  "displayName": "NewNickname",
  "profileCode": "ABCD1234",
  "preferences": { ... }
}
```

**Errors**
- `400 Bad Request`: Invalid `displayName`.
- `404 Not Found`: Profile not found.

---

#### `PATCH /api/profile/preferences`
Updates a player's persistent table customization preferences.

**Request Body**
```json
{
  "userId": "uuid",
  "preferences": {
    "feltColor": "blue",
    "cardBack": "crimson",
    "customCardBackUrl": null
  }
}
```
- `feltColor`: `'green' | 'blue' | 'burgundy' | 'black' | 'brown'` (optional)
- `cardBack`: `'royal' | 'crimson' | 'emerald' | 'obsidian' | 'artdeco' | 'custom'` (optional)
- `customCardBackUrl`: `string | null` (optional)

**Response `200 OK`**
```json
{
  "preferences": { ... }
}
```

**Errors**
- `400 Bad Request`: Validation error.
- `404 Not Found`: Profile not found.

---

#### `POST /api/profile/card-back`
Uploads a custom card back image (max **512 KB**, `PNG`, `JPEG`, or `WebP`), stores it in persistent storage, and sets `cardBack` to `'custom'`.

**Request Body**
```json
{
  "userId": "uuid",
  "mimeType": "image/jpeg",
  "base64": "<base64-encoded-image-bytes>"
}
```

**Response `200 OK`**
```json
{
  "preferences": {
    "feltColor": "green",
    "cardBack": "custom",
    "customCardBackUrl": "/api/card-backs/<profileId>.jpg?v=1734630000000"
  }
}
```

**Errors**
- `400 Bad Request`: Unsupported MIME type, >512 KB, or profile not found.

---

#### `GET /api/card-backs/:filename`
Serves an uploaded custom card back image (`png`, `jpg`, or `webp`) with `Cache-Control: public, max-age=31536000`.

**Errors**
- `404 Not Found`: File not found or invalid filename.

---

### Statistics, Game History & Backup

#### `GET /api/stats`
Returns aggregated player and team leaderboards.

**Response `200 OK`**
```json
{
  "players": [ ... ],
  "teams": [ ... ]
}
```
- `players`: `PlayerProfileSummary[]` sorted by total wins, then games played (includes games with bots).
- `teams`: `TeamGameStats[]` sorted by wins, then games played (human-only partnerships).

---

#### `GET /api/games`
Returns up to the 100 most recent completed `GameRecord` entries (newest first).

**Response `200 OK`**
```json
{
  "games": [ ... ]
}
```

---

#### `GET /api/games/:id`
Returns a single completed `GameRecord` including per-seat breakdown, dealt card distributions, and hand history.

**Response `200 OK`**
```json
{
  "game": { ... }
}
```

**Errors**
- `404 Not Found`: Game not found.

---

#### `GET /api/backup`
Downloads the complete persistent store (`profiles`, `teams`, `games`) as `spadesnight-backup.json`.

---

### Rooms & Lobbies

#### `GET /api/rooms`
Lists active rooms/lobbies for the landing page browser.

**Response `200 OK`**
```json
{
  "rooms": [
    {
      "roomCode": "ABC123",
      "gameType": "spades",
      "status": "LOBBY",
      "seatedCount": 2,
      "openSeats": 2,
      "players": ["Chris", "Alex"]
    }
  ]
}
```

---

#### `POST /api/rooms`
Creates a new room.

**Request Body**
```json
{
  "hostUserId": "uuid",
  "gameType": "spades",
  "rules": { ... }
}
```
- `gameType`: `'spades' | 'euchre'` (defaults to `'spades'`)
- `rules`: Optional `GameRulesConfig` validated against `GameRulesSchema`

**Response `200 OK`**
```json
{
  "roomCode": "ABC123",
  "gameType": "spades"
}
```

---

#### `GET /api/rooms/:code`
Checks whether a room exists and returns its summary.

**Response `200 OK`**
```json
{
  "roomCode": "ABC123",
  "status": "LOBBY",
  "gameType": "spades"
}
```

**Errors**
- `404 Not Found`: Room not found.

---

## WebSocket Protocol (`GET /ws`)

All messages are JSON-encoded objects with a `type` discriminator.

### Client → Server (`ClientMessage`)

| Type | Payload Fields | Description |
| --- | --- | --- |
| `JOIN_ROOM` | `roomCode`, `userId`, `displayName`, `reconnectToken?` | Join a room or reclaim an existing/bot-replaced seat |
| `CLAIM_SEAT` | `seat` (`0..3`) | Claim an open, bot, or disconnected seat |
| `TOGGLE_BOT` | `seat`, `enabled` (`boolean`) | Host-only: add/remove a bot or replace a disconnected player |
| `KICK_TO_BOT` | `seat` | Host-only: kick a connected player and replace with a bot |
| `UPDATE_RULES` | `rules` (`GameRulesConfig`) | Host-only in lobby: update house rules |
| `START_GAME` | — | Host-only: auto-fill empty seats with bots and start game |
| `NEXT_HAND` | — | Mark current seat ready for the next hand |
| `GAME_ACTION` | `action` (`SpadesAction \| EuchreAction`) | Submit bid, trump call, discard, card play, or trick claim |
| `RTC_SIGNAL` | `targetUserId`, `signal` (`offer \| answer \| ice`) | Relay WebRTC SDP/ICE signaling to a peer |
| `MEDIA_STATE` | `camEnabled`, `micEnabled` | Broadcast camera/mic mute state to the room |
| `SOUNDBOARD_PLAY` | `clipId` | Broadcast a soundboard audio/video clip to all players |
| `NUDGE_PLAYER` | `targetSeat` | Nudge a seated player |
| `BREAK_TIME` | `active` (`boolean`) | Toggle Break Time overlay for all players |
| `PING` | — | Keepalive heartbeat (server replies with `PONG`) |

### Server → Client (`ServerMessage`)

| Type | Payload Fields | Description |
| --- | --- | --- |
| `ROOM_STATE` | `state` (`ProjectedRoomState`) | Full projected room and game state for the viewer's seat |
| `RECONNECT_TOKEN` | `token`, `seat` | Token stored client-side to reclaim the seat on reconnect |
| `RTC_SIGNAL` | `fromUserId`, `signal` | Relayed WebRTC SDP/ICE signal |
| `MEDIA_STATE` | `userId`, `camEnabled`, `micEnabled` | Peer camera/mic state (also replayed on join) |
| `SOUNDBOARD_PLAY` | `clipId`, `fromUserId`, `displayName` | Trigger soundboard clip playback |
| `NUDGE_PLAYER` | `targetSeat`, `fromUserId`, `displayName` | Trigger nudge sound and overlay |
| `BREAK_TIME` | `active`, `byDisplayName` | Sync Break Time state |
| `ERROR` | `code`, `message` | Operation or validation error |
| `PONG` | — | Heartbeat response to `PING` |
