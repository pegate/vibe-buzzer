# The Vibe Project — QuizNight Buzzer

Canlı buzzer sistemi. Her masa telefondan katılır, soru sorulunca en hızlı basan masalar
sırayla projeksiyon ekranında görünür. Puanı sunucu tutmaz — sen sözlü cevabı alıp puanı
kendin verirsin. Donanım yok, uygulama indirme yok; her şey tarayıcıda çalışır.

## Üç ekran

| Ekran | Adres | Kim açar |
|-------|-------|----------|
| **Oyuncu** | `/`        | Her masadan biri, telefondan (QR ile) |
| **Sunum** | `/board`    | Projeksiyona bağlı laptop |
| **Yönetici** | `/host`  | Sen (telefon ya da laptop), PIN ile |

## Kurulum (yerel test)

```bash
npm install
npm start
```

Sonra tarayıcıda:
- Oyuncu: http://localhost:3000/
- Sunum: http://localhost:3000/board
- Yönetici: http://localhost:3000/host  (varsayılan PIN: `4826`)

> Not: Websocket gerektirdiği için Vercel'in serverless yapısına **uygun değildir**.
> Kalıcı sunucu tutan bir servise deploy et (aşağıda).

## Buluta deploy (Render — ücretsiz, önerilen)

1. Projeyi bir GitHub reposuna at.
2. [render.com](https://render.com) → **New → Web Service** → repoyu seç.
3. Ayarlar:
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Environment → Add:** `HOST_PIN` = kendi belirlediğin PIN (örn. `1453`)
4. Deploy bitince sana `https://xxxx.onrender.com` gibi bir adres verir.
   - Oyuncular: `https://xxxx.onrender.com/`
   - Sunum: `.../board`
   - Yönetici: `.../host`

> Railway de aynı şekilde çalışır (Start Command `npm start`). Ücretsiz Render servisi
> uzun süre boşta kalınca uykuya geçer; etkinlikten ~5 dk önce bir kez açıp uyandır.

## Ayarlar (ortam değişkenleri)

| Değişken | Varsayılan | Açıklama |
|----------|-----------|----------|
| `PORT` | 3000 | Sunucu portu (deploy servisi otomatik verir) |
| `HOST_PIN` | `4826` | Yönetici paneli parolası (sayısal) — **mutlaka değiştir** |
| `MAX_TABLES` | `60` | En fazla kaç masa katılabilir |

## Etkinlikte kullanım akışı

1. Laptopta `/board`'u aç, projeksiyona tam ekran ver (F11). Ekranda **dev QR kod** çıkar.
2. Her masadan biri QR'ı okutup takım adını yazar. Bağlananlar projeksiyonda chip olarak görünür;
   "X masa bağlı" sayısı dolunca başla. (QR ayrıca `/host`'ta da var.)
3. Kendi telefonunda `/host`'u aç, PIN'i gir.
4. Soruyu mikrofonla oku → **TURU AÇ (BAS!)**'a bas. Masaların butonu aktifleşir.
5. Basanlar 🥇🥈🥉 sırayla ekrana düşer, birincisi büyük görünür. İlk masa sözlü cevap verir.
   - Bildi → puanı sen (elle) verirsin.
   - Bilemedi → sıradaki masaya söz verirsin (sırayı ekranda görüyorsun).
6. **Sonraki Soru** → sıra temizlenir, yeni tura hazır. Böyle devam.

- **Basmayı Durdur:** basışı kapatır ama sırayı ekranda tutar (süre dolunca kullan).
- **Tur açıkken "TURU AÇ" kilitlenir** ("BUZZER AÇIK") — yanlışlıkla sırayı silemezsin.
- **Bağlantı kesilirse** oyuncu/yönetici otomatik yeniden bağlanır; kimse adını/yerini kaybetmez.
- Her ekranın köşesinde 🟢/🔴 **bağlantı göstergesi** var.

## Adalet notu

Basış sırası, isteğin sunucuya **ulaştığı an** sunucu saatiyle damgalanır — telefonun
saatine güvenilmez. Herkes aynı wifi'deyse adil olur. Kafenin wifi'si zayıfsa çok yakın
iki basışta kendi gözlemine güven ("ikiniz berabereydiniz, siz cevaplayın"). İleride
istenirse sunucuyu etkinlik yerinde (laptopta) çalıştıran "yerel mod" eklenebilir;
bu, internet gecikmesini tamamen ortadan kaldırır.

## Teknik

- **Sunucu:** Node.js + Express + Socket.IO (tek servis, üç ekranı da sunar).
- **İstemci:** çerçevesiz, hızlı yüklenen HTML/CSS/JS. Marka: The Vibe Project.
- **Durum:** bellekte tutulur (sunucu yeniden başlayınca sıfırlanır — bir etkinlik = bir oturum).
- Yeniden bağlanma: telefon kilitlenir/sayfa yenilenirse masa adı korunur (localStorage token).

## Sonraki adımlar (ileride)

- Klasik mod (A/B/C/D, otomatik puan)
- Çoklu oda / etkinlik kodu
- Yerel (çevrimdışı) mod
