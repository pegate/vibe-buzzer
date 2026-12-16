// Uc durum: 6 takimin hepsi 120 karakterlik cevap yazarsa projeksiyon tasiyor mu?
import { chromium } from "playwright";
import { io } from "socket.io-client";
import { fileURLToPath } from "url";
import { join } from "path";
import fs from "fs";
const BASE="http://localhost:3000", PIN="4826";
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
const emit=(s,e,d)=>new Promise(r=>s.emit(e,d,r));
const conn=()=>new Promise(r=>{const s=io(BASE,{transports:["websocket"]});s.on("connect",()=>r(s));});
const LONG="a".repeat(0)+"bu cevap tam yüz yirmi karakter uzunluğunda olsun diye özellikle uzatılmış bir metindir evet gerçekten çok uzun".slice(0,120);
const host=await conn(); let hs=null; host.on("state",(st)=>{hs=st;}); await emit(host,"host:login",{pin:PIN}); await sleep(150);
await emit(host,"host:next",{roundId:hs.roundId}); await emit(host,"host:setMode",{mode:"answer"});
const ps=[]; for(let i=0;i<8;i++){const s=await conn(); await emit(s,"join",{name:`Uzun İsimli Takım ${i+1}`}); ps.push(s);}
await sleep(300);
const o=await emit(host,"host:open");
for(const p of ps) await emit(p,"submit",{roundId:o.roundId,text:LONG});
await emit(host,"host:lockReveal",{roundId:o.roundId});
await sleep(400);
const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||"/opt/pw-browsers/chromium-1194/chrome-linux/chrome"});
const shots=fileURLToPath(new URL("./shots/",import.meta.url)); fs.mkdirSync(shots,{recursive:true});
for(const [w,h,lbl] of [[1280,720,"720p"],[1920,1080,"1080p"],[1024,768,"XGA 4:3"]]){
  const c=await b.newContext({width:w,height:h}); const pg=await c.newPage();
  await pg.goto(BASE+"/board"); await sleep(1200);
  const o2=await pg.evaluate(()=>({y:document.documentElement.scrollHeight-document.documentElement.clientHeight,
                                   x:document.documentElement.scrollWidth-document.documentElement.clientWidth}));
  console.log(`  ${lbl.padEnd(9)} taşma: dikey ${o2.y}px, yatay ${o2.x}px  ${o2.y<=2&&o2.x<=2?"✓":"✗ TAŞIYOR"}`);
  await pg.screenshot({path:join(shots,`maxlen-${lbl.replace(/[: ]/g,"")}.png`)});
  await c.close();
}
await b.close(); ps.forEach(p=>p.close()); host.close(); process.exit(0);
