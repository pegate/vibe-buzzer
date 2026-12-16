# Testing

| Command/group | What it checks |
| --- | --- |
| `npm test` → `sim.mjs` | Written answers, timing, role visibility, reconnection, buzzer, round controls |
| `npm test` → `hardening.mjs` | Invalid messages, authentication, permissions, exports, team management |
| `npm test` → `choice.mjs` | Multiple choice, scoring, leaderboard, new event |
| `npm run test:modals` | Host dialogs in Chromium |
| `npm run test:visual`, `npm run test:maxlen` | Browser layout; require a running test server and configured Chromium |
| `npm run test:restart` | Restart recovery; requires a dedicated server on port 3000 and a Unix style restart script |

`npm test` starts and closes a separate server on a random port per group. Other scripts have additional prerequisites and can change event state; use a dedicated test server.

## Baseline

`npm ci` succeeded. `npm test` passed **34 simulation + 33 hardening + 47 multiple choice = 114 checks, 0 failures**. `npm run test:modals` could not launch: Chromium did not exist at `/usr/bin/chromium` on this Windows machine. It did not pass.

## Final results

After a fresh `npm ci`, `npm test` passed **34 simulation + 33 hardening + 47 multiple choice = 114 checks, 0 failures**. With `CHROMIUM_PATH` set to the installed Chrome executable, `npm run test:modals` passed **18/18**. Against a dedicated local server, `npm run test:maxlen` reported **0 px overflow** at 720p, 1080p, and XGA 4:3.

The HTTP smoke test returned `ok` at `/health`, HTTP 200 for `/`, `/host`, `/board`, `/qr`, `/style.css`, and `/logo.png`, and HTTP 403 for `/export` without a host token.

`npm run test:visual` could not execute: the existing script declares `const hs` twice, causing a JavaScript syntax error before browser launch. This is a pre-existing test script issue, not an application failure. `npm run test:restart` was not run because its `test/restart.sh` helper relies on Unix process utilities and a dedicated restartable server; this Windows environment does not provide those prerequisites.
