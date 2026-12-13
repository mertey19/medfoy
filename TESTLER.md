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

## Kaynak doğruluğu

[40 sorguluk test kümesinde](tests/gold.ts) beklenen sayfa ve bölge önceden tanımlanır. 13 Aralık 2026 tarihli [ölçümde](reports/tasarim/simgeler.json) kaynak bulunan 34 sorgunun tamamında doğru sayfa ve doğru bölge ilk üç sonuçtaydı. Kaynağı olmayan altı sorguda uygulama yanlış kaynak göstermedi.

[Geometri testi](tests/geometry.spec.ts) dört köşe ile ortadaki seçimi özgün sayfa, döndürülmüş sayfa ve CropBox üzerinde üç görünümde sınar. Toplam 45 karşılaştırmada ortalama kesişim/birleşim oranı 0,898 oldu.

Bu sonuçlar sentetik belgelerle ölçüldü. Gerçek sınav başarısını veya klinik doğruluğu ölçmez.

## Büyük PDF ölçümleri

Windows, Ryzen 7 7435HS, 15,8 GiB RAM ve Chrome 158.0.8127.108 ile tek çalıştırmada alınan değerler aşağıdadır.

| Belge | İlk aranabilir sayfa | Tüm sayfalar | Chrome başlangıç → tepe |
| --- | ---: | ---: | ---: |
| 168 MB, 10 görsel sayfa | 3,929 sn | 9,818 sn | 543 → 1.607 MiB |
| 4.500 × 4.500 sıkıştırılmış görsel | 1,375 sn | 1,378 sn | 658 → 1.091 MiB |
| 500 metin sayfası | 0,232 sn | 3,621 sn | 707 → 977 MiB |

İlk dosyanın seçiminden kaynak kesitinin ekrana gelmesine kadar 4,304 saniye geçti. Hazır 500 sayfalık dizinde ilk arama 331 ms, sonraki 30 farklı aramanın p95 süresi 186 ms sürdü.

[Bellek ölçümü](scripts/memory.py) Chrome ve alt süreçlerinin çalışma kümelerini toplar. Paylaşılan bellek birden fazla kez sayılabilir. [Arama ölçümü](tests/bench.spec.ts) kesit çizilene kadar geçen süreyi içerir.

## Kapsam

[Ölçüm kaydında](reports/tasarim/simgeler.json) Chrome için 49, Edge için 16 başarılı senaryo bulunur. Chrome koşusunda V1 profilini yeniden üretme ve iki model indirme testi atlandı. Mobil ve tablet boyutları masaüstü tarayıcılarında sınandı. Canlı Claude çağrısı, fiziksel mobil cihazlar ve çok kullanıcılı yük testi bu ölçüme dahil değildir.

[Uçtan uca demo](tests/demo.spec.ts) bir sınav sorusunu kaynakla ilişkilendirir, tam yedeği boş bir profilde açar ve aynı soruya sınav haritasından geri döner. [Gizlilik testi](tests/privacy.spec.ts) dosya ekleme, yerel arama, açıklama önizlemesi ve iptal sırasında hangi isteklerin çıktığını denetler.
