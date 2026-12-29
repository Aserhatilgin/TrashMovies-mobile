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

### 28 Aralık 2026 üretim yayını

PR #5, `cdcabd4` ile main dalına birleştirildi. `hgresgufhvouhckqlkzy`
projesine dry-run sonucundaki tek migration
`20261222000001_add_server_daily_game_scoring.sql` uygulandı. Yerel ve uzak
25 sürüm eşleşti. 210 takvim kaydı, 102 oyun paketi ve 60 öneri filminin
yayın öncesi ve sonrası özetleri aynı kaldı.

Normal Expo Go oturumunda Oyun ve Profil, Çaylak seviyesini ve sonraki
seviyeye kalan 200 puanı gösterdi. Puanlama kapalıyken eski RPC bugünün
paketini döndürdü ve ertesi günün paketini gizledi. `pg_cron` 1.6.4 ile
`trashmovies-settle-expired-daily-games` görevi postgres rolünde dakikada
bir çalışıyor. İlk başarılı çalıştırma İstanbul saatiyle 16.26'da kaydedildi.

Eski paket erişiminin kesimi ve puanlı başlangıç ayrı transaction'larda
29 Aralık 2026 saat 00.00 İstanbul saatine planlandı (28 Aralık 21.00 UTC).
İki tarih de doğrulandı. Planlama sırasında deneme ve puan kaydı sayısı sıfırdı.

Geçiş sonrası canlı kontrolde eski RPC boş dönmeli. İlk puanlı turda
cevap anahtarı yalnızca kesinleşen sonuçta görünmeli. Oyun ve Profil toplamı
aynı denemeyi yeniden açınca değişmemeli.

## 29 Aralık 2026 · Profil ekranı

Profil adı ve avatarı, onboarding'in `profiles` tablosuna kaydettiği
seçimlerden geliyor. `initialize_user_domain` yanıtındaki profil Redux'ta
oturumla birlikte tutuluyor. Hesap değişiminde kimlik ve istatistikler
temizleniyor. Geciken yanıtlar yeni hesabın verilerini değiştiremiyor.

Seviye kartı Oyun ekranıyla aynı `get_my_game_progress` özetini kullanıyor.
İlerleme, mevcut seviye eşiği ile bir sonraki eşik arasında hesaplanıyor.
Son seviyede çubuk dolu gösteriliyor. Günlük seri mevcut aktivite özetinden
geliyor. Film Zevkim ile Kaydedilen Filmler mevcut ekranları açıyor.
Oyun Geçmişim ve Ayarlar, Yakında etiketiyle devre dışı gösteriliyor.

Yerel 26. migration `20261228000001_add_profile_statistics.sql`, yalnızca
oturum sahibinin kesinleşmiş denemelerini ve izlenmiş filmlerini sayan
`get_my_profile_stats` okuma RPC'sini ekliyor. Başarı oranının paydasına
boş sorular da giriyor. Oyun yoksa oran çizgiyle, tüm cevaplar yanlış
veya boşsa %0 olarak gösteriliyor. Uzak projede bu üç istatistiğin
çalışması için mobil yayından önce yeni migration uygulanmalı.

İzole PostgreSQL 17.7'de 26 migration ve 13 veritabanı testi geçti.
TypeScript, lint, diff kontrolü ve 159 otomatik test başarılı.
İzole iPhone 17 Pro simülatöründe Expo Go ve Maestro ile yerel test
yanıtları kullanıldı. Profil, iki menü rotası, hesap değişimi, gecikmeli
yükleme, ilk oyun öncesi boş durum, bağlantı hatası ve Tekrar Dene
doğrulandı. 260 puanda ilerleme %20, 5000 puanda %100 gösterildi.

### 29 Aralık 2026 · Profil yayını ve canlı puanlama

İstanbul saatine göre 29 Aralık 00.00 için planlanan kesim ve puanlı
başlangıç etkin. Bugünün paketi mevcutken eski `get_today_daily_game`
çağrısı authenticated rolüne NULL döndürdü. Dakikalık süre aşımı görevi
kontrol anından önceki 10 dakikada 10 kez başarıyla çalıştı.

PR #6, `3005a8d` profil commit'iyle main dalına birleştirildi. Yerel main
`77dc0a1` sürümüne fast-forward ile güncellendi. Dry-run yalnızca
`20261228000001_add_profile_statistics.sql` dosyasını gösterdi. Migration
`hgresgufhvouhckqlkzy` projesine uygulandı ve yerel/uzak 26 sürüm eşleşti.
Yayın öncesi ve sonrası kayıt özetleri aynı kaldı. 514 film, 210 ortak
takvim kaydı, 102 oyun paketi, 60 öneri filmi, 6 hesap ve 6 profil korundu.

Normal Expo Go oturumunda test hesabının ilk puanlı denemesi tamamlandı.
Beş cevapta 2 doğru, 3 yanlış ve 0 boş için tek bir 40 puanlık kayıt oluştu.
Sunucu toplamı 40, seviye Çaylak ve sonraki seviyeye kalan puan 160.
Maestro ile iPhone 17 Pro'da Oyun ve Profil ekranlarında aynı toplam
doğrulandı. Profilde %20 seviye ilerlemesi, 1 oyun, %40 başarı, 2 günlük
seri ve 2 izlenen film görüldü. Uygulama yeniden açılınca sonuç korundu.
Son sorguda tek deneme, beş cevap ve tek puan kaydı vardı.

### 29 Aralık 2026 · Oyun Geçmişim

Profildeki Oyun Geçmişim menüsü, sunucuda kesinleşen denemeleri en yeni
puan kaydından başlayarak 20'şer kartla gösteriyor. İstanbul oyun günü
`playDay` alanından geliyor. Gece yarısını aşan oyun başlangıç gününde
kalıyor. Sayfalama, `awardedAt` dizesini tam hassasiyetle ve `attemptId`
ile birlikte taşıyor. Başarısız bir sayfa yeniden istenirken önceki
kartlar korunuyor. Hesap değişikliğinde liste ve detay yeniden kuruluyor.

Yerel 27. migration `20261229000001_add_game_history.sql` iki salt okunur
RPC ekliyor. `get_my_game_history` yalnızca kullanıcının kesinleşmiş
denemelerini, film adını, oyun türünü, puanını ve cevap sayılarını getiriyor.
`get_my_game_result` seçilen Günün Oyunu denemesi için ayrıntılı inceleme
döndürüyor. Aktif, bilinmeyen ve başka hesaba ait denemeler için aynı
`not_found` yanıtı veriliyor. Detay mevcut sonuç bileşenini kullanıyor.
Geçmiş ekranı oyun başlatma, cevap gönderme veya puan yazma çağrısı yapmıyor.
Eski cihaz kayıtları geçmişe dahil edilmiyor.

Yeni oyunlar için liste `gameKey` alanını kullanıyor. Her yeni oyun türü
için kendi sonuç sunumu ve sunucuda ilgili inceleme desteği eklenmeli.
Mobil yayın öncesinde 27. migration uzak projeye uygulanmalı.

İzole PostgreSQL 17.7'de 27 migration ve 14 test geçti. TypeScript, lint,
diff kontrolü ve 164 otomatik test başarılı.
İzole iPhone 17 Pro simülatöründe Maestro ve yerel test yanıtlarıyla
profil geçişi, 20 + 1 kayıtlık sayfalama, liste ve detayda bağlantı
hatası sonrası tekrar deneme, beş cevap açıklaması, listeye dönüş,
bulunamayan sonuç ve hesap değişiminde boş geçmiş doğrulandı.
