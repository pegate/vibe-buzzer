// The Vibe Project — QuizNight canli yarisma sunucusu (V2.1)
// Tek servis: Express statik dosyalari + Socket.IO gercek zamanli oyun.
// Siralama her zaman SUNUCU saatiyle damgalanir (adalet icin).
//
// Modlar:
//   answer  -> takimlar cevabi YAZAR; cevaplar host "goster" diyene kadar
//              projeksiyona HIC gonderilmez (kopya olmasin)
//   buzzer  -> en hizli basan (rafta duruyor, host secebilir)
//
// V2.1 — canli etkinlik sertlestirmesi:
//   - gelen her mesaj dogrulanir; bozuk mesaj sunucuyu DUSUREMEZ
//   - hicbir handler istisnasi sureci oldurmez (guard + son care yakalayici)
//   - roundId artik ZORUNLU (eksik gonderen istemci turu atlayamaz)
//   - submit sirasi: once "zaten cevapladi mi" -> ACK kaybolsa bile oyuncu ogrenir
//   - host'un verdigi takim adi, oyuncu yeniden baglaninca geri DONMEZ
//   - sayac paydasi tur basinda sabitlenir ("2 / 1" sacmaligi olmaz)
//   - PIN deneme sinirlamasi; PIN loga yazilmaz
//   - gecen sure monotonik saatle olculur (sistem saati oynarsa etkilenmez)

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
const io = new Server(httpServer, { cors: { origin: true, credentials: true } });

const PORT = process.env.PORT || 3000;
const HOST_PIN = String(process.env.HOST_PIN || "4826");
const MAX_TABLES = Number(process.env.MAX_TABLES || 60);
const MAX_ANSWER = 120;   // uzun cevaplara yeter, tasmayi da engeller
const MAX_NAME = 24;
const PAGE_SIZE = 6;      // 720p projeksiyonda tasmadan sigan takim sayisi

// --- PIN deneme sinirlamasi (soket bazli)
const PIN_MAX_TRIES = 6;        // bu soketten en fazla kac deneme
const PIN_FAIL_DELAY = 400;     // her hatali denemeden sonra bekletme (ms)

// ----------------------------------------------------------------- yardimcilar
// Gelen mesaj obje degilse bos obje ver: destructuring asla patlamaz.
const safeObj = (v) => (v !== null && typeof v === "object" && !Array.isArray(v) ? v : {});
const asStr = (v, max) => (typeof v === "string" ? v.slice(0, max) : null);
const asInt = (v) => (Number.isInteger(v) ? v : null);

// Her socket handler'ini sarar: icerde ne patlarsa patlasin surec olmez.
function guard(name, fn) {
  return (...args) => {
    const cb = typeof args[args.length - 1] === "function" ? args[args.length - 1] : null;
    try {
      return fn(...args);
    } catch (err) {
      console.error(`[handler hatasi: ${name}]`, err?.message || err);
      try { cb && cb({ ok: false, error: "Sunucu hatası" }); } catch {}
    }
  };
}

// Son care: beklenmedik bir istisna canli etkinligi yarida kesmesin.
process.on("uncaughtException", (err) => console.error("[yakalanmamis istisna]", err));
process.on("unhandledRejection", (err) => console.error("[yakalanmamis promise]", err));

// Gecen sureyi monotonik saatle olcuyoruz; sistem saati degisse bile bozulmaz.
const nowMono = () => performance.now();

// ----------------------------------------------------------------- http
app.use(express.static(join(__dirname, "public")));
app.get("/host", (_, res) => res.sendFile(join(__dirname, "public", "host.html")));
app.get("/board", (_, res) => res.sendFile(join(__dirname, "public", "board.html")));
app.get("/health", (_, res) => res.send("ok"));
// Cevaplarin disa aktarimi — yalnizca gecerli host oturumu indirebilir.
app.get("/export", (req, res) => {
  const token = typeof req.query.token === "string" ? req.query.token : "";
  if (!hostTokens.has(token)) return res.status(403).send("Yetki yok");

  // su anki tur henuz arsivlenmediyse onu da ekle
  const all = [...history];
  if (round.entries.length) {
    all.push({
      roundId: round.id, mode: round.mode, at: new Date().toISOString(),
      entries: round.entries.map(({ order, name, ms, text }) => ({ order, name, ms, text })),
    });
  }

  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");

  if (req.query.format === "json") {
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="quiznight-${stamp}.json"`);
    return res.send(JSON.stringify(all, null, 2));
  }

  // CSV: Excel'in Turkce karakterleri dogru okumasi icin BOM + noktali virgul
  const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const rows = [["tur", "mod", "zaman", "sira", "takim", "cevap", "saniye"].join(";")];
  for (const r of all) {
    for (const e of r.entries) {
      rows.push([r.roundId, r.mode, r.at, e.order, e.name, e.text ?? "", (e.ms / 1000).toFixed(2)]
        .map(esc).join(";"));
    }
  }
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="quiznight-${stamp}.csv"`);
  res.send("\uFEFF" + rows.join("\r\n"));
});

