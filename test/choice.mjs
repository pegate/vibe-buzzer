// V2.4: Coktan secmeli e2e: gizlilik, siralama, tek puanlama, modlar arasi skor,
// projeksiyon kontrolu, yeni etkinlik ve yeniden baglanma.
import { io } from 'socket.io-client';
const URL=process.env.URL||'http://localhost:3000';
const PIN=process.env.HOST_PIN||'4826';
let pass=0,fail=0;
const ok=(v,msg)=>{ console.log(`${v?'  ✓':'  ✗'} ${msg}`);v?pass++:fail++;};
const wait=(ms=70)=>new Promise(r=>setTimeout(r,ms));
const connect=()=>new Promise((resolve,reject)=>{
  const s=io(URL,{transports:['websocket'],reconnection:false,timeout:3000});
  s.once('connect',()=>resolve(s));s.once('connect_error',reject);
});
const emit=(s,ev,obj={})=>new Promise(resolve=>{
  s.timeout(4000).emit(ev,obj,(err,r)=>resolve(err?{ok:false,reason:'timeout'}:r));
});
const opened=[];
try {
  const host=await connect();opened.push(host);
  const h=await emit(host,'host:login',{pin:PIN});ok(h.ok,'Host giriş yaptı');
  const board=await connect();opened.push(board);
  let stHost=null,stBoard=null,stPlayer=null;
  host.on('state',s=>stHost=s);
  board.on('state',s=>stBoard=s);
  board.emit('board:hello');
  await wait();
  ok((await emit(host,'host:setMode',{mode:'choice'})).ok,'Çoktan seçmeli moda geçildi');
  ok(!(await emit(host,'host:open')).ok,'Doğru şık seçilmeden tur açılamıyor');
  ok(!(await emit(host,'host:setCorrect',{choice:'E'})).ok,'Geçersiz şık reddedildi');
  ok((await emit(host,'host:setCorrect',{choice:'C'})).ok,'Doğru şık C tanımlandı');
  await wait();
  ok(stHost.correctChoice==='C' && !('correctChoice' in stBoard), 'Doğru şık sadece host durumunda');
  const players=[];
  for(let i=0;i<15;i++){
    const s=await connect();opened.push(s);
    const r=await emit(s,'join',{name:`Takım ${i+1}`});
    players.push({s,id:r.tableId,token:r.token});
    if(i===0){s.on('state',m=>stPlayer=m);}
  }
  const playersFirst=players[0];
  await wait(100);
  ok(stHost.connectedCount===15,'15 takım sisteme katıldı');
  const open=await emit(host,'host:open');
  ok(open.ok,'Tur doğru şıkla açıldı');
  const rid=open.roundId;
  ok(!(await emit(host,'host:setCorrect',{choice:'A'})).ok,'Açıkken doğru şık değiştirilemiyor');
  ok(!(await emit(host,'host:showScores',{show:true})).ok,'Tur açıkken projeksiyona puan tablosu açılamıyor');
  ok(!(await emit(players[0].s,'submitChoice',{roundId:rid,choice:'Z'})).ok,'Geçersiz cevap reddedildi');
  ok(!(await emit(players[0].s,'submitChoice',{roundId:rid-1,choice:'C'})).ok,'Eski roundId reddedildi');
  // Ilk yanlis, ikinci ilk dogru; 8 dogru, 4 yanlis, 3 yanitsiz.
  const choices=['A','C','C','B','C','D','C','C','A','C','C','C'];
  let got=[];
  for(let i=0;i<choices.length;i++) {
    got.push(await emit(players[i].s,'submitChoice',{roundId:rid,choice:choices[i]}));
    await wait(4);
  }
  await wait(100);
  ok(got.every(r=>r.ok) && new Set(got.map(r=>r.order)).size===12, '12 cevap kabul edildi, eşsiz gönderim sırası');
  ok(stBoard.entries.length===12 && stBoard.entries.every(e=>e.choice===undefined && e.points===undefined) && !('correctChoice' in stBoard),
    '⚑ Gösterim öncesi projeksiyona şık/puan/doğru şık gitmiyor');
  ok(stPlayer.entries.length===0 && !('correctChoice' in stPlayer) && !('leaderboard' in stPlayer),
    '⚑ Oyuncuya başka şık veya doğru cevap gönderilmiyor');
  const dupe=await emit(players[1].s,'submitChoice',{roundId:rid,choice:'A'});
  ok(dupe.ok && dupe.already && dupe.choice==='C', 'Çift gönderim ilk seçimi değiştirmiyor');
  const rejoin=await connect();opened.push(rejoin);
  const again=await emit(rejoin,'join',{name:'İkinci sekme',token:players[1].token});
  ok(again.choice==='C' && again.order===got[1].order,'İkinci sekme ilk cevabı ve zamanı geri alıyor');
  const locked=await emit(host,'host:lockReveal',{roundId:rid});
  ok(locked.ok,'Tur kilitlendi');
  await wait(90);
  const firstScored=stHost.leaderboard.reduce((a,r)=>a+r.score,0);
  const correct=choices.filter(c=>c==='C').length;
  ok(stBoard.correctChoice==='C' && stBoard.entries.length===correct,'Projeksiyon sadece doğru cevaplayanları gösteriyor');
  ok(stBoard.choiceDistribution.A===2 && stBoard.choiceDistribution.B===1 && stBoard.choiceDistribution.C===correct && stBoard.choiceDistribution.D===1,
    'Dağılım A/B/C/D doğru hesaplandı');
  ok(stBoard.entries.every((e,i)=>e.correctRank===i+1),'Hız sırası sadece doğrular arasında yeniden numaralanıyor');
  const points=stBoard.entries.map(e=>e.points);
  ok(points[0]===10 && points[1]===8 && points[2]===8 && points.slice(3).every(p=>p===7),
    'Puanlama 10/8/8/7 olarak dağıtıldı');
  // Ara / kilitli telefon / ayni etkinlik: eski token puani korur.
  const breakPhone=await connect();opened.push(breakPhone);
  const breakJoin=await emit(breakPhone,'join',{name:'Gecici isim',token:players[1].token});
  ok(breakJoin.ok && breakJoin.tableId===players[1].id && breakJoin.name==='Takım 2' &&
     stHost.leaderboard.find(t=>t.tableId===players[1].id)?.score===10,
     'Ara sonrasi tokenla donen telefon ayni takim ve puani koruyor');
  const twice=await emit(host,'host:lockReveal',{roundId:rid});
  await wait(80);
  ok(twice.ok && twice.already && stHost.leaderboard.reduce((a,r)=>a+r.score,0)===firstScored,
    'Çift kilitleme puanları ikinci kez artırmıyor');
  ok(!(await emit(players[12].s,'submitChoice',{roundId:rid,choice:'C'})).ok,'Kilitten sonra gelen cevap reddediliyor');
  ok(!(await emit(host,'host:setCorrect',{choice:'D'})).ok,'Gösterimden sonra doğru şık değiştirilemiyor');
  ok(!(await emit(host,'host:open')).ok,'Sonraki soruya geçmeden aynı doğru şıkla tur tekrar açılamıyor');
  const scoresOn=await emit(host,'host:showScores',{show:true});await wait(60);
  ok(scoresOn.ok && stBoard.boardView==='scores' && stBoard.leaderboard.length===15, 'Puan tablosu projeksiyonda açıldı');
  ok(stBoard.leaderboard[0].score===10 && stBoard.leaderboard.some(r=>r.score===0),'Puan tablosu sıralaması ve sıfır puanlar doğru');
  ok((await emit(host,'host:showScores',{show:false})).ok,'Sonuç ekranına dönüldü');
  await wait(45);
  ok(stBoard.boardView==='round' && stBoard.correctChoice==='C','Sonuç dağılımı geri geldi');
  ok((await emit(host,'host:next',{roundId:rid})).ok,'Sonraki soruya geçildi');
  ok(!(await emit(host,'host:open')).ok,'Yeni şık seçilmeden sonraki soru açılmıyor');
  ok((await emit(host,'host:setCorrect',{choice:'B'})).ok,'İkinci soru doğru şıkkı belirlendi');
  const second=await emit(host,'host:open');
  ok(second.ok && second.roundId>rid,'İkinci tur farklı ID ile açıldı');
  ok(!(await emit(players[3].s,'submitChoice',{roundId:rid,choice:'C'})).ok,'Eski turun cevabı yeni tura sızmıyor');
  const secondAns=await emit(players[0].s,'submitChoice',{roundId:second.roundId,choice:'B'});
  await emit(host,'host:lockReveal',{roundId:second.roundId});await wait(50);
  ok(secondAns.ok && stHost.leaderboard.find(t=>t.tableId===players[0].id).score===10, 'İkinci sorudan kazanılan puan birikti');
  const beforeSwitch=stHost.leaderboard.reduce((a,r)=>a+r.score,0);
  await emit(host,'host:setMode',{mode:'answer'});await wait(70);
  ok(stHost.mode==='answer' && stHost.leaderboard.reduce((a,r)=>a+r.score,0)===beforeSwitch,
    'Cevap Yazma moduna geçiş toplam puanı silmedi');
  await emit(host,'host:showScores',{show:true});await wait(60);
  ok(stBoard.boardView==='scores','Başka moddayken de genel puan tablosu yansıtılabiliyor');
  await emit(host,'host:showScores',{show:false});
  ok(!(await emit(host,'host:newEvent',{confirm:'hayır'})).ok,'Onaysız yeni etkinlik reddedildi');
  ok((await emit(host,'host:newEvent',{confirm:'YENI_ETKINLIK'})).ok,'Yeni etkinlik başlatıldı');
  await wait(80);
  ok(stHost.leaderboard.length===0 && stHost.tables.length===0 && stHost.totalCount===0 && stBoard.tables.length===0 && stHost.choiceHistory.length===0 && stHost.savedRounds===0,
    'Yeni etkinlik: eski takımlar, puan listesi ve geçmiş tamamen boş');
  const blocked=await emit(players[0].s,'join',{token:players[0].token,name:'Takım 1'});
  ok(!blocked.ok && blocked.reason==='removed','Eski telefon tokenı yeni etkinlikte reddediliyor');
  const fresh=await emit(players[0].s,'join',{name:'Yeni Haftanın Takımı'});
  ok(fresh.ok && fresh.name==='Yeni Haftanın Takımı' && fresh.tableId!==players[0].id,
    'Aynı telefon yeni takım adı ve yeni kimlikle katılabiliyor');
  await wait(60);
  ok(stHost.leaderboard.length===1 && stHost.leaderboard[0].name==='Yeni Haftanın Takımı' && stHost.leaderboard[0].score===0,
    'Yeni puan listesinde yalnızca bu etkinliğin takımı var');
  const textOpen=await emit(host,'host:open');
  const textResponse=await emit(players[0].s,'submit',{roundId:textOpen.roundId,text:'Orijinal cevap yazma'});
  ok(textResponse.ok,'Mevcut cevap yazma modu yeni katılımla hâlâ çalışıyor');
  await emit(host,'host:lockReveal',{roundId:textOpen.roundId});
  await emit(host,'host:next',{roundId:textOpen.roundId});
  await emit(host,'host:setMode',{mode:'buzzer'});
  const bOpen=await emit(host,'host:open');
  ok((await emit(players[0].s,'buzz',{roundId:bOpen.roundId})).ok,'Mevcut buzzer modu hâlâ çalışıyor');
} finally {
  opened.forEach(s=>s.close());
}
console.log(`\n  ${pass} geçti, ${fail} kaldı\n`);
process.exit(fail?1:0);
