"""All illustrations and names are fictional study material. No medical facts."""

from pathlib import Path

from PIL import Image, ImageDraw, ImageFont
from reportlab.lib.colors import HexColor
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen.canvas import Canvas
from reportlab.lib.utils import ImageReader

tmp = Path("tmp/pdfs")
tmp.mkdir(parents=True, exist_ok=True)
out = Path("public/samples")
out.mkdir(parents=True, exist_ok=True)
fonts = [
    (Path("C:/Windows/Fonts/arial.ttf"), Path("C:/Windows/Fonts/arialbd.ttf")),
    (
        Path("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"),
        Path("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"),
    ),
]
regular, bold = next(f for f in fonts if f[0].exists())
for name, path in [("Regular", regular), ("Bold", bold)]:
    pdfmetrics.registerFont(TTFont(name, str(path)))


def start(path):
    c = Canvas(str(path), pagesize=(800, 500), invariant=True, pageCompression=1)
    c.setTitle("MedFöy • Sentetik çalışma materyali")
    return c


def write(c, x, y, text, sz=18, weight="Regular", color="#223636"):
    c.setFillColor(HexColor(color))
    c.setFont(weight, sz)
    c.drawString(x, 500 - y, text)


def rect(c, x, y, w, h, color):
    c.setFillColor(HexColor(color))
    c.rect(x, 500 - y - h, w, h, fill=1, stroke=0)


def page(c, title):
    rect(c, 0, 0, 800, 500, "#fffcf6")
    rect(c, 0, 0, 10, 500, "#146b60")
    write(c, 51, 44, "MEDFÖY    /    SENTETİK ÇALIŞMA NOTU", 12, "Bold", "#116c61")
    write(c, 51, 96, title, 30, "Bold")
    rect(c, 51, 117, 698, 1, "#ccd6d0")
    write(c, 51, 473, "Kurgu materyal   •   Tıbbi bilgi içermez", 12, "Regular", "#546763")


def sample():
    c = start(out / "Atlas.pdf")
    page(c, "Renkli kesitler")
    write(c, 52, 180, "Kuzey serisi", 24, "Bold")
    write(c, 52, 224, "Çınar kesitinde dış halka mavi renktedir.")
    write(c, 52, 276, "İç bölgede üç küçük benek bulunur.")
    write(c, 52, 328, "Kenar çizgisi turkuazdır.")
    c.showPage()
    page(c, "Mercan serisi")
    for i, (a, b, d) in enumerate(
        [
            ("Kesit", "Halka rengi", "İşaret"),
            ("Ladin", "Yeşil", "Daire"),
            ("Mercan", "Turuncu", "Üçgen"),
            ("Yosun", "Beyaz", "Kare"),
        ]
    ):
        y = 148 + i * 62
        rect(c, 52, y, 695, 56, ["#166e64", "#eaf3ee", "#f1efe7", "#eaf3ee"][i])
        for x, s in zip([74, 288, 553], [a, b, d]):
            write(
                c,
                x,
                y + 36,
                s,
                20,
                "Bold" if not i else "Regular",
                "#ffffff" if not i else "#1a3633",
            )
    c.showPage()
    page(c, "Atlas kesitinin yapısı")
    write(c, 53, 174, "Atlas kesitinde merkez halka petrol yeşilidir.", 24, "Bold")
    write(c, 53, 218, "Dış çeperde ince, kesintisiz bir çizgi izlenir.", 19)
    for j, x in enumerate([155, 380, 605]):
        for i, col in enumerate(["#b6dad0", "#157667", "#fffcf6"]):
            c.setFillColor(HexColor(col))
            c.circle(x, 163, 76 - i * 22, stroke=0, fill=1)
        write(c, x - 33, 441, "Alan " + str(j + 1), 15, "Bold")
    c.showPage()
    c.save()
    c = start(out / "Atolye.pdf")
    page(c, "Gözlem atölyesi")
    write(c, 55, 180, "Pusula grubu", 23, "Bold")
    write(c, 55, 235, "Mavi halkalar soldaki sütuna kaydedilir.")
    write(c, 55, 286, "Kare çizimler sağdaki sütunda yer alır.")
    c.showPage()
    c.save()


def question():
    im = Image.new("RGB", (1050, 420), "white")
    d = ImageDraw.Draw(im)
    for i, s in enumerate(
        [
            "Atlas kesiti için hangisi doğrudur?",
            "A) Çeper kesiklidir.",
            "B) Yalnızca bir alan vardır.",
            "C) Merkez halka petrol yeşilidir.",
            "D) Dış halka karedir.",
        ]
    ):
        d.text((46, 31 + 74 * i), s, font=ImageFont.truetype(str(regular), 37), fill="#151d20")
    im.save(tmp / "soru.png")
    im.save(out / "Soru.png")


def print_columns():
    c = start(tmp / "columns.pdf")
    write(c, 35, 45, "Sarı halkalı pusula", 22)
    c.showPage()
    font = ImageFont.truetype(str(regular), 29)
    write(c, 35, 44, "Yıllara göre sorular", 18)
    for i, name in enumerate(["Limon", "Akçaağaç", "Çınar", "Karanfil"]):
        write(c, 27 + i * 194, 76, str(2020 + i), 13)
        image = Image.new("RGB", (800, 1230), "white")
        draw = ImageDraw.Draw(image)
        for j in range(24):
            text = f"{j + 1}. {name} bahçesinin krokisini inceleyin."
            if i == 2 and 8 <= j <= 10:
                text = [
                    "Sarı halkalı pusula çevresindeki",
                    "turkuaz noktaların üzerinde",
                    "menekşe desenleri görülür.",
                ][j - 8]
            draw.text((15, 16 + j * 50), text, font=font, fill="black")
        c.drawImage(ImageReader(image), 27 + i * 194, 125, 168, 258)
    write(c, 27, 450, "Yanıt anahtarı", 12)
    c.save()


