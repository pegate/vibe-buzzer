import crypto from "crypto";
import { MAX_NAME, MAX_TABLES, MAX_ANSWER, CHOICES } from "../config.js";
import { safeObj, asStr, asInt, guard } from "../game/validation.js";

export function registerPlayerHandlers(socket, local, game, io, setRoom) {
  const { tables, revokedTokens, round, uniqueName, entryOf, broadcast } = game;
  const nowMono = () => performance.now();
  // --- OYUNCU katilir / token ile geri doner (idempotent)
  socket.on("join", guard("join", (payload, cb) => {
    const { name, token } = safeObj(payload);
    const nm = asStr(name, MAX_NAME);
    const tk = asStr(token, 64);
    if (name != null && nm === null) return cb && cb({ ok: false, error: "Geçersiz takım adı" });
    if (token != null && tk === null) return cb && cb({ ok: false, error: "Geçersiz oturum" });

    if (tk && revokedTokens.has(tk))
      return cb && cb({ ok: false, reason: "removed", error: "Masanız silindi. Yeni takım adıyla katıl." });

    if (local.role === "host")
      return cb && cb({ ok: false, error: "Bu bağlantının rolü değiştirilemez" });
    local.role = "player";

    // bu socket zaten bir masaya bagliysa yeni masa yaratma.
    // NOT: isim burada DEGISTIRILMEZ — host'un verdigi ad geri donmesin.
    if (local.myTableId && tables.has(local.myTableId)) return reply(tables.get(local.myTableId));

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
    local.myTableId = table.id;
    setRoom(socket, "players");
    reply(table);
    broadcast();

    function reply(t) {
      const e = entryOf(t.id);
      cb && cb({
        ok: true, token: t.token, tableId: t.id, name: t.name,
        mode: round.mode, roundId: round.id, open: round.open,
        order: e ? e.order : null, ms: e ? e.ms : null, text: e ? e.text : null,
        choice: e ? e.choice ?? null : null,
      });
    }
  }));

  // --- BUZZ (buzzer modu)
  socket.on("buzz", guard("buzz", (payload, cb) => {
    const { roundId } = safeObj(payload);
    if (local.role !== "player" || !local.myTableId) return cb && cb({ ok: false });
    if (round.mode !== "buzzer") return cb && cb({ ok: false, reason: "mode" });
    if (asInt(roundId) !== round.id) return cb && cb({ ok: false, reason: "stale" });

    const mine = entryOf(local.myTableId);
    if (mine) return cb && cb({ ok: true, order: mine.order, ms: mine.ms, already: true });
    if (!round.open) return cb && cb({ ok: false, reason: "closed" });

    const table = tables.get(local.myTableId);
    if (!table) return cb && cb({ ok: false });
    const entry = { tableId: local.myTableId, name: table.name,
                    order: round.entries.length + 1,
                    ms: Math.round(nowMono() - round.openedAt), text: null };
    round.entries.push(entry);
    cb && cb({ ok: true, order: entry.order, ms: entry.ms, roundId: round.id });
    broadcast();
  }));

  // --- CEVAP GONDER (answer modu): tek sefer, geri alinamaz
  socket.on("submit", guard("submit", (payload, cb) => {
    const { roundId, text } = safeObj(payload);
    if (local.role !== "player" || !local.myTableId) return cb && cb({ ok: false });
    if (round.mode !== "answer") return cb && cb({ ok: false, reason: "mode" });
    if (asInt(roundId) !== round.id) return cb && cb({ ok: false, reason: "stale" });

    // ONCE kayit kontrolu: ilk cevap ulasmis ama ACK kaybolmussa, host turu
    // kapatmis olsa bile oyuncu cevabinin gectigini ogrenir.
    const mine = entryOf(local.myTableId);
    if (mine) return cb && cb({ ok: true, order: mine.order, ms: mine.ms, text: mine.text, already: true });

    if (!round.open) return cb && cb({ ok: false, reason: "closed" });

    const raw = asStr(text, MAX_ANSWER * 2);
    if (raw === null) return cb && cb({ ok: false, reason: "invalid" });
    const clean = raw.replace(/\s+/g, " ").trim().slice(0, MAX_ANSWER);
    if (!clean) return cb && cb({ ok: false, reason: "empty" });

    const table = tables.get(local.myTableId);
    if (!table) return cb && cb({ ok: false });
    const entry = { tableId: local.myTableId, name: table.name,
                    order: round.entries.length + 1,
                    ms: Math.round(nowMono() - round.openedAt), text: clean };
    round.entries.push(entry);
    cb && cb({ ok: true, order: entry.order, ms: entry.ms, text: clean, roundId: round.id });
    broadcast();
  }));

  // --- COKTAN SECMELI: bir secim + onay ile tek seferlik gonderim
  socket.on("submitChoice", guard("submitChoice", (payload, cb) => {
    const { roundId, choice } = safeObj(payload);
    if (local.role !== "player" || !local.myTableId) return cb && cb({ ok: false, reason: "auth" });
    if (round.mode !== "choice") return cb && cb({ ok: false, reason: "mode" });
    if (asInt(roundId) !== round.id) return cb && cb({ ok: false, reason: "stale" });
    const mine = entryOf(local.myTableId);
    if (mine) return cb && cb({
      ok: true, already: true, order: mine.order, ms: mine.ms,
      choice: mine.choice, roundId: round.id,
    });
    if (!round.open) return cb && cb({ ok: false, reason: "closed" });
    if (!CHOICES.includes(choice)) return cb && cb({ ok: false, reason: "invalid" });
    const table = tables.get(local.myTableId);
    if (!table) return cb && cb({ ok: false, reason: "auth" });
    const entry = {
      tableId: local.myTableId, name: table.name,
      order: round.entries.length + 1,
      ms: Math.round(nowMono() - round.openedAt), choice,
    };
    round.entries.push(entry);
    cb && cb({ ok: true, order: entry.order, ms: entry.ms, choice, roundId: round.id });
    broadcast();
  }));

}
