// V2.1 sertlestirme testleri: bozuk girdi, yetki, oturum, sayac, PIN siniri.
// Calistirma: bash test/restart.sh && node test/hardening.mjs
import { io } from "socket.io-client";

const BASE = process.env.URL || "http://localhost:3000";
const PIN = process.env.HOST_PIN || "4826";

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log(`  ✓ ${m}`); } else { fail++; console.log(`  ✗ ${m}`); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const connect = () => new Promise((res) => { const s = io(BASE, { transports: ["websocket"] }); s.on("connect", () => res(s)); });
const emit = (s, ev, d, ms = 4000) => new Promise((res) => {
  let done = false;
  const t = setTimeout(() => { if (!done) { done = true; res({ ok: false, reason: "timeout" }); } }, ms);
  s.emit(ev, d, (r) => { if (!done) { done = true; clearTimeout(t); res(r); } });
});
// Host girisi + guncel state'i tutan kutu (host:next artik roundId ister).
const hostIn = async (host) => {
  const box = { st: null };
  host.on("state", (st) => { box.st = st; });
  const r = await emit(host, "host:login", { pin: PIN });
  await sleep(120);
  return { r, box };
};
const alive = async () => { try { return (await fetch(BASE + "/health")).ok; } catch { return false; } };

console.log("\n▶ SERTLEŞTİRME TESTLERİ\n");

// ============================================ 1) BOZUK GIRDI YAGMURU
console.log("1) Bozuk mesajlar sunucuyu düşürüyor mu?");
{
  const junk = [null, undefined, 0, 1, "", "metin", [], [1, 2], true, false,
                { name: 123 }, { name: {} }, { name: [] }, { token: 99 }, { token: {} },
                { roundId: "abc" }, { roundId: {} }, { text: 123 }, { text: {} },
                { page: "x" }, { mode: 5 }, { tableId: 7 }, { pin: {} },
                { name: "x".repeat(5000) }, { text: "y".repeat(50000) }];
  const events = ["join", "submit", "buzz", "host:login", "host:setMode", "host:open",
                  "host:lock", "host:lockReveal", "host:page", "host:next",
                  "host:removeTable", "host:renameTable", "board:hello"];
  const s = await connect();
  let sent = 0;
  for (const ev of events) for (const j of junk) { s.emit(ev, j); sent++; }
  await sleep(1200);
  const up = await alive();
  ok(up, `${sent} bozuk mesaj gönderildi, sunucu ayakta`);
  s.close();
}
if (!(await alive())) { console.log("\n  Sunucu düştü, kalan testler atlandı.\n"); process.exit(1); }

// ============================================ 2) roundId ZORUNLU
console.log("\n2) roundId zorunluluğu");
{
  const host = await connect();
  const { box: hb } = await hostIn(host);
  await emit(host, "host:next", { roundId: hb.st.roundId });
  await emit(host, "host:setMode", { mode: "answer" });
  const open = await emit(host, "host:open");

  const p = await connect();
  await emit(p, "join", { name: "roundId Testi" });
  const noId = await emit(p, "submit", { text: "roundId yok" });
  ok(!noId.ok && noId.reason === "stale", "roundId'siz cevap reddediliyor");

  const withId = await emit(p, "submit", { roundId: open.roundId, text: "doğru tur" });
  ok(withId.ok, "doğru roundId ile cevap geçiyor");

  await emit(host, "host:next", { roundId: open.roundId });
  p.close(); host.close();
}

// ============================================ 3) HOST ISMI GERI DONMUYOR
console.log("\n3) Host'un verdiği takım adı korunuyor mu?");
{
  const host = await connect();
  let hs = null; host.on("state", (st) => { hs = st; });
  await emit(host, "host:login", { pin: PIN });

  const p1 = await connect();
  const j = await emit(p1, "join", { name: "Eski Ad" });
  await sleep(150);
  await emit(host, "host:renameTable", { tableId: j.tableId, name: "Yeni Ad" });
  await sleep(150);

  // oyuncu kopup ESKI adiyla geri geliyor (telefonda eski ad kayitli)
  p1.close(); await sleep(250);
  const p2 = await connect();
  const back = await emit(p2, "join", { name: "Eski Ad", token: j.token });
  await sleep(250);

  const nameNow = hs.tables.find((t) => t.id === j.tableId)?.name;
  ok(nameNow === "Yeni Ad", `host'un verdiği ad korundu ("${nameNow}")`);
  ok(back.name === "Yeni Ad", "oyuncuya güncel ad bildiriliyor");

  await emit(host, "host:removeTable", { tableId: j.tableId });
  p2.close(); host.close();
}

// ============================================ 4) GECERSIZ HOST TOKEN
console.log("\n4) Geçersiz host oturumu ayırt ediliyor mu?");
{
  const s = await connect();
  const r = await emit(s, "host:login", { token: "0".repeat(32) });
  ok(!r.ok && r.reason === "token", "geçersiz token 'token' sebebiyle reddediliyor (panel kapanabilsin)");
  s.close();
}

// ============================================ 5) SAYAC PAYDASI
console.log("\n5) Cevaplayan koparsa sayaç bozuluyor mu?");
{
  const host = await connect();
  const { box: hb } = await hostIn(host);
  await emit(host, "host:next", { roundId: hb.st.roundId });
  const board = await connect();
  let bs = null; board.on("state", (st) => { bs = st; });
  board.emit("board:hello");

  const a = await connect(); await emit(a, "join", { name: "Kopacak" });
  const b = await connect(); await emit(b, "join", { name: "Kalan" });
  await sleep(200);
  const open = await emit(host, "host:open");
  await emit(a, "submit", { roundId: open.roundId, text: "a cevabı" });
  await emit(b, "submit", { roundId: open.roundId, text: "b cevabı" });
  await sleep(200);
  a.close(); await sleep(450);
  ok(bs.answered <= bs.expected, `sayaç tutarlı: ${bs.answered} / ${bs.expected}`);

  await emit(host, "host:next", { roundId: open.roundId });
  b.close(); board.close(); host.close();
}

// ============================================ 6) ACK KAYBOLSA BILE CEVAP OGRENILIR
console.log("\n6) Kilitten sonra tekrar deneyen oyuncu cevabını öğreniyor mu?");
{
  const host = await connect();
  const { box: hb } = await hostIn(host);
  await emit(host, "host:next", { roundId: hb.st.roundId });
  const p = await connect();
  await emit(p, "join", { name: "ACK Testi" });
  await sleep(150);
  const open = await emit(host, "host:open");
  const first = await emit(p, "submit", { roundId: open.roundId, text: "ilk cevabım" });
  await emit(host, "host:lockReveal", { roundId: open.roundId });
  await sleep(150);

  // ACK kaybolmus gibi ayni cevabi tekrar gonder
  const retry = await emit(p, "submit", { roundId: open.roundId, text: "ilk cevabım" });
  ok(retry.ok && retry.already && retry.text === "ilk cevabım",
     "kilitten sonra tekrar deneyen oyuncu 'cevabın kayıtlı' yanıtı alıyor");
  ok(first.order === retry.order, "sırası değişmiyor");

  // hic cevap vermemis biri yine de reddedilmeli
  const late = await connect();
  await emit(late, "join", { name: "Geç Kalan" });
  const lateRes = await emit(late, "submit", { roundId: open.roundId, text: "geç" });
  ok(!lateRes.ok && lateRes.reason === "closed", "cevap vermemiş takım kilitten sonra gönderemiyor");

  await emit(host, "host:next", { roundId: open.roundId });
  late.close(); p.close(); host.close();
}

// ============================================ 7) PIN DENEME SINIRI
console.log("\n7) PIN deneme sınırı");
{
  const s = await connect();
  let locked = false;
  for (let i = 0; i < 12; i++) {
    const r = await emit(s, "host:login", { pin: "0000" }, 6000);
    if (r.reason === "locked") { locked = true; break; }
  }
  ok(locked, "aynı soketten art arda hatalı PIN kilitleniyor");

  // ama gercek host yeni baglantidan girebilmeli (kilitlenip kalmamali)
  const fresh = await connect();
  const good = await emit(fresh, "host:login", { pin: PIN }, 6000);
  ok(good.ok, "gerçek host yeni bağlantıdan girebiliyor (kilitlenmiyor)");
  fresh.close(); s.close();
}

// ============================================ 8) YETKISIZ KOMUT
console.log("\n8) Yetki kontrolü");
{
  const host = await connect();
  let hs = null; host.on("state", (st) => { hs = st; });
  await emit(host, "host:login", { pin: PIN });
  await sleep(120);
  await emit(host, "host:next", { roundId: hs.roundId });
  await emit(host, "host:open");
  await sleep(150);
  const before = hs.roundId;

  const p = await connect();
  await emit(p, "join", { name: "Yetkisiz" });
  const r1 = await emit(p, "host:next", {});
  const r2 = await emit(p, "host:lockReveal", {});
  await sleep(200);
  ok(!r1.ok && !r2.ok, "oyuncunun host komutları reddediliyor");
  ok(hs.roundId === before && hs.open, "tur etkilenmedi");

  await emit(host, "host:next", { roundId: before });
  p.close(); host.close();
}

// ============================================ 9) DISA AKTARMA
console.log("\n9) Cevapların dışa aktarımı");
{
  const host = await connect();
  const { r: login, box: hb } = await hostIn(host);
  await emit(host, "host:next", { roundId: hb.st.roundId });
  await emit(host, "host:setMode", { mode: "answer" });

  // iki tur oyna
  const names = ["Ziyagiller", "Kaosçular"];
  const ps = [];
  for (const n of names) { const s2 = await connect(); await emit(s2, "join", { name: n }); ps.push(s2); }
  await sleep(200);

  for (let tur = 1; tur <= 2; tur++) {
    const o = await emit(host, "host:open");
    for (let i = 0; i < ps.length; i++)
      await emit(ps[i], "submit", { roundId: o.roundId, text: `${tur}. tur ${names[i]} "tırnaklı" cevap` });
    await emit(host, "host:lockReveal", { roundId: o.roundId });
    await emit(host, "host:next", { roundId: o.roundId });
    await sleep(150);
  }

  // yetkisiz indirme engelleniyor mu
  const bad = await fetch(`${BASE}/export?format=csv&token=yanlis`);
  ok(bad.status === 403, "geçersiz token ile indirme reddediliyor");

  const csvRes = await fetch(`${BASE}/export?format=csv&token=${login.token}`);
  const buf = new Uint8Array(await csvRes.arrayBuffer());
  const csv = new TextDecoder("utf-8").decode(buf);
  ok(csvRes.ok, "host token'ı ile CSV indirilebiliyor");
  // fetch().text() BOM'u kirptigi icin bayt seviyesinde bakiyoruz
  ok(buf[0] === 0xEF && buf[1] === 0xBB && buf[2] === 0xBF,
     "CSV'de BOM var (Excel Türkçe karakterleri doğru okur)");
  ok(csv.includes("Ziyagiller") && csv.includes("Kaosçular"), "takım adları CSV'de");
  ok(csv.includes('""tırnaklı""'), "tırnak içeren cevap doğru kaçışlanmış");
  // bu testten onceki bolumler de tur oynadi; kendi 4 satirimizi arıyoruz
  const mine = csv.split("\r\n").filter((l) => l.includes("tırnaklı")).length;
  ok(mine === 4, `bu testin 4 cevabı da kayıtta (${mine})`);

  const jsonRes = await fetch(`${BASE}/export?format=json&token=${login.token}`);
  const js = await jsonRes.json();
  const mineRounds = js.filter((r) => r.entries.some((e) => (e.text || "").includes("tırnaklı")));
  ok(Array.isArray(js) && mineRounds.length === 2, `JSON'da bu testin 2 turu var (${mineRounds.length})`);
  ok(mineRounds[0].entries.length === 2 && typeof mineRounds[0].entries[0].ms === "number",
     "JSON içeriği eksiksiz (sıra, ad, cevap, süre)");

  ps.forEach((x) => x.close()); host.close();
}

// ============================================ 10) v2.3: roundId zorunlu, oda ayrimi, masa silme
console.log("\n10) v2.3 kuralları");
{
  const host = await connect();
  const { box: hb } = await hostIn(host);
  await emit(host, "host:next", { roundId: hb.st.roundId });
  await emit(host, "host:setMode", { mode: "answer" });

  const pa = await connect(); const ja = await emit(pa, "join", { name: "V23 A" });
  const pb = await connect(); await emit(pb, "join", { name: "V23 B" });
  await sleep(150);
  const open = await emit(host, "host:open");
  await sleep(120);

  // 1) roundId'siz komutlar reddedilir, tur acik kalir
  const n1 = await emit(host, "host:next");
  const l1 = await emit(host, "host:lockReveal");
  await sleep(120);
  ok(!n1.ok && n1.reason === "stale", "roundId'siz host:next reddediliyor");
  ok(!l1.ok && l1.reason === "stale", "roundId'siz host:lockReveal reddediliyor");
  ok(hb.st.open && hb.st.roundId === open.roundId, "tur hâlâ açık");

  // 2) eski roundId
  const n2 = await emit(host, "host:next", { roundId: open.roundId - 1 });
  ok(!n2.ok && n2.reason === "stale", "eski roundId ile host:next reddediliyor");

  // 5) tur acikken masa silinemez
  const rm1 = await emit(host, "host:removeTable", { tableId: ja.tableId });
  ok(!rm1.ok && rm1.reason === "open", "tur açıkken host:removeTable reddediliyor");

  // 4) board_hello sonra join: tek oda, sizinti yok
  const dual = await connect();
  const msgs = [];
  dual.on("state", (st) => msgs.push(st));
  dual.emit("board:hello");
  await sleep(150);
  await emit(dual, "join", { name: "V23 Çift Rol" });
  await sleep(150);

  await emit(pa, "submit", { roundId: open.roundId, text: "GIZLI-CEVAP-A" });
  await emit(pb, "submit", { roundId: open.roundId, text: "GIZLI-CEVAP-B" });

  // 3) dogru roundId ile calisir
  const l2 = await emit(host, "host:lockReveal", { roundId: open.roundId });
  ok(l2.ok, "doğru roundId ile host:lockReveal çalışıyor");
  await sleep(250);
  const leaked = msgs.some((m) => JSON.stringify(m).includes("GIZLI-CEVAP"));
  ok(!leaked, "board_hello sonra join yapan soket cevap metni içeren state almıyor");

  // tek oda: gosterimden sonraki bir yayin tam 1 mesaj getirmeli
  const before = msgs.length;
  await emit(host, "host:page", { page: 0 });
  await sleep(200);
  ok(msgs.length - before === 1, `soket yayın başına tek state alıyor (${msgs.length - before})`);

  const n3 = await emit(host, "host:next", { roundId: open.roundId });
  ok(n3.ok, "doğru roundId ile host:next çalışıyor");
  await sleep(120);

  // 6) tur kapaliyken sil, eski token ile join reddedilir
  const rm2 = await emit(host, "host:removeTable", { tableId: ja.tableId });
  ok(rm2.ok, "tur kapalıyken masa silinebiliyor");
  const back = await connect();
  const rj = await emit(back, "join", { name: "V23 A", token: ja.token });
  ok(!rj.ok && rj.reason === "removed", "silinen masanın eski token'ı ile join reddediliyor");

  const idB = (hb.st.tables.find((t) => t.name === "V23 B") || {}).id;
  if (idB) await emit(host, "host:removeTable", { tableId: idB });
  [pa, pb, dual, back, host].forEach((x) => x.close());
}

console.log(`\n  ${pass} geçti, ${fail} kaldı\n`);
process.exit(fail ? 1 : 0);
