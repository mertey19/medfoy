# PDF metin ve görsel taraması

Bu hizmet MedFöy’ün isteğe bağlı tarama yolu için kullanılır. İstemci PDF’yi veya taranacak sayfa görüntülerini doğrudan Supabase Edge Function’a gönderir. Vercel üzerinden belge aktarımı yapılmaz. Sınıf paylaşımı, kullanıcı oturumları ve Claude ayrı özelliklerdir.

## Kurulum ve sınırlar

1. Ücretsiz kuruluşu ve boş proje hakkını doğrula. Veritabanı için `migrations` altındaki SQL dosyasını uygula. PostgreSQL içindeki `pg_cron` temizliği beş dakikada bir çalıştırır.
2. Önce `scan-page`, ardından `scan` işlevini `functions/_shared` bağımlılıklarıyla yayımla. `config.toml` içindeki JWT ayarlarını koru. Her iki işlevde servis anahtarı Supabase ortamından gelir. İstemciye ekleme. Sunucu ve istemcide proje adresini ve izinli kökenleri birlikte güncelle. Resmî sürümde yalnızca canlı alan adı ve yerel doğrulama adresi etkin.
3. Ücretsiz planın güncel [kullanım sınırlarını](https://supabase.com/docs/guides/platform/billing-on-supabase) kontrol et. Projeyi ücretli bir kuruluşa taşırsan bu korumalar faturalandırma sınırı olarak kabul edilemez. Başka projeler de aynı kuruluşun ağ ve işlev kotasını tüketebilir. Servisi kapatmak için Supabase’de yalnızca `scan` işlevini devre dışı bırakmak yeterli. Uygulama yerel işleme döner.

| Kaynak | MedFöy sınırı |
| --- | --- |
| Arka plan taraması için PDF boyutu | En fazla 200.000.000 bayt |
| Aktarım | En fazla 32.000.000 bayt PDF veya aynı sınırda bir görsel paketi |
| Görsel paketi | En fazla 24 görsel sayfa, her biri en fazla 3 MB ve 2,22 megapiksel |
| Aynı anda aktarım veya tarama | 3 |
| Son 24 saatte ayrılan işler | 20 |
| Son 31 günde ayrılan işler ve toplam girdi | 300 iş, 1.200.000.000 bayt |
| Veritabanı boyutu | 250.000.000 bayttan itibaren yeni iş kabul edilmez |
| UTC gününde sayılan uygulama çağrıları | 1.400 çağrıdan sonra rezervasyon, 2.000 çağrıdan sonra başlatma ve sonuç sorgulama durur |
| Bulut dizini | 2.000 sayfa, 24 MB ham veri ve 1 MB sıkıştırılmış içerik |
| Zaman aşımı | Aktarım rezervasyonu 5 dakika, tarama 140 saniye, sonuç 6 saat |

İş sayısı ve baytlar yüklemeden önce tek PostgreSQL işlemiyle ayrılır. İptal edilen işler de bütçede kalır. Sonuç en fazla iki kez alınır. Bu sayaçlar uygulamaya aittir. Supabase’in kuruluş çapındaki anlık fatura ölçerleriyle birebir aynı değildir. [Ücretsiz planda aşım ücretlendirilmez](https://supabase.com/docs/guides/platform/cost-control). Hizmet kısıtlanırsa cihazda kayıt ve arama kullanılabilir.

## Büyük PDF akışı

32 MB üzerindeki PDF’lerde tarayıcı metni ve konumları yerelde saklar. Her sayfayı sırayla açar. Metin katmanındaki karakterleri geçici tarama görüntüsünde kapatır. Fotoğraf ağırlıklı slaytlarda doku gürültüsünü azaltır. Bu işlem orijinal dosyaya veya okuyucudaki görüntüye uygulanmaz. Ön hazırlık bitmeden ekran kilitlenirse tarayıcı durabilir.

`scan/frames` uç noktası sayfa sırasını koruyan tek bir paket alır. Başlıkta MF01, sayfa sayısı ve her sayfanın bayt uzunluğu bulunur. Metin katmanı yeterliyse uzunluk sıfırdır. Hem tarayıcı hem sunucu paket sınırlarını doğrular. İşlem kabul edilince sunucu HTTP 202 döner ve `EdgeRuntime.waitUntil` işi arka planda sürdürür.

`scan` aynı anda en fazla üç sayfayı `scan-page` işlevine yönlendirir. Her görüntü için gövde özetini ve zamanı kapsayan, bir dakika geçerli HMAC imzası gerekir. İşlev Türkçe ve İngilizce Tesseract ile metin ve koordinatları döndürür. Tek bir iş en fazla 24 iç çağrı yapar. Bu çağrılar SQL’deki günlük uygulama sayacına dahil değildir, iş ve sayfa sınırıyla ayda en fazla 7.200 ek çağrı yapılabilir. [Supabase çalışma sınırları](https://supabase.com/docs/guides/functions/limits) aşılırsa eksik sayfalar cihazda taranır.

## Güvenlik ve doğrulama

Kullanıcı hesabı gerekmez. HTTPS üzerinden iletilen her bilet iki bağımsız UUID içerir. Veritabanında yalnızca SHA-256 özeti saklanır. İstemci bileti IndexedDB iş tablosundadır, yedeğe girmez. Gönderilen PDF veya görüntüler işlevin belleğinde işlenir. Büyük PDF’lerde yerelde saklanan metin, paket özeti ve bilet de yedek dışındadır. Metin ve koordinatlar sıkıştırılıp biletle türetilen anahtarla AES-GCM kullanılarak şifrelenir. İşlev gönderilen içeriği okuduğu için bu uçtan uca şifreli bir belge hizmeti değildir.

Dizin cihaza kaydedildiğinde temizleme isteği gönderilir. Erişim süre dolduğu anda kesilir. Bağlantı kesilmişse şifreli sonuç ilk periyodik temizlikte kaldırılır. Bütçe için süre, boyut, iş durumu ve bilet özeti 32 gün tutulur. RLS açık, tarayıcı rollerinin tablo veya RPC erişimi yoktur. İşlev içindeki yetkilendirme işi başlatan bilete bağlıdır. İzinli köken kontrolü ek bir önlemdir.

`npm run fixtures` ile sentetik dosyaları hazırladıktan sonra üretim derlemesini 3110 portunda aç. `MEDFOY_URL=http://127.0.0.1:3110` ve `PROD=1` ile `npm run test:e2e -- hybrid.spec.ts` yerel akışı sınar. `MEDFOY_REAL_SCAN=1` eklenirse üç ek test gerçek proje bütçesini kullanır. Bunları tek işçiyle ve başka kullanıcıların işlerini etkilemeyecek bir zamanda çalıştır. Gerçek belgeleri testlere ekleme.

Büyük dosya testleri için `python scripts/hybrid_fixture.py` ile 10 sayfalık sentetik PDF üret. `MEDFOY_REAL_SCAN=1` ve `MEDFOY_BIG_SCAN=1` açıkken `npm run test:e2e -- hybrid.spec.ts --grep "175 MB|Ekran kilidinde" --workers=1` iki gerçek tarama başlatır. Biri tüm sekmeler kapalıyken şifreli sonucun hazır olmasını ve sayfa içindeki resmin aranmasını doğrular. Diğeri Chrome’u dondurup ağ isteğini keser ve tarayıcı saatini ileri alarak uyku sonrasını sınar.
