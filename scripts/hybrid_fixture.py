"""Create a large, reproducible PDF for the opt-in end-to-end OCR test."""

import random

import reportlab.rl_config
from fixtures import regular, start, tmp, write
from PIL import Image, ImageDraw, ImageFont
from reportlab.lib.utils import ImageReader

reportlab.rl_config.useA85 = 0


def hybrid(pages=10):
    path = tmp / ("hybrid-175.pdf" if pages == 10 else "hybrid-100.pdf")
    width, height = (1000, 732) if pages == 10 else (340, 214)
    canvas = start(path)
    rng = random.Random(8175)
    font = ImageFont.truetype(str(regular), 115)
    for page in range(1, pages + 1):
        # Eight independent high entropy images per page. The code can only
        # be found by reading the ninth image, never via PDF text extraction.
        for j in range(8):
            image = Image.frombytes("RGB", (width, height), rng.randbytes(width * height * 3))
            canvas.drawImage(ImageReader(image), 10 + j % 4 * 196, 8 + j // 4 * 179, 190, 173)
        label = Image.new("RGB", (920, 170), "white")
        ImageDraw.Draw(label).text((30, 14), f"KOBALT {100 + page}", fill="black", font=font)
        canvas.drawImage(ImageReader(label), 20, 406, 310, 57)
        for line in range(6):
            write(canvas, 400, 22 + line * 18, f"Sentetik sayfa {page} / Alan {line + 1}", 14)
        canvas.showPage()
    canvas.save()
    print(path, path.stat().st_size)


def hundred():
    """100 scanned pages. No text layer, including the unique page marker."""
    path = tmp / "scan-100.pdf"
    canvas = start(path)
    title = ImageFont.truetype(str(regular), 73)
    body = ImageFont.truetype(str(regular), 40)
    for page in range(1, 101):
        image = Image.new("RGB", (1200, 750), "white")
        draw = ImageDraw.Draw(image)
        draw.text((82, 72), f"KOBALT {page + 300}", font=title, fill="black")
        draw.text((82, 229), "Görsel okuma testi", font=body, fill="black")
        draw.text((82, 320), "Kuzey alanı ve renkli örnekler", font=body, fill="black")
        draw.text((82, 410), f"Numune grubu {1000 + page}", font=body, fill="black")
        draw.rectangle((82, 540, 1100, 624), fill="#d5efe8")
        canvas.drawImage(ImageReader(image), 0, 0, 800, 500)
        canvas.showPage()
    canvas.save()
    print(path, path.stat().st_size)


if __name__ == "__main__":
    hybrid()
    hundred()
    hybrid(100)
