"""All illustrations and names are fictional study material. No medical facts."""

from pathlib import Path

from PIL import Image, ImageDraw, ImageFont
from reportlab.lib.colors import HexColor
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen.canvas import Canvas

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


if __name__ == "__main__":
    sample()
    question()
