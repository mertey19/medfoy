"""Non-medical, deterministic materials. Ground truth is set before indexing."""

from fixtures import page, regular, start, tmp, write
from PIL import Image, ImageDraw, ImageFont
from reportlab.lib.utils import ImageReader

lines = [
    "Bahçede üç mor halka vardır.",
    "Göl kıyısında turuncu kare bulunur.",
    "Koruda beş mor yıldız görülür.",
]
question = [
    "Hangisi yanlıştır?",
    "A) " + lines[0],
    "B) " + lines[1],
    "C) Koruda beş mor yıldız görülmez.",
]
im = Image.new("RGB", (1740, 420), "white")
d = ImageDraw.Draw(im)
for (x, y), s in zip([(48, 28), (48, 148), (48, 258), (930, 148)], question):
    d.text((x, y), s, font=ImageFont.truetype(str(regular), 38), fill="#172c25")
im.save(tmp / "exam.png")
c = start(tmp / "exam.pdf")
for i, v in enumerate(question):
    write(c, 45, 100 + 70 * i, v, 22)
c.showPage()
c.save()


def shape(kind):
    im = Image.new("RGB", (380, 250), "white")
    d = ImageDraw.Draw(im)
    if kind == 1:
        d.ellipse((55, 26, 325, 224), fill="#8244b0")
    else:
        d.polygon([(190, 26), (325, 224), (55, 224)], fill="#8244b0")
    return im


shape(2).crop((49, 20, 333, 228)).resize((204, 140)).save(tmp / "shape.png")
c = start(tmp / "garden.pdf")
page(c, "Bahçede renkler")
for i, s in enumerate(lines):
    write(c, 52, 180 + i * 75, s, 23)
c.showPage()
for k in [1, 2]:
    page(c, "Geometri")
    c.drawImage(ImageReader(shape(k)), 210, 60, 380, 250)
    c.showPage()
page(c, "İşaretler")
for i, s in enumerate(["Mor halka", "Turuncu kare", "Beyaz yıldız"]):
    write(c, 70, 205 + i * 97, chr(65 + i), 19)
    write(c, 129, 205 + i * 97, s, 23)
c.showPage()
c.save()
c = start(tmp / "voice.pdf")
for h, t in [
    ("Blue mountain", "The blue mountain is covered with snow."),
    ("Summer garden", "The summer garden is full of flowers."),
]:
    page(c, h)
    write(c, 45, 220, t, 24)
    c.showPage()
c.save()
c = start(tmp / "revision.pdf")
for h, t in [
    ("Preface", "First lesson"),
    ("Blue mountain", "The blue mountain is covered with snow."),
    ("Summer garden", "The summer garden is full of flowers."),
]:
    page(c, h)
    write(c, 45, 220, t, 24)
    c.showPage()
c.save()
for v in (0, 1):
    c = start(tmp / f"edition{v}.pdf")
    order = list(range(1, 401))
    if v:
        order.remove(36)
        order.remove(346)
        order = [0] + order[:7] + [346] + order[7:300] + [36] + order[300:]
    for i in order:
        page(c, "Alan dizini " + str(i))
        write(c, 56, 170, "Saha kaydı " + str(i) + " · Bölüm " + str(i * 27), 20)
        if i == 74:
            write(c, 55, 256, "Toplam ölçü " + str(60 + v * 3) + " mm", 20)
        if i == 159:
            for j, (a, b) in enumerate(
                [("Grup", "Renk"), ("A", "Mavi" if v else "Sarı"), ("B", "Yeşil")]
            ):
                write(c, 76, 259 + j * 55, a)
                write(c, 372, 259 + j * 55, b)
        if i == 346:
            c.drawImage(ImageReader(shape(1 + v)), 197, 24, 380, 250)
        c.showPage()
    c.save()
