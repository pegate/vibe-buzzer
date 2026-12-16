// v2.4.1 — Host modalının tarayıcıda görsel/etkileşim smoke testi.
// Socket.IO davranışı bellek içi mock ile izole edilir. Sunucu entegrasyonu npm test ile ayrıca doğrulanır.
// Gereken: Playwright ve kurulu Chromium. npm run test:modals (CHROMIUM_PATH ile yol verilebilir).
import { chromium } from 'playwright';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const root=join(dirname(fileURLToPath(import.meta.url)),'..');
const raw=fs.readFileSync(join(root,'public/host/index.html'),'utf8');
const css=fs.readFileSync(join(root,'public/style.css'),'utf8');
// Tarayıcı ağ istekleri güvenlik politikaları nedeniyle engellense bile arayüz testi yapılabilsin.
const stub=`<script>
window.io=function(){
  const listeners=new Map();
  const state={mode:'answer',open:false,revealed:false,roundId:0,page:0,pageCount:1,
    entries:[],tables:[{id:'t1',name:'Deneme Takımı',connected:true}],correctChoice:null,
    answered:0,expected:0,connectedCount:1,totalCount:1,leaderboard:[],choiceHistory:[],savedRounds:0,boardView:'round'};
  const mock={calls:[],state,failNext:false,dispatch(ev,arg,cb){
    mock.calls.push({ev,arg});
    if(ev==='host:login'){cb?.({ok:true,token:'test-token'});queueMicrotask(()=>mock.push());return}
    if(ev==='host:next'||ev==='host:newEvent'||ev==='host:removeTable'||ev==='host:renameTable'){
      if(mock.failNext){mock.failNext=false;cb?.({ok:false,error:'Deneme amaçlı sunucu hatası'});return}
      if(ev==='host:next'){state.roundId++;state.entries=[];state.revealed=false}
      if(ev==='host:newEvent'){state.leaderboard=[];state.choiceHistory=[];state.savedRounds=0;state.roundId++}
      if(ev==='host:removeTable'){state.tables=state.tables.filter(t=>t.id!==arg.tableId);state.totalCount=state.tables.length;state.connectedCount=state.tables.length}
      if(ev==='host:renameTable'){state.tables=state.tables.map(t=>t.id===arg.tableId?{...t,name:arg.name}:t)}
      mock.push();cb?.({ok:true});return;
    }
    cb?.({ok:true});
  },push(){listeners.get('state')?.({...state,entries:[...state.entries],tables:[...state.tables],leaderboard:[...state.leaderboard],choiceHistory:[]})}};
  const sock={connected:true,io:{on(){}},on(ev,fn){listeners.set(ev,fn);return sock},
    emit(ev,arg,cb){mock.dispatch(ev,arg,cb);return sock},timeout(){return {emit(ev,arg,cb){mock.dispatch(ev,arg,res=>cb(null,res));return sock}}}};
  window.__hostFake=mock;
  queueMicrotask(()=>listeners.get('connect')?.());
  return sock;
};
</script>`;
const content=raw.replace('<link rel="stylesheet" href="/style.css" />',
    '<style>'+css.replace(/@import[^;]+;/g,'')+'</style>')
  .replace('<script src="/socket.io/socket.io.js"></script>',stub);
let browser,pass=0;
const check=(v,m)=>{if(!v)throw new Error('HATA: '+m);console.log('  ✓ '+m);pass++};
try{
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
  const page=await browser.newPage({viewport:{width:390,height:844}});
  const dialogs=[];page.on('dialog',d=>{dialogs.push(d.type());void d.dismiss()});
  await page.setContent(content,{waitUntil:'domcontentloaded'});
  await page.locator('#pin').fill('4826');
  await page.locator('#loginBtn').click();
  await page.locator('#panel').waitFor({state:'visible'});
  const popup=page.locator('#hostModalOverlay');
  await page.locator('#nextBtn').click();
  check(await popup.isVisible(),'Sonraki Soru özel modal ile açılıyor');
  check((await page.locator('#hostModalTitle').textContent()).includes('Sonraki'),'Sonraki Soru başlığı görünüyor');
  await page.keyboard.press('Escape');
  check(!(await popup.isVisible()),'Escape iptal ediyor');
  await page.locator('#nextBtn').click();
  await page.locator('#hostModalCancel').click();
  check(!(await popup.isVisible()),'Vazgeç iptal ediyor');
  await page.locator('#nextBtn').click();
  await page.locator('#hostModalConfirm').click();
  await popup.waitFor({state:'hidden'});
  check((await page.evaluate(()=>__hostFake.calls.filter(x=>x.ev==='host:next').length))===1,'Onay yalnızca bir sunucu komutu gönderiyor');
  await page.locator('#nextBtn').click();
  await page.evaluate(()=>__hostFake.failNext=true);
  await page.locator('#hostModalConfirm').click();
  await page.locator('#hostModalError').waitFor({state:'visible'});
  check(await popup.isVisible(),'Sunucu hatasında modal açık kalıyor');
  await page.locator('#hostModalConfirm').click();
  await popup.waitFor({state:'hidden'});
  check(true,'Sunucu yeniden başarılı olunca modal kapanıyor');
  await page.locator('#newEventBtn').click();
  check(await popup.isVisible(),'Yeni Etkinlik modal ile açılıyor');
  if(process.env.MODAL_PREVIEW){await page.waitForTimeout(350);await page.screenshot({path:process.env.MODAL_PREVIEW});}
  check(await page.locator('#hostModalConfirm').isDisabled(),'YENİ yazmadan onay pasif');
  await page.locator('#hostModalInput').fill('yanlış');
  check(await page.locator('#hostModalConfirm').isDisabled(),'Yanlış doğrulama metni kabul edilmiyor');
  await page.locator('#hostModalInput').fill('yeni');
  check(await page.locator('#hostModalConfirm').isEnabled(),'Türkçe küçük harfle yeni kabul ediliyor');
  await page.locator('#hostModalInput').press('Enter');
  await popup.waitFor({state:'hidden'});
  check((await page.evaluate(()=>__hostFake.calls.filter(x=>x.ev==='host:newEvent').length))===1,'Yeni Etkinlik tek onayla sıfırlanıyor');
  await page.locator('[data-rn]').first().click();
  check(await popup.isVisible(),'İsim değiştirme özel modal ile açılıyor');
  await page.locator('#hostModalInput').fill('Yeni Takım');
  await page.locator('#hostModalConfirm').click();
  await popup.waitFor({state:'hidden'});
  check(await page.getByText('Yeni Takım',{exact:true}).count()===1,'Yeni takım adı ekrana yazıldı');
  await page.locator('[data-del]').first().click();
  check(await popup.isVisible(),'Takımı Sil özel modal ile açılıyor');
  await page.locator('#hostModalConfirm').click();
  await popup.waitFor({state:'hidden'});
  check(await page.locator('[data-del]').count()===0,'Takım silme tamamlandı');
  check(dialogs.length===0,'Host işlemlerinde yerleşik tarayıcı diyaloğu hiç açılmadı');
  const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth);
  check(overflow<=1,'390px mobil ekranda yatay taşma yok');
  console.log(`\n${pass}/${pass} host modal arayüz kontrolü başarılı`);
} finally{if(browser)await browser.close()}
