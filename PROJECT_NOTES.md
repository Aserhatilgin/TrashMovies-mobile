# 🗑️ TrashMovies - Proje Rehberi ve Mimarisi

## 🎯 Proje Vizyonu
TrashMovies, "kötü filmleri" (çöp filmler) listeleyen, kullanıcıların bu filmleri oyladığı, günlük mini sinema trivia oyunları oynadığı ve streak (seri) yaptığı oyunlaştırılmış (gamified) bir platformdur.

## 🛠️ Teknoloji Yığını (Tech Stack)
- **Backend & Veritabanı:** Supabase (PostgreSQL, Supabase Auth)
- **Web:** Next.js (App Router, Tailwind CSS)
- **Mobile:** React Native (Expo, Expo Router)
- **State Management:** Redux Toolkit
- **Tasarım Dili:** Koyu tema (Dark Mode) ağırlıklı, kırmızı/siyah tonlar.

## 📁 Mobil Klasör Mimarisi
Tüm geliştirme `src/` klasörü içinde yapılacaktır:
- `src/app/`: Expo Router sayfaları ve navigasyon (Drawer ve Tabs).
  - `(auth)`: Login, Register gibi giriş sayfaları.
  - `(tabs)`: Ana Sayfa, Kategoriler, Oyunlar, Profil.
- `src/components/`: Yeniden kullanılabilir UI bileşenleri.
- `src/constants/`: Renkler (`Colors.ts`) ve Dil sözlükleri (`Translations.ts`).
- `src/lib/`: Supabase client (`supabase.ts`) ve API istekleri.
- `src/store/`: Redux slice'ları.

## ⚠️ Kesin Kodlama Kuralları (AI Asistanı İçin)
1. **ASLA** sayfa içinde doğrudan renk kodu (hex, rgb) kullanma. Her zaman `src/constants/Colors.ts` dosyasındaki `theme` objesinden çek.
2. **ASLA** sayfa içine doğrudan statik metin (Türkçe/İngilizce) yazma. Her zaman `src/constants/Translations.ts` dosyasından `lang` objesini kullan.
3. **Yönlendirmeler:** React Navigation yerine her zaman `expo-router` (`useRouter`, `Link`) kullan.

## 📱 Temel Ekranlar ve Özellikler
- **Ana Sayfa:** Günün çöp filmi önerisi ve sağ üstte 🔥 Streak (Seri) sayacı.
- **Kategoriler:** Oyunculuk, senaryo, görsel efekt faciaları gibi alt başlıklar.
- **Oyun Alanı:** Günün Oyunu, ortak takvimdeki film hakkında beş sorudan oluşur ve 60 saniye sürer. Yeni mobil sürüm denemeyi oturumlu oyun RPC'leriyle yürütür. Sunucu süreyi, sonucu ve puanı kesinleştirir.
- **Profil:** Kullanıcı seviyesi, oyun puanları, ayarlar.

## Günün Oyunu İçerik Yayını

`scripts/tmdb/daily-game-batch-cli.ts` bir İstanbul tarih aralığı için `daily_movies`
takvimini okur, mevcut TMDB üreticisini ve mobil paket doğrulayıcısını kullanarak JSON
manifesti hazırlar. Önizleme Supabase'e yazmaz. Yayın komutu aynı manifesti doğrular,
takvim eşleşmesini yeniden kontrol eder ve mevcut `publish_daily_game_package` RPC'siyle
eksik günleri ekler. Başarılı eklemeler korunur ve aynı manifestle tekrar çalışılabilir.
Oturumlu mobil kullanıcı, gelecekteki paketleri ancak kendi İstanbul yayın gününde
alabilir. Supabase MCP doğrulama için salt okunur kalır.

[Önizleme, yayın ve tekrar çalıştırma komutları](scripts/tmdb/README.md#preview-and-publish-an-istanbul-date-range)

### 2 Ocak–1 Nisan 2027 uzak yayını

22 Aralık 2026'da onaylı İstanbul takvimi `hgresgufhvouhckqlkzy` projesine tek
toplu işlemle 90 yeni film ataması olarak eklendi. Aynı önizleme manifestindeki
90 oyun paketi ve 450 soru mevcut toplu yayın komutuyla yayımlandı.

Salt okunur doğrulamada 210 ortak takvim kaydı ve 102 oyun paketi sayıldı. Her iki
takvimin son günü 1 Nisan 2027. Önceki 120 takvim kaydı, 12 oyun paketi ve 60
filmlik kişisel öneri havuzu korundu. Yerel ve uzak 24 migration sürümü eşleşti.
Oturumlu Expo test hesabı bugünün oyununu okuyabildi. Gelecekteki 90 paketin tamamı
oyun RPC'sinde boş döndü ve paket tablosuna doğrudan erişim reddedildi.

### Sunucu denemesi ve puan geçişi

Yeni mobil sürüm deneme ve sonuçları sunucudan okur. Sayaç sunucu bitiş zamanını
kullanır. Sonuç ekranı doğru, yanlış ve boş cevapları, kazanılan puanı ve beş
sorunun incelemesini gösterir. Oyun ve Profil aynı puan ve seviye özetini paylaşır.
Puanlı oyun hazır olana kadar yeni sürüm etkinleştirme durumunu gösterir. Önceki
sürüm, İstanbul kesim tarihine kadar mevcut okuma RPC'sini kullanabilir. Cihazdaki
eski denemeler puan geçmişine aktarılmaz.

Yayın sırası yeni migration, mobil sürüm ve yetkili süre aşımı göreviyle başlar.
Ardından eski paket erişiminin kesimi ve puanlı oyunun başlangıcı ayrı
transaction'larda, gelecekteki İstanbul tarihleriyle planlanır.
[Veritabanı testleri ve yayın komutları](supabase/tests/README.md#server-daily-game-scoring)

### 28 Aralık 2026 yayın kontrolü

Üretim hedefi `hgresgufhvouhckqlkzy`. Dry-run yalnızca
`20261222000001_add_server_daily_game_scoring.sql` migration'ını gösterdi.
Yayın öncesinde 210 takvim kaydı, 102 oyun paketi ve 60 öneri filmi doğrulandı.
İlk uygun geçiş tarihi 29 Aralık 2026 saat 00.00 İstanbul saati.

Canlı kontrolde yeni istemcinin etkinleştirme mesajını, eski RPC'nin kesime
kadar bugünün paketini döndürdüğünü ve süre aşımı görevinin başarıyla
çalıştığını doğrula. Kesimden sonra eski RPC boş dönmeli. İlk puanlı turda
cevap anahtarı yalnızca kesinleşen sonuçta görünmeli. Oyun ve Profil toplamı
aynı denemeyi yeniden açınca değişmemeli.
