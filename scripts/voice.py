import wave
from pathlib import Path

tmp = Path("tmp/pdfs")
labels = [
    "The blue mountain is covered with snow.",
    "The summer garden is full of flowers.",
    "The blue mountain is covered with snow.",
]
with (
    wave.open(str(tmp / "lecture.wav"), "wb") as out,
    (tmp / "lecture.vtt").open("w", encoding="utf8") as f,
):
    f.write("WEBVTT\n\n")
    for i, t in enumerate(labels):
        with wave.open(str(tmp / f"voice-{i}.wav"), "rb") as w:
            if not i:
                out.setparams(w.getparams())
            frames = w.readframes(w.getnframes())
            silence = (
                (5 * w.getframerate() - w.getnframes()) * w.getsampwidth() * w.getnchannels()
            )
            assert silence > 0
            out.writeframes(frames + bytes(silence))
        f.write(f"00:00:{5 * i:02}.000 --> 00:00:{5 * i + 4:02}.500\n{t}\n\n")
