# The Vibe Project — QuizNight Canlı Sistem

Üç modlu canlı yarışma sistemi. Donanım yok, uygulama indirme yok — her şey tarayıcıda.

| Mod | Ne yapar |
|-----|----------|
| **✍️ Cevap Yazma** *(bu haftanın modu)* | Takımlar cevabı telefondan **yazar**. Kim ne kadar sürede ne yazmış, host "göster" diyene kadar projeksiyonda **görünmez** — kopya olmaz. |
| **🔔 Buzzer** | En hızlı basan söz hakkını alır. Cevap sözlü verilir. |
| **🔤 Çoktan Seçmeli** | A–D seçilir, gönderilir; doğru cevaba göre hız bonuslu 10/8/8/7 puan otomatik verilir. |

Cevap Yazma ve Buzzer modlarında puanlamayı host yapar; Çoktan Seçmeli modunda doğru cevapların puanları otomatik hesaplanır.

## Üç ekran

| Ekran | Adres | Kim açar |
|-------|-------|----------|
| **Oyuncu** | `/` | Her masadan biri, telefondan (QR ile) |
| **Sunum** | `/board` | Projeksiyona bağlı laptop |
| **Yönetici** | `/host` | Sunucu (telefon ya da laptop), PIN ile |

## Etkinlik akışı (cevap yazma modu)

1. Laptopta `/board`'u aç, projeksiyona tam ekran ver (F11). Dev QR çıkar.
2. Her masadan biri QR'ı okutur, takım adını yazar. Bağlananlar ekranda görünür.
3. Kendi telefonunda `/host`'u aç, PIN'i gir. Mod: **✍️ Cevap Yazma**.
4. Soruyu mikrofonla oku → **SORUYU AÇ**. Telefonlarda cevap kutusu açılır, süre başlar.
5. Projeksiyonda **sadece** "7 / 12 takım cevapladı" ve cevaplayan takımların isimleri görünür.
   Cevap metni bu aşamada sunucudan projeksiyona hiç gönderilmez.
6. Herkes yazınca → **KİLİTLE & GÖSTER**. Gönderim kapanır, projeksiyonda hıza göre sıralı
   liste açılır: takım adı, cevabı, süresi. 6'şar takımlık sayfalar; host "Sonraki ▶" ile çevirir.
7. Puanları sen verirsin. → **Sonraki Soru** ile temizle, devam et.

Gece boyunca verilen bütün cevaplar süreleriyle kaydedilir; yönetici panelinden
**CSV / JSON** olarak indirilebilir. Puan itirazı olursa yazılı kayıt elinde olur.

## Kurulum (yerel)

```bash
npm install
npm start
```

- Oyuncu: http://localhost:3000/
- Sunum: http://localhost:3000/board
- Yönetici: http://localhost:3000/host (varsayılan PIN: `4826`)

Aynı wifi'deki telefonlar laptopun yerel adresine (`http://192.168.x.x:3000`) bağlanabilir.
İnternet kesilse bile bu şekilde gece devam eder.

## Buluta deploy (Railway)

Repo bağlı; `npm start` ile ayağa kalkar. Ortam değişkenleri:

| Değişken | Varsayılan | Açıklama |
|----------|-----------|----------|
| `PORT` | 3000 | Deploy servisi otomatik verir |
| `HOST_PIN` | `4826` | Yönetici PIN'i — **değiştir** |
| `MAX_TABLES` | `60` | En fazla kaç masa katılabilir |

### Cevapların dışa aktarımı

Yönetici panelinde **CSV indir / JSON indir** butonları var. Doğrudan adresten de alınabilir:

```
/export?format=csv&token=<host oturum token'ı>
/export?format=json&token=<host oturum token'ı>
```

Geçerli host oturumu olmadan indirilemez. CSV, Excel'in Türkçe karakterleri doğru okuması
için BOM ve noktalı virgül ayracıyla üretilir. Sütunlar: tur, mod, zaman, sıra, takım,
cevap, saniye. Son 60 tur saklanır.

> Ücretsiz servisler uzun süre boşta kalınca uyur. Etkinlikten ~10 dk önce adresi bir kez aç.

## Tasarım kararları (neden böyle)

- **Süre sunucu saatiyle damgalanır.** Telefonun saatine güvenilmez; damga, isteğin sunucuya
  ulaştığı andır. Herkes aynı wifi'deyse adil olur.
- **Gönder = kesin.** Cevap düzenlenebilseydi herkes son saniyeye kadar bekler, hız ölçümü
  anlamsızlaşırdı. Kutunun üstünde bu açıkça yazıyor.
- **Enter göndermez**, sadece buton gönderir. Yanlışlıkla yarım cevap gitmesin diye.
- **Cevaplar role göre kısılır.** Metin sunucudan oyunculara hiç gitmez; projeksiyona ancak
  "göster" dendikten sonra gider. Tarayıcı konsolundan bakılsa bile veri orada değildir.
