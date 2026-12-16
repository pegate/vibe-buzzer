# The Vibe Project QuizNight Platform

A browser based, real time quiz system for a university final project. It began as **Vibe Buzzer** and grew into a full QuizNight platform. The repository, npm package, deployment, and URLs retain their existing names.

## Modes and interfaces

| Mode | Player action | Scoring |
| --- | --- | --- |
| Written answer | Submit one final text answer | Host reviews responses; no automatic points |
| Buzzer | Press first, then answer aloud | Host judges aloud; no automatic points |
| Multiple choice | Select A, B, C, or D | Correct answers earn 10/8/8/7 points by accepted order |

| Screen | URL | Purpose |
| --- | --- | --- |
| Player | `/` | Join by QR code, reconnect, and respond |
| Host | `/host` | PIN protected round, team, leaderboard, and export controls |
| Board | `/board` | Projection of progress, results, and leaderboard |

Socket.IO synchronizes the screens. The server validates submissions, records response times, controls answer visibility, and exports CSV or JSON results.

## Technology and structure

Node.js, Express, Socket.IO, vanilla JavaScript, HTML, and CSS. `src/server.js` starts the service. `src/config.js` holds settings. `src/game/` holds state, validation, and scoring. `src/sockets/` handles role specific events. `src/routes/` holds QR and export routes. The three screens are under `public/player/`, `public/host/`, and `public/board/`. Automated checks are in `test/`.

See [architecture](docs/ARCHITECTURE.md), [user guide](docs/USER_GUIDE.md), and [testing](docs/TESTING.md).

## Local installation

Requires Node.js 18 or later.

```bash
npm ci
npm start
```

Open `http://localhost:3000/`, `/host`, and `/board`. Phones on the same network can use the host computer's network address. The default host PIN remains `4826`; configure `HOST_PIN` for an event.

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | HTTP port |
| `HOST_PIN` | `4826` | Host login PIN |
| `MAX_TABLES` | `60` | Team limit |

Railway can deploy the GitHub repository as a Node.js service with `npm start`; set the same environment variables there. Existing deployment URLs need no change.

```bash
npm test
npm run test:modals
```

`npm test` runs simulation, hardening, and multiple choice checks on isolated servers. The modal test requires Chromium. Other test commands and their prerequisites are documented in [testing](docs/TESTING.md).

## Links

- Live application: add the existing Railway URL here
- Host panel: add the existing Railway URL with `/host` here
- GitHub repository: https://github.com/pegate/vibe-buzzer

## Academic context and known limits

This project demonstrates a real time, role based event flow in a 5–10 minute presentation: player input, server validation and timing, host control, and board output. State lives in one Node.js process. A restart clears the active round, scores, and history; saved phone tokens can recreate team sessions. The service is intended for one active event and one server instance. Rehearse with actual phones and the projector before a live demonstration.
