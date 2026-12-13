# Çalışma ekranları

[Çalışma alanı](reports/tasarim/ui-desktop.png) · [Koyu tema](reports/tasarim/ui-dark.png) · [Dizüstü](reports/tasarim/ui-laptop.png) · [Tablet](reports/tasarim/ui-tablet.png) · [Telefon](reports/tasarim/ui-phone.png)

## Kaynağı açma

Bir sonuçtaki **Sayfada göster** düğmesi PDF’yi vurgulu satırla birlikte açar. Okuyucu açıkken konumu kaybetmeden başka bir çalışma aracına geçebilir, geri döndüğünde aynı sayfadan devam edebilirsin. Tema değiştiğinde belge kendi renklerini korur.

![Kaynak metni ve özgün PDF yan yana](reports/tasarim/ui-reader.png)

## Telefonda çalışma

Dar ekranlarda kütüphane sol üstten açılır. Okuyucu alttan gelir. Alt menüden soru, kütüphane, tekrar ve sınıf ekranlarına geçebilirsin.

| Arama | Kaynak kesiti | Okuyucu |
| --- | --- | --- |
| ![Mobil arama](reports/tasarim/ui-phone.png) | ![Kaynak kesiti](reports/tasarim/ui-resultPhone.png) | ![PDF sayfası](reports/tasarim/ui-readerPhone.png) |

[Kütüphane](reports/tasarim/ui-lib.png) · [Şık Otopsisi](reports/tasarim/ui-question.png) · [Tekrar](reports/tasarim/ui-review.png) · [Koyu temada dar ekran](reports/tasarim/ui-branddark.png)

## Klavye

| Tuş | İşlem |
| --- | --- |
| Ctrl + K veya ⌘ + K | Arama alanına dön |
| Enter | Ara |
| Shift + Enter | Yeni satır aç |
| Esc | Açık menüyü veya okuyucuyu kapat |

## Simgeler

![MedFöy amblemi](reports/tasarim/ust-cubuk.png)

Menü ve tarayıcı sekmesi [aynı SVG’yi](app/icon.svg) kullanır. Çizim değiştiğinde `npm run icons` ile ICO, Apple ve PWA boyutlarını yeniden üret. Üretim derlemesi bu dosyaları çevrimdışı önbelleğe ekler.

[Çalışma masasındaki kitap çizimi](app/study-desk.webp) ImageGen ile oluşturuldu. Klasör çizimi [Common.tsx](app/Common.tsx) içinde, yazı tipi ve simgeler DM Sans ve Lucide paketlerinden geliyor.