def semantic_search():
    c = start(tmp / "meaning.pdf")
    write(c, 48, 70, "Ulaşım", 28, "Bold")
    write(c, 48, 152, "Tren istasyonu belediye binasının karşısındadır.")
    write(c, 48, 210, "Geceleri son otobüs saat onda kalkar.")
    c.showPage()
    write(c, 48, 70, "Gökyüzü gözlemi", 28, "Bold")
    write(c, 48, 152, "Yıldız haritasındaki mavi çizgiler takımyıldızları birleştirir.")
    write(c, 48, 210, "Güneş batınca gökyüzünde binlerce yıldız görünür.")
    c.showPage()
    write(c, 48, 70, "3. Aşağıdakilerden hangisi doğrudur?")
    write(c, 48, 142, "A) Gece son otobüs çalışmaz.")
    write(c, 48, 210, "B) Yıldız haritasındaki mavi çizgiler pusulayı gösterir.")
    write(c, 48, 278, "C) Peronlar binaya bitişiktir.")
    c.showPage()
    c.save()


def topic_search():
    c = start(tmp / "takvim.pdf")
    write(c, 48, 68, "Güneş saati", 29, "Bold")
    write(c, 48, 162, "Mermer kadran üzerinde gölge çizgileri bulunur.")
    c.showPage()
    write(c, 48, 160, "Bu mermer kadran üzerine yönler işlenir.")
    c.showPage()
    write(c, 48, 68, "Deniz fenerleri", 29, "Bold")
    write(c, 48, 160, "Bu mermer kadran iskelede sergilenir.")
    c.showPage()
    write(c, 48, 68, "Güneş saati çeşitleri", 29, "Bold")
    write(c, 48, 170, "Sergide yatay ve düşey modeller var.")
    c.showPage()
    c.save()
    c = start(tmp / "bahce.pdf")
    write(c, 48, 150, "Güneş saati botanik bahçesinde yer alır.")
    c.showPage()
    write(c, 48, 68, "1. Hangisi avludadır?")
    write(c, 48, 154, "A) Güneş saati")
    write(c, 48, 218, "B) Korkuluk")
    write(c, 48, 280, "C) Sandalye")
    c.showPage()
    c.save()


def identifier_search():
    c = start(tmp / "kodlar.pdf")
    write(c, 48, 94, "1. Atölye defteri", 24, "Bold")
    write(c, 48, 165, "Çizelge numarası 1")
    c.showPage()
    write(c, 48, 94, "Kart dizini", 24, "Bold")
    write(c, 48, 165, "Mavi kartın kodu HNF1a olarak kaydedildi.")
    c.showPage()
    write(c, 48, 80, "1. Mavi kartın kodu hangisi?")
    write(c, 48, 154, "A) HNF1-a")
    write(c, 48, 218, "B) KLM2")
    write(c, 48, 280, "C) TPR3")
    c.showPage()
    c.save()


def quiz_slides():
    c = start(tmp / "ders-slaytlari.pdf")
    for title, line in [
        ("Denizcilik", "Pusula, denizcilerin yön tayininde kullandığı manyetik araçtır."),
        ("Gözlem", "Teleskop uzak yıldızlardan gelen ışığı bir araya toplar."),
        ("Hava olayları", "Barometre, atmosfer basıncını ölçen bir alettir."),
        ("Çizim", "Pergel kullanarak farklı yarıçaplarda çember çizilebilir."),
        ("Zaman ölçümü", "Kronometre kısa zaman aralıklarının ölçümünde kullanılır."),
        ("Arazi", "Altimetre deniz seviyesine göre yüksekliği gösterir."),
        ("Işık", "Prizma beyaz ışığı farklı renklere ayırabilir."),
        ("Atölye", "Cetvel düz çizgiler çizmek amacıyla kullanılır."),
        ("Laboratuvar", "Mikroskop küçük nesneleri büyüterek incelenmesini sağlar."),
        ("Harita", "Ölçek haritadaki uzunluk ile gerçek uzaklık arasındaki orandır."),
        ("Jeoloji", "Sismograf yer hareketlerini kaydeden bir cihazdır."),
        ("Sıcaklık", "Termometre sıcaklık değişimlerini ölçmek için kullanılır."),
    ]:
        write(c, 48, 65, title, 26, "Bold")
        write(c, 48, 166, line, 17)
        c.showPage()
    write(c, 48, 75, "Çıkmış sorular", 24, "Bold")
    write(c, 48, 164, "A) Sınav kâğıdı ders notu kaynağı olarak değerlendirilmez.")
    write(c, 48, 209, "B) Gözlem")
    write(c, 48, 246, "C) Kuzey")
    c.showPage()
    c.save()


if __name__ == "__main__":
    identifier_search()
    quiz_slides()
    topic_search()
    semantic_search()
    sample()
    question()
    print_columns()
