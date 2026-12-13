# MedFöy

Bir şıkkı ders notlarında arayıp geçtiği satırı PDF üzerinde görebilirsin. MedFöy, tıp öğrencilerinin ders slaytlarıyla çıkmış sorular arasında gidip gelmesini kolaylaştırır. Metin araması, OCR ve tekrar çalışmaları tarayıcıda çalışır.

![MedFöy çalışma alanı](reports/tasarim/ui-desktop.png)

## Kurulum

Node.js 24 ve npm gerekir. İlk kurulumda paketler internetten indirilir.

```sh
git clone https://github.com/mertey19/medfoy.git
cd medfoy
npm ci --ignore-scripts
npm run build
npm start -- --port 3100
```

[MedFöy’ü aç](http://127.0.0.1:3100). Geliştirme için `npm run dev` kullanabilirsin. Çevrimdışı çalışma üretim sürümünde etkinleşir.

## İlk arama

1. **Örnek kütüphaneyi dene** ile iki örnek PDF’yi aç. Kendi notunla çalışmak istersen bir PDF, PNG veya JPEG ekle.
2. Örnek arşivde **Merkez halka petrol yeşilidir** ifadesini ara. **Sayfada göster** düğmesi seni Atlas belgesinin üçüncü sayfasına götürür.
3. **Yanlışlarıma ekle** ile şıkkı kaydet. **Tekrar** ekranında kaydı açınca, kaynağı görmeden önce kendi yanıtını yazabilirsin.

Metin yerine [soru görselini](public/samples/Soru.png) yapıştırıp **Tüm soruyu oku** seçeneğini de deneyebilirsin. OCR’ın okuduğu kökü ve şıkları kaydetmeden önce kontrol et.

## Soru çözerken

| Amaç | Nereden başlanır? |
| --- | --- |
| Şıkları tek tek notlarla karşılaştırmak | **Soru çöz → Şık Otopsisi** |
| Bir sayfanın hangi sınavlarda sorulduğunu görmek | **Kütüphane → Sınav haritası** |
| Bir şekli rengi, konumu veya görüntüsüyle bulmak | **Soru çöz → Görsel hafıza** |
| Görseldeki etiketleri kapatıp kendini sınamak | **Tekrar → Pratik sınav** |
| Hangi kavramları karıştırdığını incelemek | **Tekrar → Karıştırma haritası** |
| Kalan zamanı derslere ayırmak | **Tekrar → Final planı** |
| Slaytlarla ses kaydını birlikte çalışmak | **Kütüphane → Ders kaydı** |
| Bir slaydın iki sürümünü karşılaştırmak | **Kütüphane → Sürüm farkı** |
| Bir sayfadaki konumu sınıfla paylaşmak | **Okuyucu → Sınıf** |

[Okuyucu ve mobil ekranlar](TASARIM.md) · [Ayarlar, veri saklama ve paylaşım](docs/kullanim.md) · [Testler ve ölçümler](TESTLER.md)

## Notlar nerede saklanıyor?

Belgeler ve arama geçmişi, kullandığın tarayıcı profiline ve site adresine bağlıdır. Port değiştirirsen farklı bir kütüphane açılır. Site verilerini temizlemeden önce **Ayarlar ve yedekleme → Tam yedek** ile dosyalarını dışarı aktar.

Yerel arama için hesap veya API anahtarı gerekmez. Sınıf paylaşımı ve Claude açıklamaları isteğe bağlıdır. Gönderilecek içeriği onaylamadan önce inceleyebilirsin. Gerçek hasta verisi ya da kimlik bilgisi ekleme.

MedFöy bir ders çalışma aracıdır. Bir şıkkın notlarda geçmesi doğru olduğunu göstermez. Klinik kararlarda kullanma.
