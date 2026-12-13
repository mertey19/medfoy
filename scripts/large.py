"""Run python scripts/large.py to regenerate stress documents outside Git."""

import random

import reportlab.rl_config
from fixtures import page, rect, start, tmp, write
from PIL import Image, ImageDraw
from reportlab.lib.utils import ImageReader

reportlab.rl_config.useA85 = 0


def stress():
    c = start(tmp / "stress.pdf")
    rng = random.Random(381)
    for i in range(10):
        # Distinct full-colour noise fields, 16.8 million actual sample bytes apiece.
        im = Image.frombytes("RGB", (2800, 2000), rng.randbytes(2800 * 2000 * 3))
        c.drawImage(ImageReader(im), 0, 0, 800, 500, mask=None)
        rect(c, 0, 0, 800, 73, "#fffdf9")
        write(c, 36, 46, f"Sentetik doku alanı • Seri {i + 1:03d}", 23, "Bold")
        c.showPage()
    c.save()
    print((tmp / "stress.pdf").stat().st_size)


def compressed():
    for dim in [4500, 5200]:
        c = start(tmp / f"large-{dim}.pdf")
        im = Image.new("RGB", (dim, dim), "#b6dcd9")
        d = ImageDraw.Draw(im)
        for i in range(100, dim // 2, 120):
            d.ellipse((i, i, dim - i, dim - i), outline="#124943", width=14)
        c.drawImage(ImageReader(im), 130, 5, 410, 410)
        write(c, 35, 56, "Sentetik sıkıştırma deneyi", 24, "Bold")
        c.showPage()
        c.save()


def many():
    c = start(tmp / "many.pdf")
    for i in range(1, 501):
        page(c, "İndeks deneyi")
        write(c, 53, 180, f"Numune seti {i:04d} • Kareli yüzey", 20)
        for j in range(7):
            write(c, 53, 225 + j * 30, f"Tabaka {j} için kurgu gözlem kaydı {i + j}", 16)
        c.showPage()
    c.save()


if __name__ == "__main__":
    many()
    compressed()
    stress()
