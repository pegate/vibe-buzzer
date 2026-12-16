# Architecture

```mermaid
flowchart LR
  P[Player /] -->|join and answer| S[Socket.IO handlers]
  H[Host /host] -->|PIN and round controls| S
  S --> G[Game state and scoring in RAM]
  G -->|role specific state| S
  S --> B[Board /board]
  H -->|authorized download| E[Export route]
  G --> E
```

`src/server.js` starts Express and Socket.IO and mounts HTTP routes. `src/config.js` defines environment settings and game limits. `src/game/state.js` owns teams, tokens, the active round, history, leaderboard, and role specific views. `src/game/scoring.js` applies multiple choice points. `src/game/validation.js` validates messages and guards handlers. `src/sockets/connection.js` manages socket roles and rooms; `player-handlers.js` and `host-handlers.js` handle their events. `src/routes/export.js` serves authorized CSV/JSON, and `qr.js` generates the join QR code.

`public/player/`, `public/host/`, and `public/board/` hold the interfaces. Shared CSS and logo retain their public paths. Browser JavaScript remains inline in each HTML file to preserve the working vanilla JavaScript screens. `test/` contains automated checks; `docs/` contains usage and architecture notes.

## Data flow and round lifecycle

1. A player joins through the QR link and sends a name or saved token. The server records the team and sends its own session data.
2. The host logs in with a PIN, chooses a mode, and sets a correct option if needed.
3. On opening a round, the server fixes the initial team count and starts a monotonic timer.
4. A player submits. The server checks role, round ID, mode, and payload, accepts the first submission, and timestamps it.
5. The server emits separate state views: full entries to the host, progress to the board before reveal, and no other teams' answers to players. Each player receives its own answer through the `you` event.
6. The host locks and reveals. Multiple choice points are applied once. The host can page results, show the leaderboard, continue to another question, or start a new event.

State is in memory for one server process. Up to 60 archived rounds are kept. Saved team tokens support reconnection after restart; an unfinished round, scores, and history do not survive it. New event clears teams, points, and history.

## Presentation path

Start at `src/server.js`, show `src/sockets/connection.js` and a player submission handler, then follow the answer into `src/game/state.js` and its role filtered view. End at the host reveal handler, `src/game/scoring.js`, and the board. This traces one answer through all three screens.
