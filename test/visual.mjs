// Gorsel + mobil uyum testi: telefon olcusunde oyuncu ekrani, projeksiyon, yonetici.
// Cikti: test/shots/*.png
import { chromium } from "playwright";
import { io } from "socket.io-client";
import fs from "fs";
import { fileURLToPath } from "url";

const BASE = process.env.URL || "http://localhost:3000";
const PIN = process.env.HOST_PIN || "4826";
const OUT = fileURLToPath(new URL("./shots/", import.meta.url));
fs.mkdirSync(OUT, { recursive: true });

const EXEC = process.env.CHROMIUM_PATH || "/opt/pw-browsers/chromium-1194/chrome-linux/chrome";
const PHONE = { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const SMALL = { width: 360, height: 640, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const SCREEN = { width: 1280, height: 720 };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const emit = (s, ev, d) => new Promise((res) => s.emit(ev, d, res));
const connect = () => new Promise((res) => { const s = io(BASE, { transports: ["websocket"] }); s.on("connect", () => res(s)); });

let problems = [];
function check(cond, msg) { console.log(`  ${cond ? "✓" : "✗"} ${msg}`); if (!cond) problems.push(msg); }

const browser = await chromium.launch({ executablePath: EXEC });

// --- arka planda birkac takim + host (ekranlar dolu gorunsun)
const host = await connect();
let hs = null; host.on("state", (st) => { hs = st; });
await emit(host, "host:login", { pin: PIN }); await sleep(150);
await emit(host, "host:next", { roundId: hs.roundId });
await emit(host, "host:setMode", { mode: "answer" });

const bots = [];
const botNames = ["Ziyagiller", "Serpme Kahvaltı", "Son Görülme Az Önce", "Kaosçular",
                  "Wi-Fi Yok Ama Biz Varız", "Google'suz Hiçiz", "Bi' Dakka", "Manifest", "Ekran Süresi 9 Saat"];
for (const n of botNames) { const s = await connect(); await emit(s, "join", { name: n }); bots.push(s); }
await sleep(300);

// ================================================= 1) OYUNCU: katilim
const ctx = await browser.newContext({ ...PHONE });
const page = await ctx.newPage();
await page.goto(BASE); await sleep(600);
await page.screenshot({ path: OUT + "01-oyuncu-katilim.png" });

await page.fill("#nameInput", "Gebeş Kaplumbağalar");
await page.click("#joinBtn"); await sleep(500);
await page.screenshot({ path: OUT + "02-oyuncu-bekleme.png" });

// ================================================= 2) tur acildi -> cevap kutusu
await emit(host, "host:open"); await sleep(500);
await page.screenshot({ path: OUT + "03-oyuncu-cevap-bos.png" });

// uzun cevap yaz
const LONG = "bu bizim en uzun cevabımız olacak sanırım böyle uzun";
await page.fill("#ans", LONG); await sleep(400);
await page.screenshot({ path: OUT + "04-oyuncu-cevap-uzun.png" });

// GONDER butonu gorus alaninda mi? (klavye acikken en kritik kontrol)
const vis = await page.evaluate(() => {
  const b = document.querySelector("#sendBtn").getBoundingClientRect();
  const t = document.querySelector("#ans").getBoundingClientRect();
  return { btnBottom: b.bottom, btnTop: b.top, taBottom: t.bottom, vh: window.innerHeight };
});
check(vis.btnBottom <= vis.vh, `GÖNDER butonu ekran içinde (alt kenar ${Math.round(vis.btnBottom)} ≤ ${vis.vh})`);
check(vis.taBottom <= vis.vh, "cevap kutusu ekran içinde");

// yatay tasma var mi
const ovf = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
check(ovf <= 1, `yatay taşma yok (${ovf}px)`);

await page.click("#sendBtn"); await sleep(600);
await page.screenshot({ path: OUT + "05-oyuncu-gonderildi.png" });
const doneVisible = await page.locator("#doneView").isVisible();
check(doneVisible, "gönderdikten sonra 'gönderildi' ekranı açılıyor");

// ================================================= 3) kucuk telefon (360x640)
const ctxS = await browser.newContext({ ...SMALL });
const pS = await ctxS.newPage();
await pS.goto(BASE); await sleep(500);
await pS.fill("#nameInput", "Küçük Ekran"); await pS.click("#joinBtn"); await sleep(600);
await pS.screenshot({ path: OUT + "06-kucuk-ekran-cevap.png" });
const visS = await pS.evaluate(() => {
  const b = document.querySelector("#sendBtn").getBoundingClientRect();
  return { bottom: b.bottom, vh: window.innerHeight };
});
check(visS.bottom <= visS.vh, `küçük ekranda da GÖNDER görünüyor (${Math.round(visS.bottom)} ≤ ${visS.vh})`);

// ================================================= 4) PROJEKSIYON — tur acik (cevaplar gizli)
const ctxB = await browser.newContext({ ...SCREEN });
const pB = await ctxB.newPage();
await pB.goto(BASE + "/board"); await sleep(900);

// birkac bot cevap gondersin
const st = await emit(host, "host:page", { page: 0 });
for (let i = 0; i < bots.length; i++) {
  await emit(bots[i], "submit", { roundId: 1e9 }); // yanlis tur -> reddedilir, asagida dogrusu
}
const hs = await new Promise((res) => { host.once("state", res); host.emit("host:page", { page: 0 }); });
for (let i = 0; i < bots.length; i++) {
  await emit(bots[i], "submit", { roundId: hs.roundId, text: `${botNames[i]} cevabı burada uzunca yazıyor` });
}
await sleep(700);
await pB.screenshot({ path: OUT + "07-projeksiyon-tur-acik.png" });

const leaked = await pB.evaluate(() => document.body.innerText.includes("cevabı burada"));
check(!leaked, "⚑ tur açıkken projeksiyonda cevap metni GÖRÜNMÜYOR");
const hasNames = await pB.evaluate(() => document.body.innerText.includes("Ziyagiller"));
check(hasNames, "tur açıkken projeksiyonda takım isimleri görünüyor");

// ================================================= 5) PROJEKSIYON — goster
await emit(host, "host:lockReveal", { roundId: hs.roundId }); await sleep(700);
await pB.screenshot({ path: OUT + "08-projeksiyon-sonuclar.png" });
const shown = await pB.evaluate(() => document.body.innerText.includes("cevabı burada"));
check(shown, "⚑ göster dendikten sonra projeksiyonda cevaplar görünüyor");

const fits = await pB.evaluate(() => {
  const el = document.documentElement;
  return { ovfY: el.scrollHeight - el.clientHeight, ovfX: el.scrollWidth - el.clientWidth };
});
check(fits.ovfY <= 2 && fits.ovfX <= 2, `projeksiyonda taşma yok (dikey ${fits.ovfY}px, yatay ${fits.ovfX}px)`);

await emit(host, "host:page", { page: 1 }); await sleep(500);
await pB.screenshot({ path: OUT + "09-projeksiyon-sayfa2.png" });

// ================================================= 6) YONETICI
const ctxH = await browser.newContext({ ...PHONE });
const pH = await ctxH.newPage();
await pH.goto(BASE + "/host"); await sleep(500);
await pH.fill("#pin", PIN); await pH.click("#loginBtn"); await sleep(800);
await pH.screenshot({ path: OUT + "10-yonetici.png", fullPage: true });
const hostSeesText = await pH.evaluate(() => document.body.innerText.includes("cevabı burada"));
check(hostSeesText, "yönetici cevap metinlerini görüyor");

// lobi gorunumu
await emit(host, "host:next", { roundId: hs.roundId }); await sleep(700);
await pB.screenshot({ path: OUT + "11-projeksiyon-lobi.png" });

console.log(`\n  ${problems.length ? problems.length + " sorun" : "görsel kontroller temiz"}\n`);
bots.forEach((b) => b.close()); host.close();
await browser.close();
process.exit(problems.length ? 1 : 0);
