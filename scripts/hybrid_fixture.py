"""Create a large, reproducible PDF for the opt-in end-to-end OCR test."""

import random

import reportlab.rl_config
from fixtures import regular, start, tmp, write
from PIL import Image, ImageDraw, ImageFont
from reportlab.lib.utils import ImageReader

reportlab.rl_config.useA85 = 0


def hybrid():
    path = tmp / "hybrid-175.pdf"
    canvas = start(path)
    rng = random.Random(8175)
    font = ImageFont.truetype(str(regular), 115)
    for page in range(1, 11):
        # Eight independent high entropy images per page. The code can only
        # be found by reading the ninth image, never via PDF text extraction.
        for j in range(8):
            image = Image.frombytes("RGB", (1000, 732), rng.randbytes(1000 * 732 * 3))
            canvas.drawImage(ImageReader(image), 10 + j % 4 * 196, 8 + j // 4 * 179, 190, 173)
        label = Image.new("RGB", (920, 170), "white")
        ImageDraw.Draw(label).text((30, 14), f"KOBALT {100 + page}", fill="black", font=font)
        canvas.drawImage(ImageReader(label), 20, 406, 310, 57)
        for line in range(6):
            write(canvas, 400, 22 + line * 18, f"Sentetik sayfa {page} / Alan {line + 1}", 14)
        canvas.showPage()
    canvas.save()
    print(path, path.stat().st_size)


if __name__ == "__main__":
    hybrid()
