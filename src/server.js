import express from "express";
import { createServer } from "http";
import { Server } from "socket.io";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import { PORT } from "./config.js";
import { createGameState } from "./game/state.js";
import { registerConnections } from "./sockets/connection.js";
import { createExportRouter } from "./routes/export.js";
import { createQrRouter } from "./routes/qr.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const publicDir = join(root, "public");
const app = express();
const httpServer = createServer(app);
const io = new Server(httpServer, { cors: { origin: true, credentials: true } });
const game = createGameState(io);

process.on("uncaughtException", (err) => console.error("[yakalanmamis istisna]", err));
process.on("unhandledRejection", (err) => console.error("[yakalanmamis promise]", err));

app.get("/", (_, res) => res.sendFile(join(publicDir, "player", "index.html")));
app.get("/host", (_, res) => res.sendFile(join(publicDir, "host", "index.html")));
app.get("/board", (_, res) => res.sendFile(join(publicDir, "board", "index.html")));
app.use(express.static(publicDir));
app.get("/health", (_, res) => res.send("ok"));
app.use(createExportRouter(game));
app.use(createQrRouter());

registerConnections(io, game);

httpServer.listen(PORT, () => {
  console.log(`\n  The Vibe Project — QuizNight (V2.4 Çoktan Seçmeli)`);
  console.log(`  Oyuncu  : http://localhost:${PORT}/`);
  console.log(`  Sunum   : http://localhost:${PORT}/board`);
  console.log(`  Yonetici: http://localhost:${PORT}/host`);
  console.log(`  (PIN ortam degiskeninden okunuyor, loga yazilmiyor)\n`);
});