app.get("/qr", async (req, res) => {
  const text = typeof req.query.text === "string"
    ? req.query.text.slice(0, 300)
    : `${req.protocol}://${req.get("host")}/`;
  try {
    const url = await QRCode.toDataURL(text, {
      errorCorrectionLevel: "H", margin: 1, width: 720,
      color: { dark: "#140d24", light: "#ffffff" },
    });
    res.json({ url, text });
  } catch (e) { res.status(500).json({ error: "QR üretilemedi" }); }
});

// ----------------------------------------------------------------- durum
/*
  tables: Map<tableId, {id,name,token,connected,sockets:Set}>
  round:  { id, mode, open, revealed, openedAt, expected, page,
            entries:[{tableId,name,order,ms,text}] }   text: buzzer modunda null
*/
const tables = new Map();
const round = {
  id: 0, mode: "answer", open: false, revealed: false,
  openedAt: null, expected: 0, page: 0, entries: [],
};
const hostTokens = new Set();
// Host'un sildigi masalarin token'lari; eski telefon geri gelip masayi yeniden kurmasin.
const revokedTokens = new Set();

// Tamamlanan turlarin kaydi. Puan itirazi olursa ya da sunucu takilirsa
// elinde yazili kayit kalsin diye tutuluyor; /export ile indirilir.
const history = [];
const MAX_HISTORY = 60;

function archiveRound() {
  if (!round.entries.length) return;
  history.push({
    roundId: round.id,
    mode: round.mode,
    at: new Date().toISOString(),
    entries: round.entries.map(({ order, name, ms, text }) => ({ order, name, ms, text })),
  });
  while (history.length > MAX_HISTORY) history.shift();
}

const publicTables = () =>
  [...tables.values()]
    .map((t) => ({ id: t.id, name: t.name, connected: t.connected }))
    .sort((a, b) => a.name.localeCompare(b.name, "tr"));

const connectedCount = () => [...tables.values()].filter((t) => t.connected).length;
const pageCount = () => Math.max(1, Math.ceil(round.entries.length / PAGE_SIZE));

// Payda: tur basinda sabitlenir. Cevaplayan biri koparsa "2 / 1" gibi
// sacma bir sayac cikmasin diye cevap sayisindan asagi inemez.
const expectedCount = () =>
  Math.max(round.expected, round.entries.length, round.open ? connectedCount() : 0);

// Cevaplar role gore kisilir: host her zaman gorur, projeksiyon ancak
// "goster" dendiginde gorur, oyuncuya hic gitmez.
function stateFor(role) {
  const base = {
    mode: round.mode, roundId: round.id, open: round.open, revealed: round.revealed,
    answered: round.entries.length, expected: expectedCount(),
    tables: publicTables(), connectedCount: connectedCount(), totalCount: tables.size,
    page: round.page, pageCount: pageCount(), pageSize: PAGE_SIZE,
    savedRounds: history.length,
  };
  if (role === "host") return { ...base, entries: round.entries };
  if (role === "board") {
    const safe = (round.mode === "answer" && !round.revealed)
      ? round.entries.map(({ tableId, name, order, ms }) => ({ tableId, name, order, ms }))
      : round.entries;
    return { ...base, entries: safe };
  }
  return { ...base, entries: [] };   // oyuncu: baskasinin cevabini hic almaz
}

function broadcast() {
  io.to("host").emit("state", stateFor("host"));
  io.to("board").emit("state", stateFor("board"));
  io.to("players").emit("state", stateFor("player"));
}

const entryOf = (id) => round.entries.find((e) => e.tableId === id) || null;

