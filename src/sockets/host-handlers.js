import crypto from "crypto";
import { HOST_PIN, PIN_MAX_TRIES, PIN_FAIL_DELAY, CHOICES, MAX_NAME } from "../config.js";
import { safeObj, asStr, asInt, guard } from "../game/validation.js";
import { scoreChoiceRound } from "../game/scoring.js";

export function registerHostHandlers(socket, local, game, io, setRoom) {
  const { round, tables, hostTokens, revokedTokens, history, choiceScores, choiceHistory, archiveRound, broadcast, stateFor, pageCount, connectedCount, sendYou, uniqueName } = game;
  const nowMono = () => performance.now();
  // --- YONETICI giris (PIN deneme sinirlamasi ile)
  socket.on("host:login", guard("host:login", (payload, cb) => {
    const { pin, token } = safeObj(payload);
    const tk = asStr(token, 64);

    // Gecerli oturum token'i varsa PIN sorulmaz.
    if (tk && hostTokens.has(tk)) {
      local.role = "host"; setRoom(socket, "host");
      cb && cb({ ok: true, token: tk });
      socket.emit("state", stateFor("host"));
      return;
    }
    // Token verilmis ama gecersiz: istemci bunu ayirt edip PIN ekranina donmeli.
    if (tk && !pin) return cb && cb({ ok: false, reason: "token", error: "Oturum düştü" });

    if (local.pinFails >= PIN_MAX_TRIES) {
      return cb && cb({ ok: false, reason: "locked",
                        error: "Çok fazla deneme. Sayfayı yenileyip tekrar dene." });
    }
    if (String(pin) !== HOST_PIN) {
      local.pinFails += 1;
      return setTimeout(() => cb && cb({ ok: false, reason: "pin", error: "Hatalı PIN" }),
                        PIN_FAIL_DELAY);
    }

    local.pinFails = 0;
    const t = crypto.randomBytes(16).toString("hex");
    hostTokens.add(t);
    local.role = "host"; setRoom(socket, "host");
    cb && cb({ ok: true, token: t });
    socket.emit("state", stateFor("host"));
  }));

  // ----------------------------------------------------------- yonetici
  const isHost = (cb) => {
    if (local.role !== "host") { cb && cb({ ok: false, error: "Yetki yok" }); return false; }
    return true;
  };

  socket.on("host:setMode", guard("host:setMode", (payload, cb) => {
    const { mode } = safeObj(payload);
    if (!isHost(cb)) return;
    if (round.open) return cb && cb({ ok: false, reason: "open" });
    if (!["buzzer", "answer", "choice"].includes(mode)) return cb && cb({ ok: false });
    archiveRound();
    round.mode = mode; game.boardView = "round";
    round.correctChoice = null; round.scored = false;
    round.revealed = false; round.openedAt = null; round.expected = 0;
    round.page = 0; round.entries = [];
    io.emit("round:reset"); broadcast();
    cb && cb({ ok: true, mode: round.mode });
  }));

  // Host, yalnizca secmeli tur kapali ve gosterilmemisken dogru siki belirler.
  socket.on("host:setCorrect", guard("host:setCorrect", (payload, cb) => {
    if (!isHost(cb)) return;
    if (round.mode !== "choice" || round.open || round.revealed || round.entries.length)
      return cb && cb({ ok: false, reason: "state", error: "Şu anda doğru şık değiştirilemez" });
    const choice = safeObj(payload).choice;
    if (!CHOICES.includes(choice)) return cb && cb({ ok: false, reason: "invalid" });
    round.correctChoice = choice;
    broadcast();
    cb && cb({ ok: true });
  }));

  socket.on("host:open", guard("host:open", (payload, cb) => {
    if (!isHost(cb)) return;
    if (round.open) return cb && cb({ ok: true, already: true, roundId: round.id });
    if (round.mode === "choice" && round.revealed)
      return cb && cb({ ok: false, reason: "next", error: "Önce Sonraki Soru ile yeni tura geç" });
    if (round.mode === "choice" && !CHOICES.includes(round.correctChoice))
      return cb && cb({ ok: false, reason: "correct", error: "Önce doğru şıkkı seç" });
    archiveRound();
    round.id += 1;
    round.open = true; round.revealed = false; round.scored = false; game.boardView = "round";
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
    if (round.mode !== "answer" && round.mode !== "choice")
      return cb && cb({ ok: false, reason: "mode" });
    // Ayni kilitle komutu iki kez gelirse puanlar iki kez eklenemez.
    if (round.revealed) return cb && cb({ ok: true, already: true, count: round.entries.length });
    if (!round.open) return cb && cb({ ok: false, reason: "closed" });
    round.open = false; round.revealed = true; round.page = 0;
    if (round.mode === "choice" && !round.scored) {
      scoreChoiceRound(round, choiceScores, choiceHistory);
    }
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
    if (round.open) return cb && cb({ ok: false, reason: "open", error: "Önce turu kilitle" });
    archiveRound();
    round.open = false; round.revealed = false; game.boardView = "round";
    round.openedAt = null; round.expected = 0; round.page = 0; round.entries = [];
    round.correctChoice = null; round.scored = false;
    io.emit("round:reset"); broadcast();
    cb && cb({ ok: true });
  }));

  socket.on("host:showScores", guard("host:showScores", (payload, cb) => {
    if (!isHost(cb)) return;
    if (round.open) return cb && cb({ ok: false, reason: "open", error: "Önce turu kilitle" });
    const show = safeObj(payload).show;
    if (typeof show !== "boolean") return cb && cb({ ok: false, reason: "invalid" });
    game.boardView = show ? "scores" : "round";
    broadcast();
    cb && cb({ ok: true, boardView: game.boardView });
  }));

  socket.on("host:newEvent", guard("host:newEvent", (payload, cb) => {
    if (!isHost(cb)) return;
    if (round.open) return cb && cb({ ok: false, reason: "open", error: "Tur açıkken yeni etkinlik başlatılamaz" });
    if (safeObj(payload).confirm !== "YENI_ETKINLIK")
      return cb && cb({ ok: false, reason: "confirm" });
    // Her yeni etkinlik yeni katilim demektir: eski takimlar, isimler ve tokenlar
    // artik gecerli degil. Tek bir sunucu olayiyla butun bagli telefonlari
    // isim ekranina dondur; cevrimdisi telefonlarin tokenlari da iptal edilir.
    for (const t of tables.values()) revokedTokens.add(t.token);
    tables.clear();
    choiceScores.clear(); choiceHistory.length = 0; history.length = 0;
    game.eventNumber += 1;
    round.id += 1; // eski cevabın gecikmiş ACK'ı yeni etkinliği etkilemesin
    round.open = false; round.revealed = false; round.openedAt = null;
    round.expected = 0; round.page = 0; round.entries = [];
    round.correctChoice = null; round.scored = false; game.boardView = "round";
    io.to("players").emit("event:restart", { eventNumber: game.eventNumber });
    io.emit("round:reset"); broadcast();
    cb && cb({ ok: true, eventNumber: game.eventNumber });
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
    choiceScores.delete(tableId);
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

}
