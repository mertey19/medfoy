# PDF metin taraması

Bu hizmet MedFöy’ün isteğe bağlı tarama yolu için kullanılır. İstemci dosyayı doğrudan Supabase Edge Function’a gönderir. Vercel üzerinden belge aktarımı yapılmaz. Sınıf paylaşımı, kullanıcı oturumları ve Claude ayrı özelliklerdir.

## Kurulum ve sınırlar

1. Ücretsiz kuruluşu ve boş proje hakkını doğrula. Veritabanı için `migrations` altındaki SQL dosyasını uygula. PostgreSQL içindeki `pg_cron` temizliği beş dakikada bir çalıştırır.
2. `functions/scan/index.ts` ve `coordinates.ts` dosyalarını aynı işlevde yayımla. İşlevin servis anahtarı Supabase ortamından gelir. İstemciye ekleme. Sunucu ve istemcide proje adresini ve izinli kökenleri birlikte güncelle. Resmî sürümde yalnızca canlı alan adı ve yerel doğrulama adresi etkin.
3. Ücretsiz planın güncel [kullanım sınırlarını](https://supabase.com/docs/guides/platform/billing-on-supabase) kontrol et. Projeyi ücretli bir kuruluşa taşırsan bu korumalar faturalandırma sınırı olarak kabul edilemez. Başka projeler de aynı kuruluşun ağ ve işlev kotasını tüketebilir. Servisi kapatmak için Supabase’de yalnızca `scan` işlevini devre dışı bırakmak yeterli. Uygulama yerel işleme döner.

| Kaynak | MedFöy sınırı |
| --- | --- |
| PDF boyutu | 32.000.000 bayt |
| Aynı anda aktarım veya tarama | 3 |
| Son 24 saatte ayrılan işler | 20 |
| Son 31 günde ayrılan işler ve toplam girdi | 300 iş, 1.200.000.000 bayt |
| Veritabanı boyutu | 250.000.000 bayttan itibaren yeni iş kabul edilmez |
| UTC gününde sayılan uygulama çağrıları | 1.400 çağrıdan sonra rezervasyon, 2.000 çağrıdan sonra başlatma ve sonuç sorgulama durur |
| Bulut dizini | 2.000 sayfa, 24 MB ham veri ve 1 MB sıkıştırılmış içerik |
| Zaman aşımı | Aktarım rezervasyonu 5 dakika, tarama 140 saniye, sonuç 6 saat |

İş sayısı ve baytlar yüklemeden önce tek PostgreSQL işlemiyle ayrılır. İptal edilen işler de bütçede kalır. Sonuç en fazla iki kez alınır. Bu sayaçlar uygulamaya aittir. Supabase’in kuruluş çapındaki anlık fatura ölçerleriyle birebir aynı değildir. [Ücretsiz planda aşım ücretlendirilmez](https://supabase.com/docs/guides/platform/cost-control). Hizmet kısıtlanırsa cihazda kayıt ve arama kullanılabilir.

## Güvenlik ve doğrulama

Kullanıcı hesabı gerekmez. HTTPS üzerinden iletilen her bilet iki bağımsız UUID içerir. Veritabanında yalnızca SHA-256 özeti saklanır. İstemci bileti IndexedDB iş tablosundadır, yedeğe girmez. Gönderilen PDF işlevin belleğinde açılır. Metin ve koordinatlar sıkıştırılıp biletle türetilen anahtarla AES-GCM kullanılarak şifrelenir. İşlev PDF’yi okuduğu için bu uçtan uca şifreli bir belge hizmeti değildir.

Dizin cihaza kaydedildiğinde temizleme isteği gönderilir. Erişim süre dolduğu anda kesilir. Bağlantı kesilmişse şifreli sonuç ilk periyodik temizlikte kaldırılır. Bütçe için süre, boyut, iş durumu ve bilet özeti 32 gün tutulur. RLS açık, tarayıcı rollerinin tablo veya RPC erişimi yoktur. İşlev içindeki yetkilendirme işi başlatan bilete bağlıdır. İzinli köken kontrolü ek bir önlemdir.

`npm run fixtures` ile sentetik dosyaları hazırladıktan sonra üretim derlemesini 3110 portunda aç. `MEDFOY_URL=http://127.0.0.1:3110` ve `PROD=1` ile `npm run test:e2e -- hybrid.spec.ts` yerel akışı sınar. `MEDFOY_REAL_SCAN=1` eklenirse üç ek test gerçek proje bütçesini kullanır. Bunları tek işçiyle ve başka kullanıcıların işlerini etkilemeyecek bir zamanda çalıştır. Gerçek belgeleri testlere ekleme.