function youPayload(tableId) {
  const t = tables.get(tableId);
  const e = entryOf(tableId);
  return {
    roundId: round.id, mode: round.mode, open: round.open,
    name: t ? t.name : null,                       // host ismi degistirdiyse telefon da gunceller
    order: e ? e.order : null, ms: e ? e.ms : null, text: e ? e.text : null,
  };
}
function sendYou(tableId) {
  const t = tables.get(tableId);
  if (!t) return;
  const payload = youPayload(tableId);
  for (const sid of t.sockets) io.to(sid).emit("you", payload);
}

function uniqueName(raw, exceptId = null) {
  const base = (typeof raw === "string" ? raw : "").trim().slice(0, MAX_NAME) || "Masa";
  const taken = (n) => [...tables.values()].some(
    (t) => t.id !== exceptId && t.name.toLocaleLowerCase("tr") === n.toLocaleLowerCase("tr"));
  if (!taken(base)) return base;
  let i = 2; while (taken(`${base} ${i}`)) i++;
  return `${base} ${i}`;
}

// Bir soket ayni anda tek rolde olmali; yoksa hem board hem player yayinini alir.
function setRoom(socket, room) {
  for (const r of ["players", "board", "host"]) if (r !== room) socket.leave(r);
  socket.join(room);
}

