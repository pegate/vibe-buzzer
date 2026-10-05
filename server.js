// The Vibe Project — QuizNight canli buzzer sunucusu (V1.1)
// Tek servis: Express statik dosyalari + Socket.IO gercek zamanli buzzer.
// Basis sirasi SUNUCU saatiyle damgalanir (adalet icin).
//
// V1.1 eklenenleri:
//  - roundId: her tur benzersiz; eski turdan gecikmis buzz reddedilir
//  - reconnect: oyuncu token, host token ile otomatik geri doner
//  - join idempotency: ayni socket ikinci masa yaratmaz
//  - "turu ac" guvenligi: tur zaten acikken sira silinmez
//  - CORS same-origin

import express from "express";
import { createServer } from "http";
import { Server } from "socket.io";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import crypto from "crypto";
import QRCode from "qrcode";

const __dirname = dirname(fileURLToPath(import.meta.url));
const app = express();
const httpServer = createServer(app);
// CORS: ayni kokene izin ver (acik "*" yerine). Ters proxy arkasinda da calisir.
const io = new Server(httpServer, { cors: { origin: true, credentials: true } });

const PORT = process.env.PORT || 3000;
const HOST_PIN = String(process.env.HOST_PIN || "4826"); // sayisal varsayilan
const MAX_TABLES = Number(process.env.MAX_TABLES || 60);

app.use(express.static(join(__dirname, "public")));
app.get("/host", (_, res) => res.sendFile(join(__dirname, "public", "host.html")));
app.get("/board", (_, res) => res.sendFile(join(__dirname, "public", "board.html")));
app.get("/health", (_, res) => res.send("ok"));
app.get("/qr", async (req, res) => {
  const text = req.query.text || `${req.protocol}://${req.get("host")}/`;
  try {
    const url = await QRCode.toDataURL(text, { errorCorrectionLevel: "H", margin: 1, width: 720,
      color: { dark: "#140d24", light: "#ffffff" } });
    res.json({ url, text });
  } catch (e) { res.status(500).json({ error: String(e) }); }
});

// ----------------------------------------------------------------- durum
/*
  tables: Map<tableId, {id,name,token,connected,sockets:Set}>
  round:  { id:number, open:bool, openedAt:number|null, buzzes:[{tableId,name,order,ms}] }
*/
const tables = new Map();
const round = { id: 0, open: false, openedAt: null, buzzes: [] };
const hostTokens = new Set(); // gecerli yonetici oturum token'lari

function publicTables() {
  return [...tables.values()]
    .map((t) => ({ id: t.id, name: t.name, connected: t.connected }))
    .sort((a, b) => a.name.localeCompare(b.name, "tr"));
}
function stateForClients() {
  return {
    roundId: round.id,
    open: round.open,
    buzzes: round.buzzes,
    tables: publicTables(),
    connectedCount: [...tables.values()].filter((t) => t.connected).length,
    totalCount: tables.size,
  };
}
function broadcast() { io.emit("state", stateForClients()); }
function hasBuzzed(id) { return round.buzzes.some((b) => b.tableId === id); }

// isim benzersizlestir (ayni ad varsa " 2", " 3" ekle)
function uniqueName(raw, exceptId = null) {
  let base = (raw || "").trim().slice(0, 24) || "Masa";
  const taken = (n) => [...tables.values()].some(
    (t) => t.id !== exceptId && t.name.toLocaleLowerCase("tr") === n.toLocaleLowerCase("tr"));
  if (!taken(base)) return base;
  let i = 2; while (taken(`${base} ${i}`)) i++;
  return `${base} ${i}`;
}

