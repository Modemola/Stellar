"""The two voices, spoken by a computer: Kokoro-82M (Apache-2.0).

The model and its voices come from npm, so nothing else has to be downloaded:

    npm ci --ignore-scripts && pip install -r requirements.txt
    python voices.py        # writes voices/*.wav
"""

import os

import numpy as np
import soundfile as sf
from kokoro_onnx import Kokoro
from kokoro_onnx.tokenizer import Tokenizer

RATE = 24000
CALLER = ("am_michael", 1.03, "Do it now, while I'm on the line. And don't tell your family.")
NARRATOR = "af_heart"
# speed, words. sound.py says when each one starts.
LINES = [
    (0.95, "Her money didn't leave."),
    (0.95, "Her daughter blocks it."),
    (1.08, "One tap warns every wallet that checks."),
    (1.02, "This is Pause: scam protection for Stellar wallets. Stop a scammer once, warn every wallet that checks."),
    (1.00, "Everyday payments go straight through."),
    (0.95, "Families already pay this pharmacy."),
    (0.97, "Before money moves, the app asks a shared contract on Stellar."),
    (0.92, "Here, it answers: danger."),
    (0.95, "A warning is hard to fake."),
    (0.95, "Only a real payment counts, blocked by a family with money at stake."),
    (0.97, "Her daughter shares the warning."),
    (0.95, "The link asks the network, not the person who sent it."),
    (1.00, "A different wallet asks too."),
    (0.95, "The pharmacy: clear."),
    (0.92, "The scammer: danger."),
    (1.00, "An AI agent asks first, too."),
    (0.97, "And it refuses to pay the scammer."),
    (0.95, "Play it yourself, in about a minute. No wallet. No sign-up."),
]
# The tokenizer spells sounds one way, the voice model was trained on another.
SPELLING = [
    ("aɪ", "I"), ("aʊ", "W"), ("dʒ", "ʤ"), ("eɪ", "A"), ("tʃ", "ʧ"), ("ɔɪ", "Y"), ("əl", "ᵊl"), ("ɚ", "əɹ"),
    ("ɐ", "ə"), ("oʊ", "O"), ("ɜːɹ", "ɜɹ"), ("ɜː", "ɜɹ"), ("ɪə", "iə"), ("ː", ""),
]  # fmt: skip


def load():
    """The model is published in six pieces, and each voice as a bare table."""
    with open("voices/model.onnx", "wb") as whole:
        for i in range(6):
            with open(f"node_modules/kokoro-q8-shards/kokoro-q8.part{i}.bin", "rb") as piece:
                whole.write(piece.read())
    tables = {
        v: np.fromfile(f"node_modules/kokoro-js/voices/{v}.bin", "<f4").reshape(-1, 1, 256)
        for v in (CALLER[0], NARRATOR)
    }
    np.savez("voices/voices.npz", **tables)
    return Kokoro("voices/model.onnx", "voices/voices.npz")


os.makedirs("voices", exist_ok=True)
tokenizer = Tokenizer()
kokoro = load()


def sounds(text):
    p = tokenizer.phonemize(text, "en-us")
    for a, b in SPELLING:
        p = p.replace(a, b)
    return p


def loudness(x):
    """The level of the spoken parts only, not of the pauses."""
    return np.sqrt((x[np.abs(x) > 0.02] ** 2).mean())


def say(voice, speed, text):
    x, _ = kokoro.create(sounds(text), voice=voice, speed=speed, lang="en-us", is_phonemes=True)
    x = np.asarray(x, dtype=np.float32).squeeze()
    n = int(0.012 * RATE)
    x[:n] *= np.linspace(0, 1, n)
    x[-n:] *= np.linspace(1, 0, n)
    return x * (0.11 / loudness(x))


def telephone(x):
    """What is left of a voice on a phone line: 300 to 3400 Hz, a little squeezed."""
    hz = np.fft.rfftfreq(len(x), 1 / RATE)
    line = 1 / (1 + (300 / np.maximum(hz, 1)) ** 8) / (1 + (hz / 3400) ** 10)
    y = np.tanh(np.fft.irfft(np.fft.rfft(x) * line, len(x)) * 3) / 3
    return y * np.sqrt((x**2).mean() / (y**2).mean())


sf.write("voices/caller.wav", telephone(say(*CALLER)), RATE)
for i, (speed, text) in enumerate(LINES):
    sf.write(f"voices/n{i}.wav", say(NARRATOR, speed, text), RATE)