- **Kendi kendini toparlar.** Sunucu yeniden başlarsa telefonlar ellerindeki token+isimle
  geri gelir ve masalar otomatik yeniden kurulur; kimse QR'ı tekrar okutmaz.
- **Sayfa başına 6 takım + otomatik sığdırma.** Liste ekrana sığmazsa orantılı küçülür;
  6 takımın hepsi 120 karakterlik cevap yazsa bile 720p, 1080p ve 4:3'te taşma olmuyor.
- **Bir soket tek rolde, tek odada durur.** Önce board sonra oyuncu olan soket eski odadan
  çıkarılır; yoksa gösterimden sonra projeksiyon yayınındaki cevap metinleri oyuncuya da ulaşırdı.
- **Silinen masanın token'ı iptal edilir.** Yoksa telefon eski token'la geri gelip masayı yeniden
  kurardı. Tur açıkken masa silinemez.
- **Bozuk mesaj sunucuyu düşüremez.** Gelen her alan tip kontrolünden geçer, her handler
  sarmalanmıştır, beklenmedik istisna süreci öldürmez.
- **PIN denemesi soket bazlı sınırlanır**, IP bazlı değil — kafede herkes aynı IP'den
  görünebildiği için IP bazlı sınır host'un kendisini kilitleyebilirdi.
- **Gönderimde zaman aşımı var.** Zayıf wifi'de buton sonsuza kadar "Gönderiliyor…" kalmaz,
  "TEKRAR DENE"ye döner ve yazılan metin kutuda durur.
- **Ekran uykusu engellenir.** Oyuncu telefonu soru beklerken kararmaz, projeksiyon laptopu
  gece boyunca uyumaz (Screen Wake Lock). Desteklemeyen tarayıcıda sessizce devre dışı kalır.
- **Her tur arşivlenir.** "Sonraki Soru"ya basınca cevaplar ekrandan silinir ama kayıttan
  silinmez; dışa aktarımda hepsi durur.

## Testler

```bash
npm install
bash test/restart.sh     # sunucuyu temiz başlat (test öncesi)
npm test                 # işlevsel (34) + sertleştirme (14)
npm run test:restart     # sunucuyu gerçekten kill -9 ile öldürüp toparlanmayı ölçer
npm run test:visual      # mobil + projeksiyon, test/shots/ altına kare atar
npm run test:maxlen      # 120 karakterlik uç durumda projeksiyon taşıyor mu
```

**sim.mjs (34)** — 15 takımın eş zamanlı cevabı, sıra numaralarında çakışma/atlama olmaması,
sürelerin artan sırada olması, projeksiyona metin sızmaması, oyuncuya başkasının cevabının
gitmemesi, çift gönderimin cevabı değiştirmemesi, boş/geç/eski-tur cevaplarının reddedilmesi,
kopan masanın aynı token ile geri dönmesi, host komutlarının oyuncuya kapalı olması,
buzzer modunun bozulmamış olması.

