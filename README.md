# The Vibe Project — QuizNight Canlı Sistem

İki modlu canlı yarışma sistemi. Donanım yok, uygulama indirme yok — her şey tarayıcıda.

| Mod | Ne yapar |
|-----|----------|
| **✍️ Cevap Yazma** *(bu haftanın modu)* | Takımlar cevabı telefondan **yazar**. Kim ne kadar sürede ne yazmış, host "göster" diyene kadar projeksiyonda **görünmez** — kopya olmaz. |
| **🔔 Buzzer** | En hızlı basan söz hakkını alır. Cevap sözlü verilir. (Rafta duruyor, istenince seçilir.) |

Puanı sistem tutmaz; sunucu sözlü/yazılı cevabı değerlendirip puanı kendi verir.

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
