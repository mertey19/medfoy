# MedFöy

*“Bu şıkkı bir yerde okumuştum. Hangi slayttaydı?”*

MedFöy, tıp öğrencilerinin çıkmış soruları kendi ders notlarıyla karşılaştırması için geliştirdiğim bir web uygulaması. Şıkkı yazdığında ilgili satırı PDF üzerinde işaretliyor. Aklında sadece sayfanın düzeni kaldıysa “sağ üstteki iki görsel” diye de arayabilirsin.

[MedFöy’ü canlı dene](https://www.xn--medfy-mua.com.tr/) · [Paylaşım kapağını indir](public/medfoy-linkedin.png)

**Eski kütüphaneni taşıma**

Notlar tarayıcıda site adresine göre saklanır. [Eski adreste](https://medfoy.vercel.app/) **Ayarlar ve yedekleme** bölümünden **Tam yedek** al. [www.medföy.com.tr](https://www.xn--medfy-mua.com.tr/) adresinde aynı bölümden **Geri yükle** seçeneğini kullan. Yedek dosyası orijinal belgelerini de içerir.

![“Sağ üstteki iki görsel” araması ve PDF üzerinde işaretlenen iki şekil](reports/tasarim/ui-konum.png)

Bu örnekte [test için hazırlanan PDF’nin](scripts/corpus.py) 8. sayfasındaki iki şekil yan yana işaretleniyor.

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

## Kendi notlarını eklemeden dene

1. **Örnek kütüphaneyi dene** düğmesine bas. İki PDF açılır ve arama kutusuna “Merkez halka petrol yeşilidir” yazılır.
2. **Kaynağı bul** ve ardından **Sayfada göster** düğmesine bas. Atlas belgesinin üçüncü sayfasında cümlenin geçtiği satırı göreceksin.
3. Okuyucuyu kapatıp **Yanlışlarıma ekle** ile şıkkı kaydet. **Tekrar** ekranında bu kaydı açtığında, kaynağı görmeden önce kendi yanıtını yazabilirsin.

Bir de [örnek soruyu](public/samples/Soru.png) yapıştırıp **Tüm soruyu oku** seçeneğini dene. Kaydetmeden önce uygulamanın okuduğu soru kökünü ve şıkları görselle karşılaştır.

## Slayttan sınav hazırla

**Sınav oluştur** düğmesine basıp 1–50 arasında bir soru sayısı seç. **Yeni slayt yükle ve başlat** ile PDF seçtiğinde tarama biter bitmez sınav hazırlanır. Daha önce yüklediğin bir not için kütüphaneden belgeyi seçip **Sınavı hazırla** düğmesine basabilirsin.

İlk kullanımda çok dilli MiniLM modeli Hugging Face üzerinden indirilir (yaklaşık 137 MB). Model cihazında çalışır. Sınav için ücretli API gerekmez ve PDF içeriği model sağlayıcısına gönderilmez. Model, nottaki cümlelerle kavramları karşılaştırır ve aynı nottan dört seçenek bulur. Yeterli okunaklı kaynak yoksa soru sayısı azalabilir.

Yeni sınavlarda **Hemen göster** seçilidir. Bir şıkkı işaretlediğinde ilk yanıtın kilitlenir, doğru şık ve kaynak cümle görünür. **Kaynağı aç** ile slayttaki ilgili sayfaya gidebilirsin. Yanıtlarını değiştirebilmek ve cevapları topluca görmek için başlamadan önce **Sınav sonunda** seçeneğini seç.

Bu tarayıcıda her notun son sınavı saklanır. Kaldığın yerden devam edebilir ve yanlış veya boş bıraktığın soruları aynı ayarla tekrar çözebilirsin. Çevrimdışı çalışmak için ilk sınavı hazırladıktan sonra **Sınavlarım** bölümünde “Çevrimdışı bileşenler hazır” yazısını bekle.

Cevap anahtarı taranan metne dayanır. Özellikle görsel sayfalarda OCR hatası olabileceği için özgün sayfayı kontrol et.

## Konuyu kendi kelimelerinle ara

**Notlarımda bul** sekmesine kısa bir konu yaz. **Tüm kütüphane** seçiliyken **Konu aralıkları** her hazır ders notunda konunun işlendiği sayfaları gruplar. Aralığa dokununca ilk sayfa açılır. **Sayfalar** ile doğrudan istediğin sayfaya gidebilirsin. Kapsamı bir dersle veya belge grubuyla da sınırlayabilirsin.

Konu adı tekrar edilmediğinde MedFöy başlıkları, birbirini izleyen sayfalardaki anlatımı ve belgelerin paylaştığı ayırt edici terimleri değerlendirir. **Olası devam** ve **Benzer bağlam** birer tahmindir. Kesik çizgili sonuçları asıl sayfadan kontrol et. Kısa değinmeler ayrı listelenir. Metni okunamayan sayfalar ve sınavlar aralıklara eklenmez. Bu işlem cihazda çalışır ve ek indirme gerektirmez.

Anlam aramasını da kullanmak istersen arama kutusunun altındaki **Anlam araması** düğmesini aç. **İndir ve etkinleştir** ile çok dilli MiniLM modeli bir kez indirilir (yaklaşık 137 MB). İndirme isteğe bağlıdır. Metin araması kurulum sırasında da çalışır.

Arama hem ifadeyi hem de benzer anlam taşıyan bölümleri değerlendirir. **Anlamca benzer** etiketli sonuç bir adaydır. Kaynağı açıp bağlamı kontrol et. Notun içinde çıkmış sorular da varsa **Soru sayfası** ve **Konu anlatımı** arasında geçiş yapabilirsin.

## Bir kelime değişince

Ders notunda “görülür”, şıkta “görülmez” yazıyorsa **Şık Otopsisi** iki cümle arasındaki farkı işaretler. Soru “Hangisi yanlıştır?” diye soruyorsa bu fark özellikle önemli. Şıkkın altındaki kaynağa tıklayıp cümleyi sayfanın tamamıyla birlikte okuyabilirsin.

Çıkmış sınavları **Çıkmış sorular** bölümüne ekle. MedFöy bu dosyaları aramanın dışında tutar. Böylece bir şık kendi soru kâğıdını kaynak gösteremez. Bir şıkkı notlarında bulman da tek başına doğru olduğunu kanıtlamaz.

## Dosyalarım nerede?

PDF, PNG ve JPEG dosyalarını tarayıcına eklersin. Metin arama ve görsellerden yazı okuma (OCR) cihazında çalışır. Bunlar için hesap veya API anahtarı gerekmez.

Birden fazla dosya seçtiğinde kayıt bitene kadar sekmeyi açık tut. Tarama sırasında başka sekmeye geçebilir, hazır sayfalarda arama yapabilir veya tek bir belgeyi duraklatabilirsin. İlerlemeyi **Kütüphane** bölümünde her belge için ayrı ayrı görebilirsin.

Cihazda tarama sırasında tarayıcı kapanırsa ya da cihaz uykuya geçerse işlem kesilebilir. MedFöy’ü aynı tarayıcı profilinde yeniden açtığında kaydedilmiş belgelerin eksik sayfaları otomatik işlenir. Kendin duraklattığın belgeler için **Devam et** düğmesini kullan.

Canlı sitede **Arka planda PDF tara** ile 200 MB’a kadar PDF seçebilirsin. MedFöy, 100 görsel sayfaya kadar yazı tanımayı arka planda sürdürebilir. Aktarımın toplam boyutu en fazla 32 MB’tır. Hazırlık sırasında ekranı açık tut. **Arka planda yükleniyor** yazınca ekranı kilitleyebilirsin. Bu mesaj çıkmazsa **Aktarım tamamlandı** yazısını bekle. Tarayıcı yüklemeyi keserse geri döndüğünde tarama cihazında tamamlanır. Sonucu almak için 6 saat içinde aynı tarayıcıya dön. [Kota ve gizlilik ayrıntılarını oku](docs/kullanim.md#arka-planda-pdf-tarama).

Varsayılan arayüzde [sınıf paylaşımı](docs/kullanim.md#sınıf-paylaşımı) ve [Claude açıklamaları](docs/kullanim.md#claude-ile-açıklama) kapalıdır. Kendi sunucunda her birini ayrı ayrı açabilirsin.

Kütüphane tarayıcı profiline ve site adresine bağlıdır. Port değiştirirsen farklı bir kütüphane açılır. Site verilerini temizlemeden önce **Ayarlar ve yedekleme → Tam yedek** ile dosyalarını dışarı aktar.

MedFöy ders çalışmak içindir. Gerçek hasta verisi ya da kimlik bilgisi ekleme. Klinik kararlarda kullanma.

[Çalışma araçları ve ayarlar](docs/kullanim.md) · [Telefon ve bilgisayar ekranları](TASARIM.md) · [Arama testleri ve büyük PDF ölçümleri](TESTLER.md)