**hardening.mjs (22)** — 325 bozuk mesaj karşısında sunucunun ayakta kalması, roundId
zorunluluğu, host'un verdiği adın oyuncu yeniden bağlanınca geri dönmemesi, geçersiz host
oturumunun ayırt edilmesi, sayaç paydasının bozulmaması, ACK kaybolsa bile oyuncunun
cevabını öğrenmesi, PIN deneme sınırı (gerçek host'u kilitlemeden), yetki kontrolü,
dışa aktarımın yetkisiz erişime kapalı olması ve CSV/JSON içeriğinin doğruluğu.

**restart-recovery.mjs (12)** — etkinlik ortasında sunucu `kill -9` ile öldürülür; 5 telefon
QR okutmadan kendiliğinden geri döner, takım adları korunur, host PIN ile tekrar girer,
yeni tur sorunsuz çalışır. (Yarıda kalan turun cevapları bilinçli olarak silinir.)

## Durum ve bilinen sınırlar

Durum bellekte tutulur (bir etkinlik = bir oturum). Sunucu yeniden başlarsa:

- Masalar telefonlardan **otomatik geri kurulur** (token ile), kimse QR okutmaz.
- **Yarıda kalan turun cevapları silinir.** Bu bilinçli: sunucu kapalı turla açılır,
  soruyu yeniden sorarsın. Testle doğrulanmıştır.

Tek Node.js süreci için tasarlandı; birden fazla instance ile çalıştırma (durum paylaşılmaz).

---

## v2.4 — Çoktan Seçmeli ve Genel Puan Tablosu

Çalışan **Cevap Yazma** ve **Buzzer** modlarının yanına bağımsız bir **Çoktan Seçmeli** modu eklendi.

1. Host `/host` panelinde **Çoktan Seçmeli** modunu seçer.
2. Host **A / B / C / D** arasından **doğru şıkkı** belirler. Doğru şık seçilmeden **İŞARETLEMEYİ AÇ** kullanılamaz. Açılan soruda doğru şık değiştirilemez.
3. Oyuncu telefonda şıkkı seçer; **GÖNDER** butonuna basınca cevap kesinleşir. Gönderme zamanı **sunucuda** ölçülür. İlk kabul edilen cevap geçerlidir; ACK kaybolursa tekrar deneme ilk cevabı değiştirmez.
4. Host **KİLİTLE & GÖSTER** dediğinde doğru cevap verenler sunucu kabul sırasına göre puan alır: **1. doğru +10**, **2. ve 3. doğru +8**, **sonraki doğrular +7**, **yanlış/boş 0**. Aynı kilitleme komutunun ikinci kez gelmesi puanı artırmaz.
5. Projeksiyonda **doğru şık, A–D cevap dağılımı ve sadece doğru cevaplayanların hız/puan sıralaması** aynı anda görünür. Beşten fazla doğru cevap varsa host **Önceki / Sonraki** liste düğmeleriyle dolaşır. Yanlış/cevapsız takımlar sonuç isim listesinde gösterilmez.
6. Host **Puan Tablosunu Yansıt** ile biriken toplam puanları projeksiyona gönderir; **Sonuç Ekranına Dön** ile geri döner. Puanlar mod değiştirilince ve sonraki soruya geçince **korunur**. Eşit puanlarda sıralama derecesi aynıdır.
7. **Yeni Etkinlik Başlat** için host açık turu kapatır ve onay metni olarak `YENİ` yazar. Bütün puanlar, soru geçmişi ve eski takım kayıtları silinir. Telefonlar **yeni takım adı girişine** döner. Normal soru aralarında takım oturumu ve puanlar korunur.
8. Host panelindeki **Puan ve Soru Geçmişi** ayrıntısında her takımın hangi şıkkı ne kadar sürede işaretlediği ve ne kadar puan aldığı görülebilir. `/export` üzerinden CSV/JSON alındığında çoktan seçmeli şık/puan/doğru şık bilgileri de kayıt edilir.

### Sunucu / güvenlik notları

- Doğru şık **tur gösterilmeden önce yalnızca host socket durumundadır**. Oyuncular kendi cevapları dışında hiçbir takımın cevabını almaz.
- Puanlar soru **kilitlenene kadar** hesaplanmaz. Projeksiyonda puan tablosuna geçiş açık turda yasaktır.
- Geçmiş ve puanlar **RAM'dedir**; sunucu yeniden başlatılırsa silinir. Bu, bu sürüm için bilinçli tercih edildi.
- Takım adı silindiğinde o takımın toplam puanı da genel tabloda kaldırılır. Başka takımların önceki sorudaki puanları geriye dönük değiştirilmez.
- Canlıya almadan önce gerçek **Android, iPhone ve projeksiyon** üzerinde prova yapın.

### Testler

Otomatik testler için aşağıdaki komutu çalıştırın:

```bash
npm test        # izole test sunucularında eski + yeni 110 kontrolü çalıştırır
```

Bu `npm test` komutu her test grubu için ayrı, geçici bir test sunucusu açar; canlı sunucunun 3000 portuna dokunmaz. `npm run test:choice` komutu ise önce elle başlatılmış bir sunucuya bağlanır ve onun tur/puan durumunu değiştirir; canlı ortamda çalıştırmayın.

---

## v2.4.1 — Yönetici onay pencereleri

`/host` ekranındaki yerleşik tarayıcı `confirm()`, `prompt()` ve `alert()` pencereleri yerine mor tema ile uyumlu, tek tip bir pencere eklendi.

- **Sonraki Soru:** Yeni soruya geçiş için özel onay penceresi. Puanlar korunur.
- **Yeni Etkinlik:** Sıfırlamanın kapsamı açıklanır; **YENİ** yazılmadan onay aktif olmaz.
- **Takımı Sil:** Silinecek takımın adı ve puanlara etkisi gösterilir.
- **Takım Adını Değiştir:** Mevcut ad doldurulur, 24 karakter sınırı vardır.
- **Hata/bağlantı bildirimleri:** Tarayıcı uyarısı yerine aynı tasarımda bilgilendirme açılır.

Onaylar Socket.IO yanıtı gelince tamamlanır. Sunucu hatasında pencere açık kalır ve hata mesajı gösterilir. Beklerken ikinci kez işlem başlatılamaz. `Escape`, arka plana tıklama veya **Vazgeç** ile iptal edilebilir (sunucu işlemi sürerken kapatılamaz).

**Test:**

```bash
npm test              # Mevcut 3 modun sunucu/Socket.IO testleri
npm run test:modals  # Chromium kuruluysa 18 arayüz kontrolü (izole Socket.IO mock)
```

`npm run test:modals` tarayıcı testidir; Chromium bulunamazsa `CHROMIUM_PATH` ile yolu belirtebilirsin. Bu test, sunucu uçtan uca testi yerine geçmez. `npm test` üç modun işlevsel sunucu testlerini kendi geçici portlarında çalıştırır.