// ----------------------------------------------------------------- socket
io.on("connection", (socket) => {
  let role = null;
  let myTableId = null;
  let pinFails = 0;

  socket.emit("state", stateFor("player"));

  // --- OYUNCU katilir / token ile geri doner (idempotent)
  socket.on("join", guard("join", (payload, cb) => {
    const { name, token } = safeObj(payload);
    const nm = asStr(name, MAX_NAME);
    const tk = asStr(token, 64);
    if (name != null && nm === null) return cb && cb({ ok: false, error: "Geçersiz takım adı" });
    if (token != null && tk === null) return cb && cb({ ok: false, error: "Geçersiz oturum" });

    if (tk && revokedTokens.has(tk))
      return cb && cb({ ok: false, reason: "removed", error: "Masanız silindi. Yeni takım adıyla katıl." });

    role = "player";

    // bu socket zaten bir masaya bagliysa yeni masa yaratma.
    // NOT: isim burada DEGISTIRILMEZ — host'un verdigi ad geri donmesin.
    if (myTableId && tables.has(myTableId)) return reply(tables.get(myTableId));

    let table = tk ? [...tables.values()].find((t) => t.token === tk) : null;

    // Sunucu yeniden baslamissa masa kaydi silinmis olur. Telefon elindeki
    // token+isimle geldiginde masayi AYNI token ile geri kurariz.
    if (!table && tk && /^[a-f0-9]{32}$/.test(tk)) {
      if (tables.size >= MAX_TABLES) return cb && cb({ ok: false, error: "Masa limiti dolu" });
      table = { id: crypto.randomUUID(), name: uniqueName(nm), token: tk,
                connected: true, sockets: new Set() };
      tables.set(table.id, table);
    }

    // Bilinen masaya token ile donus: isim KORUNUR.
    if (!table) {
      if (tables.size >= MAX_TABLES) return cb && cb({ ok: false, error: "Masa limiti dolu" });
      table = { id: crypto.randomUUID(), name: uniqueName(nm),
                token: crypto.randomBytes(16).toString("hex"),
                connected: true, sockets: new Set() };
      tables.set(table.id, table);
    }

    table.connected = true;
    table.sockets.add(socket.id);
    myTableId = table.id;
    setRoom(socket, "players");
    reply(table);
    broadcast();

    function reply(t) {
      const e = entryOf(t.id);
      cb && cb({
        ok: true, token: t.token, tableId: t.id, name: t.name,
        mode: round.mode, roundId: round.id, open: round.open,
        order: e ? e.order : null, ms: e ? e.ms : null, text: e ? e.text : null,
      });
    }
  }));

  socket.on("board:hello", guard("board:hello", () => {
    role = "board"; setRoom(socket, "board"); socket.emit("state", stateFor("board"));
  }));

  // --- YONETICI giris (PIN deneme sinirlamasi ile)
  socket.on("host:login", guard("host:login", (payload, cb) => {
    const { pin, token } = safeObj(payload);
    const tk = asStr(token, 64);

    // Gecerli oturum token'i varsa PIN sorulmaz.
    if (tk && hostTokens.has(tk)) {
      role = "host"; setRoom(socket, "host");
      cb && cb({ ok: true, token: tk });
      socket.emit("state", stateFor("host"));
      return;
    }
    // Token verilmis ama gecersiz: istemci bunu ayirt edip PIN ekranina donmeli.
    if (tk && !pin) return cb && cb({ ok: false, reason: "token", error: "Oturum düştü" });

    if (pinFails >= PIN_MAX_TRIES) {
      return cb && cb({ ok: false, reason: "locked",
                        error: "Çok fazla deneme. Sayfayı yenileyip tekrar dene." });
    }
    if (String(pin) !== HOST_PIN) {
      pinFails += 1;
      return setTimeout(() => cb && cb({ ok: false, reason: "pin", error: "Hatalı PIN" }),
                        PIN_FAIL_DELAY);
    }

    pinFails = 0;
    const t = crypto.randomBytes(16).toString("hex");
    hostTokens.add(t);
    role = "host"; setRoom(socket, "host");
    cb && cb({ ok: true, token: t });
    socket.emit("state", stateFor("host"));
  }));

  // --- BUZZ (buzzer modu)
  socket.on("buzz", guard("buzz", (payload, cb) => {
    const { roundId } = safeObj(payload);
    if (role !== "player" || !myTableId) return cb && cb({ ok: false });
    if (round.mode !== "buzzer") return cb && cb({ ok: false, reason: "mode" });
    if (asInt(roundId) !== round.id) return cb && cb({ ok: false, reason: "stale" });

    const mine = entryOf(myTableId);
    if (mine) return cb && cb({ ok: true, order: mine.order, ms: mine.ms, already: true });
    if (!round.open) return cb && cb({ ok: false, reason: "closed" });

    const table = tables.get(myTableId);
    if (!table) return cb && cb({ ok: false });
    const entry = { tableId: myTableId, name: table.name,
                    order: round.entries.length + 1,
                    ms: Math.round(nowMono() - round.openedAt), text: null };
    round.entries.push(entry);
    cb && cb({ ok: true, order: entry.order, ms: entry.ms, roundId: round.id });
    broadcast();
  }));

  // --- CEVAP GONDER (answer modu): tek sefer, geri alinamaz
  socket.on("submit", guard("submit", (payload, cb) => {
    const { roundId, text } = safeObj(payload);
    if (role !== "player" || !myTableId) return cb && cb({ ok: false });
    if (round.mode !== "answer") return cb && cb({ ok: false, reason: "mode" });
    if (asInt(roundId) !== round.id) return cb && cb({ ok: false, reason: "stale" });

    // ONCE kayit kontrolu: ilk cevap ulasmis ama ACK kaybolmussa, host turu
    // kapatmis olsa bile oyuncu cevabinin gectigini ogrenir.
    const mine = entryOf(myTableId);
    if (mine) return cb && cb({ ok: true, order: mine.order, ms: mine.ms, text: mine.text, already: true });

    if (!round.open) return cb && cb({ ok: false, reason: "closed" });

    const raw = asStr(text, MAX_ANSWER * 2);
    if (raw === null) return cb && cb({ ok: false, reason: "invalid" });
    const clean = raw.replace(/\s+/g, " ").trim().slice(0, MAX_ANSWER);
    if (!clean) return cb && cb({ ok: false, reason: "empty" });

    const table = tables.get(myTableId);
    if (!table) return cb && cb({ ok: false });
    const entry = { tableId: myTableId, name: table.name,
                    order: round.entries.length + 1,
                    ms: Math.round(nowMono() - round.openedAt), text: clean };
    round.entries.push(entry);
    cb && cb({ ok: true, order: entry.order, ms: entry.ms, text: clean, roundId: round.id });
    broadcast();
  }));

  // ----------------------------------------------------------- yonetici
  const isHost = (cb) => {
    if (role !== "host") { cb && cb({ ok: false, error: "Yetki yok" }); return false; }
    return true;
  };

  socket.on("host:setMode", guard("host:setMode", (payload, cb) => {
    const { mode } = safeObj(payload);
    if (!isHost(cb)) return;
    if (round.open) return cb && cb({ ok: false, reason: "open" });
    if (mode !== "buzzer" && mode !== "answer") return cb && cb({ ok: false });
    archiveRound();
    round.mode = mode;
    round.revealed = false; round.openedAt = null; round.expected = 0;
    round.page = 0; round.entries = [];
    io.emit("round:reset"); broadcast();
    cb && cb({ ok: true, mode: round.mode });
  }));

  socket.on("host:open", guard("host:open", (payload, cb) => {
    if (!isHost(cb)) return;
    if (round.open) return cb && cb({ ok: true, already: true, roundId: round.id });
    archiveRound();
    round.id += 1;
    round.open = true; round.revealed = false;
    round.openedAt = nowMono();
    round.expected = connectedCount();     // payda burada sabitlenir
    round.page = 0; round.entries = [];
    io.emit("round:open", { roundId: round.id, mode: round.mode });
    broadcast();
    cb && cb({ ok: true, roundId: round.id });
  }));

  socket.on("host:lock", guard("host:lock", (payload, cb) => {    // buzzer modu
    if (!isHost(cb)) return;
    round.open = false;
    io.emit("round:lock"); broadcast();
    cb && cb({ ok: true });
  }));

  socket.on("host:lockReveal", guard("host:lockReveal", (payload, cb) => {
    if (!isHost(cb)) return;
    const { roundId } = safeObj(payload);
    if (asInt(roundId) !== round.id) return cb && cb({ ok: false, reason: "stale" });
    round.open = false; round.revealed = true; round.page = 0;
    io.emit("round:lock"); broadcast();
    cb && cb({ ok: true, count: round.entries.length });
  }));

  socket.on("host:page", guard("host:page", (payload, cb) => {
    if (!isHost(cb)) return;
    const p = asInt(safeObj(payload).page);
    if (p === null) return cb && cb({ ok: false });
    round.page = Math.max(0, Math.min(p, pageCount() - 1));
    broadcast();
    cb && cb({ ok: true, page: round.page });
  }));

  socket.on("host:next", guard("host:next", (payload, cb) => {
    if (!isHost(cb)) return;
    const { roundId } = safeObj(payload);
    if (asInt(roundId) !== round.id) return cb && cb({ ok: false, reason: "stale" });
    archiveRound();
    round.open = false; round.revealed = false;
    round.openedAt = null; round.expected = 0; round.page = 0; round.entries = [];
    io.emit("round:reset"); broadcast();
    cb && cb({ ok: true });
  }));

  socket.on("host:removeTable", guard("host:removeTable", (payload, cb) => {
    if (!isHost(cb)) return;
    const tableId = asStr(safeObj(payload).tableId, 64);
    if (!tableId) return cb && cb({ ok: false });
    if (round.open) return cb && cb({ ok: false, reason: "open", error: "Tur açıkken masa silinemez" });
    const t = tables.get(tableId);
    if (t) {
      revokedTokens.add(t.token);
      for (const sid of t.sockets) io.to(sid).emit("table:removed");
    }
    tables.delete(tableId);
    round.entries = round.entries.filter((e) => e.tableId !== tableId);
    round.entries.forEach((e, i) => { e.order = i + 1; });
    round.page = Math.min(round.page, pageCount() - 1);
    broadcast();
    cb && cb({ ok: true });
  }));

  socket.on("host:renameTable", guard("host:renameTable", (payload, cb) => {
    if (!isHost(cb)) return;
    const { tableId, name } = safeObj(payload);
    const id = asStr(tableId, 64);
    const nm = asStr(name, MAX_NAME);
    const t = id ? tables.get(id) : null;
    if (!t || !nm || !nm.trim()) return cb && cb({ ok: false });
    t.name = uniqueName(nm, t.id);
    round.entries.forEach((e) => { if (e.tableId === t.id) e.name = t.name; });
    sendYou(t.id); broadcast();
    cb && cb({ ok: true, name: t.name });
  }));

  socket.on("disconnect", guard("disconnect", () => {
    if (role === "player" && myTableId) {
      const t = tables.get(myTableId);
      if (t) {
        t.sockets.delete(socket.id);
        if (t.sockets.size === 0) t.connected = false;
        broadcast();
      }
    }
  }));
});

httpServer.listen(PORT, () => {
  console.log(`\n  The Vibe Project — QuizNight (V2.1)`);
  console.log(`  Oyuncu  : http://localhost:${PORT}/`);
  console.log(`  Sunum   : http://localhost:${PORT}/board`);
  console.log(`  Yonetici: http://localhost:${PORT}/host`);
  console.log(`  (PIN ortam degiskeninden okunuyor, loga yazilmiyor)\n`);
});
