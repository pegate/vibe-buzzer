// Canli yarisma simulasyonu — 15 telefon, es zamanli cevap, kopma/geri donme,
// gec gelen cevap, cift gonderim, projeksiyona sizinti kontrolu.
// Calistirma:  node test/sim.mjs
import { io } from "socket.io-client";

const URL = process.env.URL || "http://localhost:3000";
const PIN = process.env.HOST_PIN || "4826";
const N = 15;

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log(`  ✓ ${m}`); } else { fail++; console.log(`  ✗ ${m}`); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const connect = () => new Promise((res) => { const s = io(URL, { transports: ["websocket"] }); s.on("connect", () => res(s)); });
const emit = (s, ev, d, ms = 5000) => new Promise((res) => {
  let done = false;
  const t = setTimeout(() => { if (!done) { done = true; res({ ok: false, reason: "timeout" }); } }, ms);
  s.emit(ev, d, (r) => { if (!done) { done = true; clearTimeout(t); res(r); } });
});

console.log(`\n▶ ${URL} üzerinde test\n`);

// ---------------------------------------------------------------- kurulum
const host = await connect();
const hostLogin = await emit(host, "host:login", { pin: PIN });
ok(hostLogin.ok, "host PIN ile giriş yaptı");

const board = await connect();
let boardState = null;
board.on("state", (st) => { boardState = st; });
board.emit("board:hello");

let hostState = null;
host.on("state", (st) => { hostState = st; });

await emit(host, "host:setMode", { mode: "answer" });
await sleep(120);

// ---------------------------------------------------------------- 15 takim katiliyor
const players = [];
for (let i = 0; i < N; i++) {
  const s = await connect();
  const r = await emit(s, "join", { name: `Takım ${i + 1}` });
  players.push({ s, token: r.token, name: r.name, id: r.tableId });
}
await sleep(250);
ok(players.every((p) => p.token), "15 takımın hepsi katıldı ve token aldı");
ok(hostState && hostState.connectedCount === N, `host ${N} bağlı masa görüyor (gördü: ${hostState?.connectedCount})`);

// ayni isimle katilan ikinci takim -> " 2" eklenmeli
const dup = await connect();
const dupRes = await emit(dup, "join", { name: "Takım 1" });
ok(dupRes.name !== "Takım 1", `aynı isim çakışmadı: "${dupRes.name}"`);
dup.close();
await sleep(150);

// ---------------------------------------------------------------- tur aciliyor
await emit(host, "host:open");
await sleep(150);
ok(hostState.open === true, "tur açıldı");
ok(hostState.entries.length === 0, "tur açılışında cevap listesi boş");

// tur acilmadan once gonderilen cevap reddedilmeli -> ayri test asagida

// ---------------------------------------------------------------- es zamanli 15 cevap
const answers = players.map((p, i) => `bu bizim ${i + 1}. uzun cevabımız oldu`);
const results = await Promise.all(
  players.map((p, i) => emit(p.s, "submit", { roundId: hostState.roundId, text: answers[i] }))
);
await sleep(300);

ok(results.every((r) => r.ok), "15 cevabın hepsi kabul edildi");
const orders = results.map((r) => r.order).sort((a, b) => a - b);
ok(JSON.stringify(orders) === JSON.stringify([...Array(N)].map((_, i) => i + 1)),
   "sıra numaraları 1..15, çakışma/atlama yok");
ok(hostState.entries.length === N, `host ${N} cevap görüyor (gördü: ${hostState.entries.length})`);
ok(hostState.entries.every((e, i) => i === 0 || e.ms >= hostState.entries[i - 1].ms),
   "süreler artan sırada (sunucu saatiyle damgalanmış)");

// ---------------------------------------------------------------- SIZINTI KONTROLU
ok(boardState && boardState.entries.length === N, "projeksiyon kaç takımın cevapladığını görüyor");
ok(boardState.entries.every((e) => e.text === undefined),
   "⚑ projeksiyona cevap METNİ gitmiyor (kopya riski yok)");
ok(hostState.entries.every((e) => typeof e.text === "string"), "host cevap metinlerini görüyor");

// oyuncuya baskasinin cevabi gitmiyor mu
let pState = null;
players[0].s.on("state", (st) => { pState = st; });
await emit(host, "host:page", { page: 0 });
await sleep(200);
ok(pState && Array.isArray(pState.entries) && pState.entries.length === 0,
   "⚑ oyuncuya başka takımların cevapları hiç gitmiyor");

// ---------------------------------------------------------------- cift gonderim
const again = await emit(players[0].s, "submit", { roundId: hostState.roundId, text: "ikinci deneme" });
ok(again.ok && again.already === true && again.text === answers[0],
   "ikinci kez gönderim cevabı değiştirmiyor (gönder = kesin)");

// bos cevap (henuz cevap vermemis taze bir takimla)
const fresh = await connect();
await emit(fresh, "join", { name: "Boş Deneme" });
const emptyRes = await emit(fresh, "submit", { roundId: hostState.roundId, text: "   " });
ok(!emptyRes.ok && emptyRes.reason === "empty", "boş cevap reddediliyor");
fresh.close();

// eski roundId ile gelen cevap
const stale = await connect();
await emit(stale, "join", { name: "Geç Kalan" });
const staleRes = await emit(stale, "submit", { roundId: 999, text: "eski tur" });
ok(!staleRes.ok && staleRes.reason === "stale", "yanlış/eski tur numarası reddediliyor");

// ---------------------------------------------------------------- kilitle & goster
await emit(host, "host:lockReveal", { roundId: hostState.roundId });
await sleep(250);
ok(hostState.open === false && hostState.revealed === true, "tur kilitlendi ve açıldı");
ok(boardState.entries.every((e) => typeof e.text === "string"),
   "⚑ göster dendikten SONRA projeksiyon cevapları görüyor");
ok(boardState.pageCount === Math.ceil(N / boardState.pageSize),
   `projeksiyon ${boardState.pageCount} sayfaya bölündü (${N} takım)`);

// kilitten sonra gelen cevap
const lateRes = await emit(stale, "submit", { roundId: hostState.roundId, text: "geç geldim" });
ok(!lateRes.ok && lateRes.reason === "closed", "kilitten sonra gelen cevap reddediliyor");
stale.close();

// ---------------------------------------------------------------- sayfa gezinme
await emit(host, "host:page", { page: 1 });
await sleep(150);
ok(boardState.page === 1, "projeksiyon sayfası host'tan değişiyor");
await emit(host, "host:page", { page: 99 });
await sleep(150);
ok(boardState.page === boardState.pageCount - 1, "sayfa sınırı aşılamıyor");

// ---------------------------------------------------------------- kopma / geri donme
const victim = players[2];
victim.s.close();
await sleep(300);
ok(hostState.connectedCount === N - 1, "kopan masa 'bağlı değil' olarak görünüyor");

const back = await connect();
const backRes = await emit(back, "join", { name: victim.name, token: victim.token });
await sleep(250);
ok(backRes.ok && backRes.tableId === victim.id, "aynı token ile aynı masaya geri dönüldü");
ok(backRes.text === answers[2] && backRes.order === results[2].order,
   "geri dönen takım kendi cevabını ve sırasını görüyor");
ok(hostState.connectedCount === N, "masa sayısı tekrar tam");
back.close();

// ---------------------------------------------------------------- sunucu kendini toparliyor mu
// (sunucu yeniden baslamis gibi: tanimadigi token ile gelen telefon)
const ghostToken = "a1b2c3d4e5f60718293a4b5c6d7e8f90";
const ghost = await connect();
const ghostRes = await emit(ghost, "join", { name: "Hayalet Masa", token: ghostToken });
ok(ghostRes.ok && ghostRes.token === ghostToken,
   "⚑ sunucu tanımadığı token'ı kabul edip masayı geri kuruyor (yeniden başlatma kurtarması)");
ghost.close();
await sleep(200);

// ---------------------------------------------------------------- sonraki soru
await emit(host, "host:next", { roundId: hostState.roundId });
await sleep(200);
ok(hostState.entries.length === 0 && !hostState.open && !hostState.revealed, "sonraki soru: her şey temizlendi");

// tur kapaliyken gonderim
const closedRes = await emit(players[0].s, "submit", { roundId: hostState.roundId, text: "kapalıyken" });
ok(!closedRes.ok && closedRes.reason === "closed", "tur kapalıyken cevap gönderilemiyor");

// ---------------------------------------------------------------- buzzer modu hala calisiyor
await emit(host, "host:setMode", { mode: "buzzer" });
await sleep(120);
await emit(host, "host:open");
await sleep(120);
const alive = players.filter((_, i) => i !== 2).slice(0, 5);
const bz = await Promise.all(alive.map((p) => emit(p.s, "buzz", { roundId: hostState.roundId })));
await sleep(200);
ok(bz.every((r) => r.ok), "buzzer modu hâlâ çalışıyor");
ok(hostState.entries.length === 5, "buzzer: 5 basış kaydedildi");
const wrongMode = await emit(alive[0].s, "submit", { roundId: hostState.roundId, text: "yanlış mod" });
ok(!wrongMode.ok && wrongMode.reason === "mode", "buzzer modunda yazılı cevap kabul edilmiyor");

// ---------------------------------------------------------------- yetki kontrolu
const intruder = await connect();
await emit(intruder, "join", { name: "Yetkisiz" });
intruder.emit("host:open");
intruder.emit("host:next");
await sleep(250);
ok(hostState.entries.length === 5, "⚑ oyuncu host komutlarını çalıştıramıyor");
intruder.close();

// ---------------------------------------------------------------- bitis
console.log(`\n  ${pass} geçti, ${fail} kaldı\n`);
players.forEach((p) => p.s.close());
host.close(); board.close();
process.exit(fail ? 1 : 0);