// ----------------------------------------------------------------- socket
io.on("connection", (socket) => {
  let role = null;
  let myTableId = null;

  socket.emit("state", stateForClients());

  // --- OYUNCU katilir / token ile geri doner (idempotent)
  socket.on("join", ({ name, token } = {}, cb) => {
    role = "player";

    // bu socket zaten bir masaya bagliysa yeni masa yaratma
    if (myTableId && tables.has(myTableId)) {
      const t = tables.get(myTableId);
      if (name && name.trim()) t.name = uniqueName(name, t.id);
      return reply(t);
    }

    let table = token ? [...tables.values()].find((t) => t.token === token) : null;
    if (table) {
      if (name && name.trim()) table.name = uniqueName(name, table.id);
    } else {
      if (tables.size >= MAX_TABLES) return cb && cb({ ok: false, error: "Masa limiti dolu" });
      const id = crypto.randomUUID();
      const newToken = crypto.randomBytes(16).toString("hex");
      table = { id, name: uniqueName(name), token: newToken, connected: true, sockets: new Set() };
      tables.set(id, table);
    }
    table.connected = true;
    table.sockets.add(socket.id);
    myTableId = table.id;
    socket.join("players");
    reply(table);
    broadcast();

    function reply(t) {
      cb && cb({
        ok: true, token: t.token, tableId: t.id, name: t.name,
        roundId: round.id, open: round.open,
        buzzedOrder: round.buzzes.find((b) => b.tableId === t.id)?.order ?? null,
      });
    }
  });

  socket.on("board:hello", () => {
    role = "board"; socket.join("board"); socket.emit("state", stateForClients());
  });

  // --- YONETICI giris: PIN dogruysa oturum token'i ver (reconnect icin)
  socket.on("host:login", ({ pin, token } = {}, cb) => {
    if (token && hostTokens.has(token)) {
      role = "host"; socket.join("host");
      cb && cb({ ok: true, token }); socket.emit("state", stateForClients()); return;
    }
    if (String(pin) === HOST_PIN) {
      const t = crypto.randomBytes(16).toString("hex");
      hostTokens.add(t);
      role = "host"; socket.join("host");
      cb && cb({ ok: true, token: t }); socket.emit("state", stateForClients());
    } else cb && cb({ ok: false, error: "Hatalı PIN" });
  });

  // --- BUZZ: tur acik + dogru roundId + daha basmamis
  socket.on("buzz", ({ roundId } = {}, cb) => {
    if (role !== "player" || !myTableId) return cb && cb({ ok: false });
    if (!round.open) return cb && cb({ ok: false, reason: "closed" });
    if (roundId !== undefined && roundId !== round.id) return cb && cb({ ok: false, reason: "stale" });
    if (hasBuzzed(myTableId))
      return cb && cb({ ok: true, order: round.buzzes.find((b) => b.tableId === myTableId).order });
    const table = tables.get(myTableId);
    if (!table) return cb && cb({ ok: false });
    const order = round.buzzes.length + 1;
    round.buzzes.push({ tableId: myTableId, name: table.name, order, ms: Date.now() - round.openedAt });
    cb && cb({ ok: true, order, roundId: round.id });
    broadcast();
  });

  // --- YONETICI kontrolleri (hepsi rol kontrollu)
  socket.on("host:open", () => {
    if (role !== "host") return;
    if (round.open) return;              // zaten acik -> sirayi KORU, hicbir sey yapma
    round.id += 1; round.open = true; round.openedAt = Date.now(); round.buzzes = [];
    io.emit("round:open", { roundId: round.id });
    broadcast();
  });
  socket.on("host:lock", () => {        // basisi durdur, sirayi ekranda tut
    if (role !== "host") return;
    round.open = false;
    io.emit("round:lock"); broadcast();
  });
  socket.on("host:next", () => {        // yeni tura hazirla (sirayi temizle)
    if (role !== "host") return;
    round.open = false; round.openedAt = null; round.buzzes = [];
    io.emit("round:reset"); broadcast();
  });
  socket.on("host:removeTable", ({ tableId } = {}) => {
    if (role !== "host") return;
    tables.delete(tableId);
    round.buzzes = round.buzzes.filter((b) => b.tableId !== tableId);
    broadcast();
  });
  socket.on("host:renameTable", ({ tableId, name } = {}) => {
    if (role !== "host") return;
    const t = tables.get(tableId);
    if (t && name && name.trim()) { t.name = uniqueName(name, t.id); broadcast(); }
  });

  socket.on("disconnect", () => {
    if (role === "player" && myTableId) {
      const t = tables.get(myTableId);
      if (t) { t.sockets.delete(socket.id); if (t.sockets.size === 0) t.connected = false; broadcast(); }
    }
  });
});

httpServer.listen(PORT, () => {
  console.log(`\n  The Vibe Project — Buzzer (V1.1)`);
  console.log(`  Oyuncu : http://localhost:${PORT}/`);
  console.log(`  Sunum  : http://localhost:${PORT}/board`);
  console.log(`  Yonetici: http://localhost:${PORT}/host  (PIN: ${HOST_PIN})\n`);
});
