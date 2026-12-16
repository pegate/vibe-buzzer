import { MAX_HISTORY, MAX_NAME, PAGE_SIZE, CHOICE_PAGE_SIZE, CHOICES } from "../config.js";

export function createGameState(io) {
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
    correctChoice: null, scored: false,
  };
  const hostTokens = new Set();
  // Host'un sildigi masalarin token'lari; eski telefon geri gelip masayi yeniden kurmasin.
  const revokedTokens = new Set();
  // Eski etkinlik tokenlari yeni etkinlikte isimleri geri getiremez.

  // Tamamlanan turlarin kaydi. Puan itirazi olursa ya da sunucu takilirsa
  // elinde yazili kayit kalsin diye tutuluyor; /export ile indirilir.
  const history = [];

  // Puanlar sadece coktan secmeli sorularda verilir, tur sonunda kesinlesir.
  // Sunucu yeniden baslatilinca sifirlanir (bu surumde kalici veri istenmiyor).
  const choiceScores = new Map();  // tableId -> toplam puan
  const choiceHistory = [];        // puan itirazlari icin tur dokumu
  let boardView = "round";         // "round" | "scores"
  let eventNumber = 1;

  function leaderboard() {
    const rows = [...tables.values()].map(t => ({
      tableId: t.id, name: t.name, score: choiceScores.get(t.id) || 0,
    })).sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, "tr"));
    let lastScore = null, lastRank = 0;
    return rows.map((row, i) => {
      if (row.score !== lastScore) { lastRank = i + 1; lastScore = row.score; }
      return { ...row, rank: lastRank };
    });
  }
  function correctEntries() {
    return round.entries.filter(e => e.choice === round.correctChoice);
  }
  function choiceDistribution() {
    const counts = { A: 0, B: 0, C: 0, D: 0 };
    for (const e of round.entries) if (CHOICES.includes(e.choice)) counts[e.choice]++;
    return counts;
  }

  function archiveRound() {
    if (!round.entries.length) return;
    history.push({
      roundId: round.id,
      mode: round.mode,
      at: new Date().toISOString(),
      entries: round.entries.map(({ order, name, ms, text, choice, points }) => ({ order, name, ms, text, choice, points })),
    });
    while (history.length > MAX_HISTORY) history.shift();
  }

  const publicTables = () =>
    [...tables.values()]
      .map((t) => ({ id: t.id, name: t.name, connected: t.connected }))
      .sort((a, b) => a.name.localeCompare(b.name, "tr"));

  const connectedCount = () => [...tables.values()].filter((t) => t.connected).length;
  const pageCount = () => Math.max(1, Math.ceil(
    (round.mode === "choice" && round.revealed ? correctEntries().length : round.entries.length) /
    (round.mode === "choice" ? CHOICE_PAGE_SIZE : PAGE_SIZE)
  ));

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
      page: round.page, pageCount: pageCount(), pageSize: round.mode === "choice" ? CHOICE_PAGE_SIZE : PAGE_SIZE,
      savedRounds: history.length, eventNumber,
    };
    if (role === "host") return {
      ...base, entries: round.entries, correctChoice: round.correctChoice,
      boardView, leaderboard: leaderboard(), choiceHistory: choiceHistory,
      choiceDistribution: (round.mode === "choice" && round.revealed) ? choiceDistribution() : null,
    };
    if (role === "board") {
      // Projeksiyona dogru sik ve hangi takimin hangi siki sectigi GOSTERIMDEN ONCE gitmez.
      // Yanlis cevaplayanlar, gosterimden sonra da sonuclar listesine GONDERILMEZ.
      const entries = round.mode === "choice"
        ? (round.revealed ? correctEntries().map(({tableId, name, ms, correctRank, points}) =>
          ({tableId, name, ms, correctRank, points}))
          : round.entries.map(({tableId, name, order, ms}) => ({tableId, name, order, ms})))
        : (round.mode === "answer" && !round.revealed)
          ? round.entries.map(({ tableId, name, order, ms }) => ({ tableId, name, order, ms }))
          : round.entries;
      const shown = boardView === "scores" && !round.open;
      return {
        ...base, entries, boardView: shown ? "scores" : "round",
        ...(round.mode === "choice" && round.revealed ? {
          correctChoice: round.correctChoice, choiceDistribution: choiceDistribution(),
        } : {}),
        ...(shown ? { leaderboard: leaderboard() } : {}),
      };
    }
    return { ...base, entries: [] };   // oyuncu: baska takimin cevabini asla almaz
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
      choice: e ? e.choice ?? null : null,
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


  return { tables, round, hostTokens, revokedTokens, history, choiceScores, choiceHistory,
    get boardView() { return boardView; }, set boardView(value) { boardView = value; },
    get eventNumber() { return eventNumber; }, set eventNumber(value) { eventNumber = value; },
    leaderboard, correctEntries, choiceDistribution, archiveRound, connectedCount, pageCount,
    stateFor, broadcast, entryOf, youPayload, sendYou, uniqueName };
}
