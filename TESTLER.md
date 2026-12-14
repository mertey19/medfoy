# Testler ve performans

## Test ortamı

Node.js 24, Chrome ve Python 3.10 veya üzeri gerekir. Örnek dosyalar Arial veya DejaVu Sans ile üretilir. Bellek ölçümü ve deneme sesinin üretilmesi Windows kullanır.

[Kurulumu](README.md#kurulum) tamamladıktan sonra proje dizininde aşağıdaki komutları çalıştır.

```powershell
python -m pip install -r requirements-dev.txt
npm.cmd run fixtures
python scripts/large.py
powershell.exe -NoProfile -File scripts/speech.ps1
npm.cmd run typecheck
npm.cmd run lint
npm.cmd test
```

Varsayılan derlemede sınıf ve Claude arayüzleri kapalıdır. İki özelliği de sınamak için hem derleme hem test terminalinde aşağıdaki değişkenleri ayarla. Varsayılan sürüme dönerken iki değeri de `false` yapıp yeniden derle.

```powershell
$env:NEXT_PUBLIC_ENABLE_CLASSROOM="true"
$env:NEXT_PUBLIC_ENABLE_CLAUDE="true"
```

Sınıf testlerini ayrı bir SQLite dosyasında çalıştır. Gerçek erişim kodu veya sağlayıcı anahtarı tanımlama. Gizlilik testi, anahtar olmadığında sunucunun isteği reddettiğini kontrol eder.

```powershell
$env:MEDFOY_CLASS_DB="tmp/class-integration.sqlite"
$env:MEDFOY_ORIGIN="http://127.0.0.1:3102"
npm.cmd run build
npm.cmd start -- --port 3102
```

İkinci terminalde aynı proje dizininden çalıştır.

```powershell
$env:MEDFOY_URL="http://127.0.0.1:3102"
$env:PROD="1"
npm.cmd run test:e2e
npm.cmd run bench
```

- `npm run bench` büyük PDF testlerini ayrı çalıştırır. Sonuçlar `tmp/metrics` dizinine yazılır.
- Model testlerini açmak için `$env:MODELS="1"` tanımla. MiniLM, CLIP ve Whisper’ın ilk indirmesi yaklaşık 350 MB tutar.
- Edge ile çalıştırmak için `$env:BROWSER_CHANNEL="msedge"` kullan.
- Eski profili okuma testleri [V1 örnek profili](tests/v1-profile.json) ve [V1 yedeği](tests/v1.mfy) ile çalışır. Bu dosyalar yalnızca örnek Atlas belgesini içerir. V1 profilini yeniden üreten test eski sunucuyu gerektirir.

## Ekran kilitlendiğinde aktarım

Üretim derlemesini `npm.cmd start -- --port 3110` ile aç. İkinci terminalde aşağıdaki komutları çalıştır.

```powershell
python scripts/hybrid_fixture.py
$env:MEDFOY_URL="http://127.0.0.1:3110"
$env:PROD="1"
$env:MEDFOY_100_LARGE="1"
npm.cmd run test:e2e -- upload.spec.ts
```

[Aktarım testleri](tests/upload.spec.ts) istekleri Playwright içinde tutar. Bulut kotası kullanmadan sekme kapanınca gönderilen PDF’yi özgün dosyayla bayt bayt karşılaştırır. Çok parçalı aktarımda ilk paketin yanıtı beklerken sekmedeki JavaScript durdurulur. Test, sekme yeniden çalışmadan diğer dört paketin gönderildiğini ve her pakette 20 görsel sayfa bulunduğunu doğrular. Duraklatma, kota reddi ve arka plan desteği olmayan tarayıcı da ayrı ayrı sınanır.

Bu testler fiziksel bir telefondaki güç yönetimini veya sunucunun OCR sonucunu ölçmez. Gerçek cihazda **Arka planda yükleniyor** yazısını gördüğünde ekranı kilitle. Açtıktan sonra aynı tarayıcıda son sayfayı ara ve dosya durumundan işlemin bulutta mı cihazda mı tamamlandığını kontrol et.

## Kaynak doğruluğu

[40 sorguluk test kümesinde](tests/gold.ts) beklenen sayfa ve bölge önceden tanımlanır. 13 Aralık 2026 tarihli [ölçümde](reports/tasarim/simgeler.json) kaynak bulunan 34 sorgunun tamamında doğru sayfa ve doğru bölge ilk üç sonuçtaydı. Kaynağı olmayan altı sorguda uygulama yanlış kaynak göstermedi.

[Geometri testi](tests/geometry.spec.ts) dört köşe ile ortadaki seçimi özgün sayfa, döndürülmüş sayfa ve CropBox üzerinde üç görünümde sınar. Toplam 45 karşılaştırmada ortalama kesişim/birleşim oranı 0,898 oldu.

Bu sonuçlar sentetik belgelerle ölçüldü. Gerçek sınav başarısını veya klinik doğruluğu ölçmez.

## Aynı anda üç PDF

14 Aralık 2026'da Windows üzerinde Chrome 158.0.8127.108, Ryzen 7 7435HS ve 15,8 GiB RAM ile [önceki sürümü](https://github.com/mertey19/medfoy/commit/c638c56097a9e5a9110975cb7b81ba953a38739e) ve yeni sürümü karşılaştırdım. Her ölçümde boş bir profilde üç PDF tek seferde seçildi. Tabloda üç koşunun ortanca değerleri var. Sayfa sayıları IndexedDB üzerinden yaklaşık 40 ms aralıklarla, Chrome süreçlerinin toplam çalışma kümesi yaklaşık 220 ms aralıklarla okundu.

| Dosyalar | Sürüm | Üçüncü dosyanın ilk aranabilir sayfası | Tüm sayfalar | Chrome tepe belleği |
| --- | --- | ---: | ---: | ---: |
| 500 + 400 + 401 sayfa | Önceki | 7,94 sn | 11,20 sn | 998 MiB |
| 500 + 400 + 401 sayfa | Yeni | 0,57 sn | 3,60 sn | 994 MiB |
| 168 MB görsel PDF + 500 + 12 sayfa | Önceki | 18,79 sn | 19,57 sn | 1.522 MiB |
| 168 MB görsel PDF + 500 + 12 sayfa | Yeni | 0,49 sn | 19,23 sn | 1.529 MiB |

Görsel ağırlıklı grupta toplam süre önceki sürümde 19,56–39,91 sn, yeni sürümde 13,31–27,98 sn arasında değişti. Bu grupta en belirgin fark küçük dosyalara erken erişim oldu. Tablodaki bellek değerleri tarayıcının diğer süreçlerini de içeriyor.

[Gizli sekme testi](tests/background.spec.ts) Chrome'un otomatik odak ayarını kullanmadan 12, 500 ve 4 sayfalık PDF'leri seçer ve başka bir sekmeyi öne getirir. Önceki sürüm 23 saniyelik gözlem boyunca ilk belgenin yedinci sayfasında kaldı. Yeni sürümde 516 sayfa da sekme gizliyken 2,94 saniyede kaydedildi. Bu ayrı ölçümde kayıtlar yaklaşık 250 ms aralıklarla kontrol edildi. Cihaz uykudayken çalışma bu deneye dahil değildir.

Aynı dosyalarla karşılaştırmayı tekrarlamak için üretim sunucusu açıkken ve yukarıdaki test değişkenleri ayarlıyken çalıştır.

```powershell
npm.cmd run test:e2e -- tests/background.spec.ts
$env:BENCH="1"
npm.cmd run test:e2e -- tests/bench.spec.ts --grep "Üç PDF" --repeat-each=3 --workers=1
Remove-Item Env:BENCH
```

## Büyük PDF ölçümleri

14 Aralık 2026'da aynı bilgisayarda her dosyayı tek başına seçerek aşağıdaki süreleri ölçtüm. Her satır bir çalıştırmayı gösteriyor.

| Belge | İlk aranabilir sayfa | Tüm sayfalar | Chrome başlangıç → tepe |
| --- | ---: | ---: | ---: |
| 168 MB, 10 görsel sayfa | 3,038 sn | 9,488 sn | 624 → 1.550 MiB |
| 4.500 × 4.500 sıkıştırılmış görsel | 1,926 sn | 1,929 sn | 616 → 1.075 MiB |
| 500 metin sayfası | 0,395 sn | 1,739 sn | 650 → 890 MiB |

İlk dosyanın seçiminden kaynak kesitinin ekrana gelmesine kadar 3,455 saniye geçti. Hazır 500 sayfalık dizinde ilk arama 348 ms, sonraki 30 farklı aramanın p95 süresi 208 ms sürdü.

[Bellek ölçümü](scripts/memory.py) Chrome ve alt süreçlerinin çalışma kümelerini toplar. Paylaşılan bellek birden fazla kez sayılabilir. [Arama ölçümü](tests/bench.spec.ts) kesit çizilene kadar geçen süreyi içerir.

## Kapsam

[Ölçüm kaydında](reports/tasarim/simgeler.json) Chrome için 49, Edge için 16 başarılı senaryo bulunur. Chrome koşusunda V1 profilini yeniden üretme ve iki model indirme testi atlandı. Mobil ve tablet boyutları masaüstü tarayıcılarında sınandı. Canlı Claude çağrısı, fiziksel mobil cihazlar ve çok kullanıcılı yük testi bu ölçüme dahil değildir.

[Uçtan uca demo](tests/demo.spec.ts) bir sınav sorusunu kaynakla ilişkilendirir, tam yedeği boş bir profilde açar ve aynı soruya sınav haritasından geri döner. [Gizlilik testi](tests/privacy.spec.ts) dosya ekleme, yerel arama, açıklama önizlemesi ve iptal sırasında hangi isteklerin çıktığını denetler.
