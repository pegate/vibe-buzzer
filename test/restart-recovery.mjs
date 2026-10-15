// GERCEK yeniden baslatma testi: sunucu etkinlik ortasinda oldurulur,
// telefonlar (gercek istemci gibi) token'lariyla kendiliginden geri doner.
// Calistirma: node test/restart-recovery.mjs
import { io } from "socket.io-client";
import { execSync } from "child_process";

const BASE = "http://localhost:3000";
const PIN = process.env.HOST_PIN || "4826";

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log(`  ✓ ${m}`); } else { fail++; console.log(`  ✗ ${m}`); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const emit = (s, ev, d, ms = 6000) => new Promise((res) => {
  let done = false;
  const t = setTimeout(() => { if (!done) { done = true; res({ ok: false, reason: "timeout" }); } }, ms);
  s.emit(ev, d, (r) => { if (!done) { done = true; clearTimeout(t); res(r); } });
});
const alive = async () => { try { return (await fetch(BASE + "/health")).ok; } catch { return false; } };
const waitUp = async (n = 40) => { for (let i = 0; i < n; i++) { if (await alive()) return true; await sleep(300); } return false; };

// Gercek telefon gibi davranan istemci: her baglantida token ile geri doner.
function phone(name) {
  const st = { name, token: null, socket: null, rejoins: 0, lastName: null };
  const s = io(BASE, { transports: ["websocket"], reconnection: true, reconnectionDelay: 300 });
  st.socket = s;
  s.on("connect", () => {
    s.emit("join", { name: st.name, token: st.token }, (res) => {
      if (res && res.ok) { st.token = res.token; st.lastName = res.name; st.rejoins++; }
    });
  });
  return st;
}

console.log("\n▶ YENİDEN BAŞLATMA KURTARMA TESTİ\n");

execSync("bash " + new URL("./restart.sh", import.meta.url).pathname, { stdio: "ignore" });
await waitUp();

// --------------------------------------------- etkinlik basliyor
const host = io(BASE, { transports: ["websocket"] });
await new Promise((r) => host.on("connect", r));
await emit(host, "host:login", { pin: PIN });
let hs = null; host.on("state", (st) => { hs = st; });
await emit(host, "host:setMode", { mode: "answer" });

const names = ["Ziyagiller", "Kaosçular", "Bi' Dakka", "Manifest", "Serpme Kahvaltı"];
const phones = names.map(phone);
await sleep(900);
ok(hs && hs.connectedCount === 5, `5 takım bağlandı (${hs?.connectedCount})`);

const open = await emit(host, "host:open");
for (const p of phones) await emit(p.socket, "submit", { roundId: open.roundId, text: `${p.name} cevabı` });
await sleep(300);
ok(hs.entries.length === 5, "5 cevap alındı");

// --------------------------------------------- SUNUCU OLDURULUYOR
console.log("\n  … sunucu kill -9 ile öldürülüyor (etkinlik ortasında)\n");
execSync("bash " + new URL("./restart.sh", import.meta.url).pathname, { stdio: "ignore" });
const back = await waitUp();
ok(back, "sunucu yeniden ayağa kalktı");

// telefonlar kendiliginden geri donsun diye bekle
await sleep(3000);

// --------------------------------------------- toparlanma kontrolu
const host2 = io(BASE, { transports: ["websocket"] });
await new Promise((r) => host2.on("connect", r));
const relog = await emit(host2, "host:login", { pin: PIN });
ok(relog.ok, "host PIN ile tekrar girebiliyor");
let hs2 = null; host2.on("state", (st) => { hs2 = st; });
await sleep(500);

ok(hs2 && hs2.connectedCount === 5,
   `⚑ 5 telefon QR okutmadan kendiliğinden geri döndü (${hs2?.connectedCount})`);

const recovered = (hs2?.tables || []).map((t) => t.name).sort();
const expected = [...names].sort();
ok(JSON.stringify(recovered) === JSON.stringify(expected),
   `takım adları korundu: ${recovered.join(", ")}`);

ok(phones.every((p) => p.rejoins >= 2), "her telefon yeniden katılım yaptı");

// Dürüst not: yarida kalan turun cevaplari bellekte oldugu icin KAYBOLUR.
ok(hs2.entries.length === 0, "yarıda kalan turun cevapları silindi (beklenen davranış)");
ok(!hs2.open, "sunucu kapalı turla açılıyor, yanlışlıkla açık kalmıyor");

// --------------------------------------------- yeni tur calisiyor mu
await emit(host2, "host:setMode", { mode: "answer" });
const open2 = await emit(host2, "host:open");
ok(open2.ok, "yeniden başlatmadan sonra yeni tur açılabiliyor");
const subs = await Promise.all(phones.map((p) =>
  emit(p.socket, "submit", { roundId: open2.roundId, text: `${p.name} yeni cevap` })));
await sleep(300);
ok(subs.every((r) => r.ok), "telefonlar yeni turda sorunsuz cevap gönderiyor");
ok(hs2.entries.length === 5, "yeni turda 5 cevap kaydedildi");

console.log(`\n  ${pass} geçti, ${fail} kaldı\n`);
phones.forEach((p) => p.socket.close());
host.close(); host2.close();
process.exit(fail ? 1 : 0);
