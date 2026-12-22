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
- **Oyun Alanı:** Günün Oyunu, ortak takvimdeki film hakkında beş sorudan oluşur ve 60 saniye sürer. Mobil uygulama oturumlu RPC üzerinden İstanbul tarihine ait paketi okur ve oyunun sonucunu cihazda saklar.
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
