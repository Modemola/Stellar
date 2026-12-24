"""The film's sound, made from nothing: music, effects, and the voices on top.

Every note, drum and whoosh is computed here; there are no samples. The voices
come from voices.py. Times are scene time, the same as in kit.js (M) and
scenes.js (N); film() turns them into seconds of the finished film, because the
picture waits for the voice twice, and holds still for the agent (WAITS in kit.js).

    python voices.py && python sound.py        # writes sound.wav
"""

import sys
import numpy as np
import soundfile as sf
from scipy.signal import butter, sosfilt, fftconvolve, resample_poly

SR = 48000
END = float(sys.argv[1]) if len(sys.argv) > 1 else 68
N = int(END * SR)
rng = np.random.default_rng(7)
T = np.arange(N) / SR
CALL, TURN, PRESS, SLAM, SLAM2, HER, RISE, BLOCK, WAVE = 0.28, 3.92, 4.72, 6.25, 6.375, 6.95, 7.95, 8.72, 8.75
music = np.zeros((N + SR * 4, 2))
fx = np.zeros_like(music)
send = np.zeros_like(music)
vox = np.zeros_like(music)
vsend = np.zeros_like(music)


def bp(x, lo, hi, o=2):
    return sosfilt(butter(o, [lo, hi], "band", fs=SR, output="sos"), x, axis=0)


def lp(x, f, o=2):
    return sosfilt(butter(o, f, "low", fs=SR, output="sos"), x, axis=0)


def hp(x, f, o=2):
    return sosfilt(butter(o, f, "high", fs=SR, output="sos"), x, axis=0)


AGENT = 52.5  # its five seconds, in film time
own = None  # while its sounds are made, times count from its start


def film(t):
    """Scene time to film time: one second later from the tap on, three from the name, eight after the agent."""
    if own is not None:
        return own + t
    return t + (1 if t >= 8.5 else 0) + (2 if t >= 12.95 else 0) + (5 if t >= 49.5 else 0)


def put(bus, t, *sound, **how):
    lay(bus, film(t), *sound, **how)


def lay(bus, t, x, g=1, pan=0, rev=0):  # t: film time
    i = int(t * SR)
    x = np.asarray(x)
    if x.ndim == 1:
        a = (pan + 1) * np.pi / 4
        x = np.stack([x * np.cos(a), x * np.sin(a)], 1) * 1.2
    n = min(len(x), len(bus) - i)
    if n <= 0:
        return
    bus[i : i + n] += x[:n] * g
    if rev:
        send[i : i + n] += x[:n] * g * rev


tt = lambda d: np.arange(int(d * SR)) / SR
hz = lambda m: 440 * 2 ** ((m - 69) / 12)


def env(n, a, r):
    e = np.ones(n)
    A = int(a * SR)
    R = int(r * SR)
    e[:A] = np.sin(np.linspace(0, np.pi / 2, A)) ** 2
    e[-R:] *= np.cos(np.linspace(0, np.pi / 2, R)) ** 2
    return e


def saw(f, t, ph=0):  # soft saw, few partials: no harsh edge
    y = np.zeros_like(t)
    k = 1
    while k * f < 9000 and k < 40:
        y += np.sin(2 * np.pi * k * f * t + ph * k) / k
        k += 1
    return y * 0.6


def sweep(x, f0, f1, q=1.2):  # noise through a moving filter
    y = np.zeros_like(x)
    B = 512
    w = np.hanning(2 * B)
    f = np.fft.rfftfreq(2 * B, 1 / SR)
    for i in range(0, len(x) - 2 * B, B):
        c = f0 * (f1 / f0) ** (i / len(x))
        y[i : i + 2 * B] += np.fft.irfft(
            np.fft.rfft(x[i : i + 2 * B] * np.sqrt(w)) * np.exp(-((np.log2(np.maximum(f, 1) / c) * q) ** 2))
        ) * np.sqrt(w)
    return y


def boom(f0=62, f1=36, d=0.9, k=6):
    t = tt(d)
    return np.sin(2 * np.pi * (f1 * t + (f0 - f1) / 18 * (1 - np.exp(-18 * t)))) * np.exp(-k * t)


def whoosh(d, f0, f1, peak=0.6):
    n = int(d * SR)
    u = np.linspace(0, 1, n)
    return sweep(rng.normal(size=n), f0, f1) * np.where(u < peak, (u / peak) ** 2.2, ((1 - u) / (1 - peak)) ** 1.6)


def bell(f, d=1.6, b=2.0, k=3.2):
    t = tt(d)
    return (
        np.sin(2 * np.pi * f * t + b * np.exp(-6 * t) * np.sin(2 * np.pi * 2 * f * t))
        * np.exp(-k * t)
        * (1 - np.exp(-400 * t))
    )


def click(d=0.03, f=2600):
    t = tt(d)
    return np.sin(2 * np.pi * f * t) * np.exp(-240 * t) + 0.5 * rng.normal(size=len(t)) * np.exp(-500 * t)


def pad(notes, d, cut0, cut1, a=0.05, r=0.6, det=0.006):
    t = tt(d)
    L = np.zeros(len(t))
    R = np.zeros(len(t))
    for m in notes:
        for j, dt in enumerate((-det, -det / 2.7, det / 2.3, det)):
            y = saw(hz(m) * (1 + dt), t, rng.uniform(0, 6))
            p = (j / 3 - 0.5) * 1.4
            L += y * (1 - p) / 2
            R += y * (1 + p) / 2
    x = np.stack([L, R], 1) / len(notes) ** 0.7
    lo = lp(x, cut0)
    hi = lp(x, cut1)
    u = np.clip(t / min(d, 1.1), 0, 1)[:, None]
    return (lo * (1 - u) + hi * u) * env(len(t), a, r)[:, None]


# ---- the call: a low heartbeat, a clock, a drone that will not resolve
BEAT = [b for b in np.arange(0.25, 3.9, 0.5)]
for i, b in enumerate(BEAT):
    g = 0.42 + 0.05 * i
    put(fx, b, boom(58, 41, 0.42, 11), g)
    put(fx, b + 0.16, boom(52, 40, 0.32, 14), g * 0.55)
for i, b in enumerate(np.arange(0.25, 3.88, 0.125)):
    put(fx, b, hp(click(0.02, 5200 if i % 4 else 3900), 1500), 0.035 + 0.0016 * i, pan=0.5 if i % 2 else -0.5, rev=0.4)
d = pad([38, 45, 50], 4.6, 260, 900, a=0.02, r=0.25)
put(music, 0, d, 0.16, rev=0.2)
d = pad([51, 57, 62], 2.0, 500, 2600, a=1.3, r=0.12)
put(music, 2.44, d, 0.12, rev=0.4)  # E flat against D: something is wrong
for w, g in ((CALL + 0.31, 0.5), (CALL + 2.31, 0.5), (CALL + 2.86, 0.75)):
    put(fx, w, boom(70, 38, 0.6, 8), g, rev=0.15)
    put(fx, w, lp(rng.normal(size=int(0.12 * SR)) * np.exp(-tt(0.12) * 40), 700), 0.35, rev=0.3)
t = tt(3.7)
ring = (np.sin(2 * np.pi * 440 * t) + np.sin(2 * np.pi * 480 * t)) * 0.5 * ((t % 1.24) < 0.02 + 0.0 * t)
for b in (0, 1.24, 2.48):
    x = tt(0.5)
    put(
        fx,
        b,
        bp(np.sign(np.sin(2 * np.pi * 155 * x)) * (0.6 + 0.4 * np.sin(2 * np.pi * 24 * x)), 110, 900)
        * env(len(x), 0.01, 0.2),
        0.09,
        rev=0.25,
    )  # a phone humming
# ---- the turn, the press
put(fx, TURN - 0.12, whoosh(0.62, 300, 3400, 0.55), 1.5, rev=0.35)
put(fx, PRESS, click(0.03, 1900), 0.55, rev=0.15)
put(fx, PRESS, boom(120, 48, 0.35, 14), 0.6)
put(fx, PRESS + 0.02, whoosh(0.55, 900, 6500, 0.12), 0.9, rev=0.5)
for i, m in enumerate((74, 78, 81, 86, 90, 93)):
    put(fx, PRESS + 0.03 + i * 0.028, bell(hz(m), 1.1, 1.4, 5), 0.075, pan=(-1) ** i * 0.5, rev=0.7)  # the money
# ---- the race: everything rises
n0 = 5.0
for i, b in enumerate(np.arange(5.0, SLAM - 0.02, 0.0625)):
    u = (b - 5) / (SLAM - 5)
    m = [38, 38, 50, 38, 45, 38, 51, 38][i % 8]
    x = tt(0.11)
    y = lp(saw(hz(m), x), 500 + 3200 * u * u) * np.exp(-x * 22)
    put(music, b, y, 0.26 + 0.16 * u, pan=0.25 * (-1) ** i, rev=0.12)
for i, b in enumerate(np.arange(5.0, SLAM - 0.02, 0.125)):
    put(fx, b, boom(80 + 4 * i, 46, 0.2, 18), 0.30 + 0.015 * i)
x = tt(SLAM - 5.05)
u = x / x[-1]
put(
    music,
    5.05,
    (
        np.sin(2 * np.pi * np.cumsum(hz(50) * 2 ** (2 * u**1.7)) / SR)
        + 0.5 * np.sin(2 * np.pi * np.cumsum(hz(57) * 2 ** (2 * u**1.7)) / SR)
    )
    * u**2,
    0.06,
    rev=0.3,
)
put(
    fx,
    5.0,
    sweep(rng.normal(size=int((SLAM - 5.0) * SR)), 500, 7500) * (np.linspace(0, 1, int((SLAM - 5.0) * SR)) ** 2.4),
    0.55,
    rev=0.15,
)
for i in range(9):  # each lamp rushes by
    xl = 9 + i * 4.6
    tl = 5.08 + (SLAM - 5.08) * ((xl + 1 - 1.6) / 50.4) ** (1 / 2.4)
    put(fx, tl - 0.09, whoosh(0.2, 2400, 700, 0.45), 0.34 + 0.025 * i, pan=-0.6 + 0.15 * i, rev=0.2)
# ---- two bars. then nothing.
for at, f, g in ((SLAM, 60, 1.0), (SLAM2, 50, 1.25)):
    put(fx, at, boom(f * 2.1, f * 0.62, 0.75, 5.5), 1.5 * g)
    x = tt(0.5)
    body = sum(
        np.sin(2 * np.pi * q * x + i) * np.exp(-x * (9 + i * 3)) / (1 + i * 0.6)
        for i, q in enumerate((196, 311, 523, 784, 1244))
    )
    put(fx, at, body, 0.34 * g, pan=-0.3 if at == SLAM else 0.3, rev=0.25)
    put(fx, at, lp(rng.normal(size=int(0.16 * SR)) * np.exp(-tt(0.16) * 34), 3800), 1.15 * g, rev=0.22)
x = tt(1.5)
put(
    fx,
    SLAM2 + 0.05,
    (np.sin(2 * np.pi * hz(93) * x) + 0.6 * np.sin(2 * np.pi * hz(98) * x + 1)) * env(len(x), 0.3, 0.9),
    0.006,
    rev=0.8,
)  # time holding its breath
# ---- Tolu
put(fx, RISE - 0.1, whoosh(0.6, 250, 1500, 0.6), 0.55, rev=0.3)
for i, m in enumerate((81, 86)):
    put(fx, RISE + 0.26 + i * 0.11, bell(hz(m), 1.0, 0.9, 5), 0.13, rev=0.5)
x = tt(1.62)  # her daughter decides
lay(music, film(BLOCK) - 1.6, sweep(rng.normal(size=len(x)), 500, 5200) * (x / x[-1]) ** 3, 0.45, rev=0.5)
for b in (8.72, 9.22):
    lay(fx, b, boom(58, 41, 0.42, 11), 0.6)
    lay(fx, b + 0.16, boom(52, 40, 0.32, 14), 0.33)
put(fx, BLOCK, click(0.03, 2100), 0.6, rev=0.15)
put(fx, BLOCK, boom(130, 50, 0.4, 12), 0.55)


# ---- the wave: the first full chord of the film
def groove(t0, t1):
    t0, t1 = film(t0), film(t1)
    for i, b in enumerate(np.arange(t0, t1, 0.5)):
        lay(fx, b, boom(105, 44, 0.34, 13), 0.62)
        duck.append(b)
    for i, b in enumerate(np.arange(t0 + 0.25, t1, 0.5)):
        lay(fx, b, hp(rng.normal(size=int(0.05 * SR)) * np.exp(-tt(0.05) * 90), 7000), 0.075, pan=0.2, rev=0.1)
    for i, b in enumerate(np.arange(t0 + 0.5, t1, 1.0)):
        lay(fx, b, bp(rng.normal(size=int(0.18 * SR)) * np.exp(-tt(0.18) * 26), 900, 5200), 0.16, rev=0.45)


duck = []
put(fx, 10.62, boom(110, 46, 0.5, 8), 0.8)
put(fx, 10.6, whoosh(0.8, 500, 5200, 0.2), 0.45, rev=0.5)
put(fx, WAVE, boom(92, 36, 1.5, 3.2), 1.25)
put(fx, WAVE, whoosh(1.9, 380, 7600, 0.22), 1.15, rev=0.6)


def chord(t0, d, ns, g=0.26, cut=(1500, 4200), a=0.08, bass=0.34, rel=0.5, put=put):
    put(music, t0, pad(ns, d + 0.35, cut[0], cut[1], a=a, r=min(rel, d * 0.6)), g, rev=0.35)
    if bass:
        put(music, t0, lp(saw(hz(ns[0]), tt(d - 0.05)), 320) * env(int((d - 0.05) * SR), 0.01, min(0.2, d / 3)), bass)


Dm, G_, Bm, Em, A_ = (
    [38, 45, 50, 54, 57, 64, 69],
    [43, 47, 50, 57, 62, 66, 69],
    [35, 42, 50, 54, 57, 62, 69],
    [40, 43, 50, 55, 59, 64, 71],
    [45, 49, 52, 57, 61, 64, 71],
)
chord(8.75, 2, Dm, a=0.02)
chord(10.75, 2, G_)
chord(12.75, 2, Bm)
chord(15.75, 2, Em, put=lay)  # the bar that waits
chord(14.75, 0.95, A_, rel=0.3)
ARP = [62, 66, 69, 74, 76, 78, 81, 86]


def arp(t0, t1, g0=0.075, up=0):
    t0, t1 = film(t0), film(t1)
    for b in np.arange(t0, t1 - 0.01, 0.125):
        i = int(round((b - film(8.75) - (5 if b > AGENT else 0)) / 0.125))  # the pattern waits for the agent too
        m = ARP[[0, 2, 4, 5, 3, 5, 6, 7, 1, 3, 4, 6, 5, 6, 7, 4][i % 16]] + up
        g = g0 + 0.06 * np.exp(-(b - t0) * 0.9)
        lay(music, b, bell(hz(m), 0.9, 1.1, 5.5), g, pan=0.75 * np.sin(i * 1.9), rev=0.55)


arp(8.75, 15.7)
groove(8.75, 15.5)
for i in range(150):  # wallets waking up, one after another, further and further away
    b = 8.85 + 2.5 * rng.random() ** 0.8
    far = (b - 8.8) / 2.6
    put(
        fx,
        b,
        bell(hz(rng.choice([74, 78, 81, 86, 90])), 0.16, 0.5, 34),
        0.05 * (1 - 0.65 * far),
        pan=rng.uniform(-0.95, 0.95),
        rev=0.35 + 0.4 * far,
    )
# When each line starts, in film time.
SAY = {
    1: 8.4,
    2: 10.2,
    3: 12.5,
    4: 19.1,
    5: 21.6,
    6: 24.45,
    7: 28.54,
    8: 31.5,
    9: 34.1,
    10: 39.3,
    11: 42.62,
    12: 45.92,
    13: 47.42,
    14: 50.13,
    15: AGENT + 0.38,
    16: AGENT + 2.42,
    17: 63.35,
}


def thud(at, g=1, f=54, pan=0):
    put(fx, at, boom(f * 2.2, f * 0.8, 0.42, 11), 0.85 * g, pan=pan)
    put(fx, at, lp(rng.normal(size=int(0.1 * SR)) * np.exp(-tt(0.1) * 48), 2600), 0.42 * g, pan=pan, rev=0.18)


def ring(at, g=1, pan=0, up=1):
    x = tt(0.6)
    put(
        fx,
        at,
        sum(
            np.sin(2 * np.pi * q * up * x + i) * np.exp(-x * (8 + i * 3)) / (1 + i * 0.6)
            for i, q in enumerate((196, 311, 523, 784, 1244))
        ),
        0.3 * g,
        pan=pan,
        rev=0.28,
    )


def slam(at, g=1, d=0.0):
    for t_, f, p in ((at, 60, -0.3), (at + d, 50, 0.3)) if d else ((at, 54, 0),):
        put(fx, t_, boom(f * 2.1, f * 0.62, 0.9, 4.6), 1.5 * g)
        ring(t_, 1.1 * g, p)
        put(fx, t_, lp(rng.normal(size=int(0.16 * SR)) * np.exp(-tt(0.16) * 34), 3800), 1.1 * g, rev=0.24)


def fly(at, d, a, b, g=0.5, pan=0, peak=0.6, rev=0.3):
    put(fx, at, whoosh(d, a, b, peak), g, pan=pan, rev=rev)


def tap(at, pan=0):
    put(fx, at, click(0.03, 2100), 0.6, pan=pan, rev=0.15)
    put(fx, at, boom(130, 50, 0.35, 14), 0.42, pan=pan)


def notes(at, ms, step=0.05, g=0.1, d=1.3, k=4, pan=0.4, rev=0.6, b=1.2):
    for i, m in enumerate(ms):
        put(fx, at + i * step, bell(hz(m), d, b, k), g, pan=pan * (-1) ** i, rev=rev)


def riser(t0, t1, g=0.5, lo=500, hi=7000, tone=True):
    n = int((t1 - t0) * SR)
    u = np.linspace(0, 1, n)
    put(fx, t0, sweep(rng.normal(size=n), lo, hi) * u**2.4, g, rev=0.2)
    if tone:
        put(
            music,
            t0,
            (
                np.sin(2 * np.pi * np.cumsum(hz(50) * 2 ** (1.6 * u**1.7)) / SR)
                + 0.5 * np.sin(2 * np.pi * np.cumsum(hz(57) * 2 ** (1.6 * u**1.7)) / SR)
            )
            * u**2,
            0.05 * g / 0.5,
            rev=0.3,
        )


def pulse(t0, t1, root, c0=350, c1=900, g=0.3):  # eight notes to the bar, low and close
    B = np.arange(t0, t1 - 0.01, 0.125)
    for i, b in enumerate(B):
        u = i / len(B)
        x = tt(0.12)
        m = root + (12 if i % 8 == 2 else 7 if i % 8 == 5 else 0)
        put(
            music,
            b,
            lp(saw(hz(m), x), c0 + (c1 - c0) * u) * np.exp(-x * 20),
            g * (1 if i % 2 == 0 else 0.72),
            pan=0.2 * (-1) ** i,
            rev=0.1,
        )


def heart(at, g=0.6):
    put(fx, at, boom(58, 41, 0.42, 11), g)
    put(fx, at + 0.16, boom(52, 40, 0.32, 14), g * 0.55)


def light(t0, t1, k=0.42, h=0.05):  # a smaller groove
    for b in np.arange(t0, t1 - 0.01, 0.5):
        put(fx, b, boom(100, 46, 0.28, 15), k)
        duck.append(film(b))
    for b in np.arange(t0 + 0.25, t1, 0.5):
        put(fx, b, hp(rng.normal(size=int(0.04 * SR)) * np.exp(-tt(0.04) * 110), 7500), h, pan=0.2, rev=0.1)


def wave(at, g=1):
    put(fx, at, boom(92, 36, 1.6, 3.0), 1.25 * g)
    put(fx, at, whoosh(2.1, 380, 7800, 0.22), 1.1 * g, rev=0.6)


# 4. the name
for at in (14.46, 16.88):  # the rings through the crowd
    lay(fx, at, whoosh(1.3, 300, 3200, 0.3), 0.3, pan=0.1, rev=0.6)
for i in range(45):
    b = 14.55 + 1.3 * rng.random() ** 0.8
    lay(fx, b, bell(hz(rng.choice([71, 74, 78, 83, 86])), 0.14, 0.5, 36), 0.026, pan=rng.uniform(-0.9, 0.9), rev=0.5)
fly(11.44, 0.5, 260, 1800, 0.45, -0.3)
thud(11.93, 0.55, 60, -0.2)
for i in range(5):
    put(fx, 12.02 + i * 0.055, bell(hz([62, 66, 69, 74, 78][i]), 0.7, 0.8, 7), 0.11, pan=-0.1 + i * 0.18, rev=0.4)
    put(fx, 12.02 + i * 0.055, boom(150, 70, 0.16, 24), 0.22, pan=-0.1 + i * 0.18)
fly(12.42, 0.4, 500, 2400, 0.28, -0.3, 0.5)
thud(12.8, 0.8, 60, -0.35)
thud(12.87, 0.8, 56, -0.25)
ring(12.8, 0.35, -0.3)
for i in range(70):
    b = 13.9 + 1.7 * rng.random() ** 0.8
    put(fx, b, bell(hz(rng.choice([74, 78, 81, 86, 90])), 0.14, 0.5, 36), 0.03, pan=rng.uniform(-0.9, 0.9), rev=0.5)
# 5. a normal day
fly(15.62, 0.42, 2600, 320, 0.6, 0, 0.45)
slam(15.96, 0.55)
fly(15.88, 0.45, 300, 1500, 0.35, -0.5)
notes(16.2, (74, 81), 0.09, 0.08, 0.9, 5)
chord(15.96, 1.79, Dm, 0.2, (1100, 3200), bass=0.28)
chord(17.75, 2, G_, 0.2, (1100, 3400), bass=0.28)
chord(19.75, 0.95, A_, 0.2, (1100, 3400), bass=0.28, rel=0.3)
arp(16.25, 20.7, 0.05, 0)
light(16.25, 20.6)
tap(16.75, -0.5)
notes(16.79, (74, 78, 81, 86, 90), 0.03, 0.07, 1.0, 5, 0.5, 0.6)
fly(16.8, 0.95, 700, 4200, 0.55, -0.3, 0.7)
for a, p in ((17.06, -0.15), (17.28, 0.05)):
    put(fx, a, sweep(rng.normal(size=int(0.2 * SR)), 1800, 300) * env(int(0.2 * SR), 0.02, 0.1), 0.5, pan=p)
    put(fx, a, boom(140, 52, 0.25, 16), 0.3, pan=p)
for a, p in ((17.72, -0.15), (17.94, 0.05)):
    thud(a, 0.5, 64, p)
    ring(a, 0.18, p, 1.5)
notes(18.22, (78, 81, 86, 93), 0.055, 0.13, 1.8, 2.8, 0.3, 0.7)
thud(18.22, 0.35, 70, 0.3)
for i in range(36):
    put(
        fx,
        18.65 + i * 0.05 + 0.62,
        bell(hz([74, 76, 78, 81, 83, 86, 88, 90, 93][(i * 5) % 9]), 0.35, 1.6, 12),
        0.045 + 0.0008 * i,
        pan=0.1 + 0.5 * np.sin(i * 2.3),
        rev=0.45,
    )
# into the phone
fly(20.68, 0.55, 350, 6500, 1.1, -0.2, 0.86, 0.5)
riser(20.3, 21.15, 0.35, 600, 6000, False)
put(fx, 21.17, boom(100, 32, 1.6, 2.8), 1.3, rev=0.1)
# 6. inside
chord(21.25, 2.25, [35, 42, 47, 50, 54, 57], 0.24, (300, 1500), bass=0.36)
chord(23.5, 1.25, [40, 47, 52, 55, 59, 62], 0.22, (400, 1800), bass=0.34)
pulse(21.75, 24.7, 35, 260, 760, 0.26)
for i, b in enumerate(np.arange(21.75, 24.7, 0.25)):
    put(fx, b, hp(click(0.02, 5200 if i % 4 else 3900), 1500), 0.05, pan=0.5 * (-1) ** i, rev=0.4)
fly(21.3, 0.35, 900, 300, 0.5, 0, 0.4)
notes(21.78, (69, 74), 0.08, 0.13, 1.0, 4)
fly(22.2, 1.35, 300, 3800, 0.55, 0.1, 0.88)
for i in range(14):
    put(
        fx,
        21.95 + i * 0.115,
        bell(hz([81, 86, 88, 93][i % 4]), 0.12, 0.4, 40),
        0.05,
        pan=0.6 * np.sin(i * 1.7),
        rev=0.5,
    )
put(fx, 23.55, boom(110, 40, 1.0, 5), 1.0)
put(fx, 23.55, bell(hz(50), 2.4, 3.2, 1.8), 0.34, rev=0.6)
notes(23.6, (62, 69, 74), 0.07, 0.08, 1.6, 3)
for i, (a, p) in enumerate(((24.75, -0.5), (25.25, 0), (25.75, 0.5))):  # one sign, two signs, three
    fly(a - 0.33, 0.36, 500, 2600, 0.4, p * 0.6, 0.85)
    thud(a, 0.95 + 0.12 * i, 50)
    put(fx, a, bell(hz([62, 63, 65][i]), 1.3, 2.6, 3), 0.2 + 0.03 * i, pan=p, rev=0.5)
    put(
        music,
        a,
        pad(
            [38, 45, 50] if i == 0 else [38, 45, 51] if i == 1 else [38, 45, 51, 57],
            0.62 if i < 2 else 0.95,
            500 + 300 * i,
            1500 + 700 * i,
            a=0.02,
            r=0.2,
        ),
        0.2 + 0.03 * i,
        rev=0.3,
    )
riser(25.8, 26.66, 0.75, 500, 8000)
slam(26.75, 1.15)
[thud(26.65 + i * 0.035, 0.32, 70, -0.5 + 0.2 * i) for i in range(6)]
put(fx, 26.76, boom(76, 30, 1.9, 2.2), 1.1)
put(music, 26.76, pad([26, 38, 45, 51, 57], 1.55, 900, 350, a=0.01, r=0.5), 0.34, rev=0.4)
heart(27.3, 0.6)
heart(27.8, 0.6)
# 7. hard to fake
fly(28.2, 0.5, 2400, 260, 0.8, 0.1, 0.35)
put(fx, 28.36, boom(90, 34, 0.9, 5), 0.6)
chord(28.75, 1.5, [35, 42, 47, 50, 54, 57], 0.18, (500, 2000), bass=0.32)
chord(30.25, 2, [43, 47, 50, 54, 59, 62], 0.18, (600, 2300), bass=0.32)
chord(32.25, 1.5, Em, 0.2, (700, 2700), bass=0.32)
chord(33.75, 1.42, A_, 0.22, (800, 4200), bass=0.34, rel=0.25)
pulse(28.75, 30.25, 35, 300, 520)
pulse(30.25, 32.25, 31, 420, 700)
pulse(32.25, 33.75, 28 + 12, 600, 950)
pulse(33.75, 35.1, 33, 900, 2400, 0.34)
light(28.75, 34.8, 0.46, 0.06)
for i, (a, p) in enumerate(
    (
        (29.0, -0.4),
        (29.25, 0.4),
        (29.5, -0.5),
        (29.75, 0.1),
        (30.0, 0.5),
        (30.12, -0.2),
        (30.25, -0.6),
        (30.5, 0.3),
        (30.62, 0),
    )
):  # thrown back
    x = tt(0.5)
    put(
        fx,
        a,
        (
            np.sin(2 * np.pi * (420 + 37 * (i % 4)) * x * (1 - 0.25 * x)) * np.exp(-x * 13)
            + 0.6 * np.sin(2 * np.pi * 1130 * x) * np.exp(-x * 22)
        ),
        0.24,
        pan=p,
        rev=0.5,
    )
    put(fx, a, boom(170, 62, 0.22, 18), 0.5, pan=p)
    put(fx, a + 0.86, boom(110, 60, 0.14, 26), 0.2, pan=p * 1.5)
    put(fx, a + 1.2, boom(110, 60, 0.1, 30), 0.1, pan=p * 1.6)
fly(31.2, 0.45, 2800, 700, 0.45, 0.5, 0.6)
notes(31.5, (81, 86, 93), 0.05, 0.11, 1.6, 3, 0.3, 0.6)
for i in range(9):
    put(fx, 31.55 + i * 0.1 * (1 + i * 0.05), bell(hz(93), 0.18, 2.2, 24), 0.05 * (1 - i / 11), pan=0.5, rev=0.4)
thud(32.95, 1.0, 56, 0.35)
ring(32.95, 0.7, 0.3)
thud(33.02, 1.0, 50, 0.5)
ring(33.02, 0.7, 0.5)
fly(33.22, 0.32, 300, 1700, 0.4, 0.4, 0.85)
thud(33.5, 0.7, 62, 0.4)
notes(33.52, (74, 78), 0.07, 0.08, 1, 5)
for i in range(5):
    put(fx, 34.11 + i * 0.13, bell(hz([86, 88, 90, 93, 98][i]), 0.6, 2.2, 9), 0.12, pan=0.65, rev=0.35)
    put(fx, 34.11 + i * 0.13, boom(150, 80, 0.1, 30), 0.25, pan=0.65)
fly(34.88, 0.4, 600, 5200, 0.75, 0.2, 0.88)
slam(35.25, 0.85, 0.06)
put(fx, 35.25, click(0.03, 1500), 0.7, rev=0.2)
# the light comes back
wave(35.29, 0.9)
chord(35.25, 2, Dm, a=0.02)
chord(37.25, 2, G_)
chord(39.25, 2, Bm)
chord(41.25, 2, G_)
chord(43.25, 2, A_)
chord(45.25, 1.95, Dm, a=0.02, rel=0.25)
arp(35.25, 47.2, 0.07)
groove(35.75, 47.1)
for i in range(70):
    b = 35.4 + 1.6 * rng.random() ** 0.8
    put(fx, b, bell(hz(rng.choice([74, 78, 81, 86, 90])), 0.15, 0.5, 34), 0.035, pan=rng.uniform(-0.9, 0.9), rev=0.45)
# 8. the share
fly(35.62, 0.85, 420, 3600, 0.6, 0.3, 0.7)
tap(37.25, -0.3)
notes(37.55, (78, 83), 0.06, 0.11, 0.9, 5, -0.3)
fly(37.55, 1.2, 500, 3400, 0.55, 0.1, 0.8)
notes(37.95, (69,), 0.05, 0.1, 0.5, 9)
put(fx, 38.05, boom(180, 110, 0.2, 18), 0.4, pan=0.4)
put(fx, 38.71, boom(260, 150, 0.18, 20), 0.5, pan=0.35, rev=0.2)
notes(38.72, (81, 86), 0.09, 0.15, 1.0, 5, 0.3, 0.4)
tap(39.25, 0.3)
fly(39.28, 0.6, 3600, 500, 0.55, 0.1, 0.45)
x = tt(1.6)
put(fx, 40.02, np.sin(2 * np.pi * hz(86) * x) * np.exp(-x * 3.2) * (1 - np.exp(-300 * x)), 0.13, pan=-0.2, rev=0.9)
put(fx, 40.52, bell(hz(62), 1.2, 2.6, 3.4), 0.22, pan=-0.3, rev=0.5)
put(fx, 40.66, bell(hz(63), 1.3, 2.6, 3.2), 0.2, pan=-0.3, rev=0.5)
thud(40.55, 0.5, 56, -0.3)
# 9. another wallet
fly(42.6, 0.6, 2600, 500, 0.55, -0.4, 0.45)
fly(42.82, 0.45, 300, 1600, 0.35, -0.4, 0.7)
notes(43.15, (76, 83), 0.09, 0.08, 0.9, 5)
tap(44.55, -0.3)
fly(44.45, 0.32, 500, 1800, 0.35, 0.3, 0.9)
thud(44.75, 0.9, 54, 0.2)
ring(44.75, 0.5, 0.2)
fly(44.98, 0.3, 900, 2800, 0.4, 0.2, 0.8)
notes(45.25, (74, 78, 81, 86, 90, 93), 0.045, 0.15, 2.2, 2.4, 0.5, 0.7)
put(fx, 45.25, boom(120, 50, 0.5, 9), 0.5)
notes(46.25, (81, 86), 0.12, 0.06, 1.4, 3)
tap(47.2, -0.3)
fly(47.2, 0.4, 600, 3600, 0.5, 0.2, 0.6)
riser(47.22, 47.66, 0.6, 600, 8000, False)
slam(47.75, 1.25)
[thud(47.68 + i * 0.035, 0.3, 72, -0.2 + 0.15 * i) for i in range(6)]
put(fx, 47.76, boom(76, 30, 1.9, 2.2), 1.1)
put(music, 47.76, pad([26, 38, 45, 51, 57], 1.75, 900, 320, a=0.01, r=0.5), 0.32, rev=0.4)
heart(48.3, 0.62)
heart(48.8, 0.62)
heart(49.3, 0.66)
riser(48.9, 49.74, 0.5, 400, 6500)
# the agent asks first, too
own, dice, rng = AGENT, rng, np.random.default_rng(21)  # its own dice, so that no other sound changes
fly(0.0, 0.5, 600, 4200, 0.42, 0.1, 0.45)
fly(0.38, 0.36, 2800, 500, 0.45, 0.45, 0.9)
thud(0.72, 0.95, 56, 0.4)
ring(0.72, 0.3, 0.4, 1.5)
notes(0.78, (74, 81, 86), 0.06, 0.1, 0.5, 9, 0.45, 0.4)
chord(0.25, 2.4, [38, 45, 50, 57, 64], 0.2, (600, 1500), a=0.1, bass=0, rel=0.3)
pulse(0.75, 2.65, 38, 380, 1100, 0.24)
for b in (0.75, 1.25, 1.75, 2.25):
    put(fx, b + 0.25, hp(rng.normal(size=int(0.05 * SR)) * np.exp(-tt(0.05) * 90), 7000), 0.07, pan=0.2, rev=0.1)
tap(1.25, -0.5)
for i in range(12):  # the question runs to the phone, the answers run back
    put(fx, 1.0 + i * 0.125, bell(hz([86, 93, 90, 98][i % 4]), 0.1, 0.5, 38), 0.035, pan=0.5 - i % 4 / 3, rev=0.4)
for at, ms in ((1.6, (81, 86)), (2.1, (76, 79))):  # yes; hm?
    fly(at - 0.2, 0.26, 700, 2600, 0.3, -0.3, 0.85)
    thud(at + 0.05, 0.42, 66, -0.1)
    notes(at + 0.06, ms, 0.075, 0.13, 0.9, 5, -0.15, 0.45)
fly(2.55, 0.26, 700, 3000, 0.4, -0.3, 0.85)
slam(2.75, 0.8)
put(music, 2.77, pad([26, 38, 45, 51, 57], 1.6, 900, 320, a=0.01, r=0.5), 0.26, rev=0.4)
for at, m in ((2.86, 57), (3.07, 52), (3.29, 57), (3.5, 52)):  # the head shakes: no, no
    x = tt(0.15)
    put(fx, at, lp(saw(hz(m), x), 1300) * env(len(x), 0.01, 0.06), 0.13, pan=0.45, rev=0.2)
heart(3.25, 0.5)
heart(3.75, 0.55)
pulse(4.0, 5.2, 38, 420, 1900, 0.26)
heart(4.25, 0.5)
riser(4.0, 5.24, 0.6, 500, 6500)
fly(4.62, 0.55, 2600, 420, 0.32, -0.1, 0.4)
notes(4.72, (81, 86, 90), 0.065, 0.1, 0.6, 8, 0.45, 0.45)
own, rng = None, dice
# 10. everyone
wave(49.75, 1.2)
chord(49.75, 2, Dm, 0.3, (1700, 5000), a=0.02)
chord(51.75, 1, Bm, 0.3, (1700, 5000))
chord(52.75, 1, G_, 0.3, (1700, 5000))
chord(53.75, 0.42, A_, 0.3, (1700, 5400), rel=0.1)
arp(49.75, 54.1, 0.085)
groove(50.25, 54.0)
for i in range(190):
    b = 49.9 + 3.2 * rng.random() ** 0.9
    put(
        fx,
        b,
        bell(hz(rng.choice([74, 78, 81, 86, 90, 93])), 0.16, 0.5, 34),
        0.036,
        pan=rng.uniform(-0.95, 0.95),
        rev=0.5,
    )
fly(50.0, 1.6, 2600, 700, 0.35, 0, 0.3)
put(fx, 51.0, boom(110, 46, 0.5, 8), 0.6)
for i in range(130):
    u = i / 130
    b = 52.55 + 1.45 * u**0.8
    put(
        fx,
        b,
        click(0.014, 1500 + 1700 * rng.random()),
        0.05 + 0.07 * u,
        pan=rng.uniform(-0.8, 0.8) * (1 - u * 0.7),
        rev=0.2,
    )  # thousands of wallets, one sign
riser(53.2, 54.17, 0.7, 500, 8200)
slam(54.25, 1.0, 0.05)
wave(54.27, 0.5)
chord(54.25, 2, Dm, 0.24, (1500, 4300), a=0.02)
chord(56.25, 2.2, G_, 0.2, (1200, 3600))
arp(54.25, 58.5, 0.055)
light(55.25, 58.2, 0.4, 0.05)
for i in range(5):
    put(fx, 54.86 + i * 0.055, bell(hz([62, 66, 69, 74, 78][i]), 0.7, 0.8, 7), 0.09, pan=-0.1 + i * 0.15, rev=0.4)
    put(fx, 54.86 + i * 0.055, boom(150, 70, 0.16, 24), 0.2, pan=-0.1 + i * 0.15)
notes(55.36, (74, 81), 0.07, 0.1, 1.1, 4.5)
put(fx, 55.36, boom(150, 60, 0.2, 18), 0.35)
for a in (56.15, 57.2, 57.91):
    put(fx, a, bell(hz(86), 0.5, 0.8, 9), 0.05, rev=0.4)
thud(56.35, 0.35, 62, -0.2)
thud(56.475, 0.35, 58, -0.1)
tap(58.8)
thud(58.8, 0.9, 58, -0.15)
ring(58.8, 0.45, -0.15)
thud(58.925, 1.0, 50, 0.15)
ring(58.925, 0.45, 0.15)
chord(58.8, 1.15, [38, 45, 50, 54, 57, 62, 66, 69], 0.3, (1700, 3600), a=0.02, bass=0.36, rel=0.9)
notes(58.83, (74, 81, 86, 90), 0.06, 0.08, 1.6, 2.6, 0.5, 0.8)
# ---- rooms, ducking, voices
L = int(2.3 * SR)
ir = np.stack([hp(lp(rng.normal(size=L), 6200), 220) * np.exp(-np.arange(L) / SR * 2.7) for _ in range(2)], 1)
ir[: int(0.012 * SR)] = 0
ir /= np.sqrt((ir**2).sum(0))
wet = np.stack([fftconvolve(send[:, c], ir[:, c])[: len(send)] for c in (0, 1)], 1) * 0.62
bed = music + wet
t = np.arange(len(bed)) / SR
stop = np.ones(len(bed))
a, b = int((SLAM2 + 0.2) * SR), int((SLAM2 + 0.5) * SR)
stop[a:b] = np.linspace(1, 0.05, b - a)
e = int((RISE - 0.15) * SR)
stop[b:e] = 0.05
stop[e : e + int(0.2 * SR)] = np.linspace(0.05, 1, int(0.2 * SR))
bed *= stop[:, None]  # the silence
q = np.ones(len(bed))
a, b = int((SLAM2 + 0.22) * SR), int((SLAM2 + 0.5) * SR)
q[a:b] = np.linspace(1, 0.12, b - a)
q[b:e] = 0.12
q[e : e + int(0.1 * SR)] = np.linspace(0.12, 1, int(0.1 * SR))
fx *= q[:, None]
stop[b:e] *= 0.35
gap = np.ones(len(bed))
a, b = int((SLAM - 0.075) * SR), int((SLAM - 0.004) * SR)
gap[a : a + 600] = np.linspace(1, 0.04, 600)
gap[a + 600 : b] = 0.04
for at, d in ((film(26.75), 0.16), (film(47.75), 0.11), (AGENT + 2.75, 0.1), (film(54.25), 0.09)):
    a, b = int((at - d) * SR), int((at - 0.004) * SR)
    gap[a : a + 600] = np.linspace(1, 0.05, 600)
    gap[a + 600 : b] = 0.05
bed *= gap[:, None]
fx *= gap[:, None]  # a breath before the bars
for x0 in duck:
    i = int(x0 * SR)
    n = int(0.26 * SR)
    bed[i : i + n] *= (0.55 + 0.45 * np.linspace(0, 1, n) ** 0.8)[:, None]


def voice(path, t0, g, rev=0.05):
    x, r = sf.read(path)
    x = resample_poly(x, SR, r)
    i = int(t0 * SR)
    x = hp(x, 85)
    n = min(len(x), len(vox) - i)
    vox[i : i + n] += x[:n, None] * g
    vsend[i : i + n] += x[:n, None] * g * rev
    return i, i + n


def lev(k):
    f = lambda p: (lambda x: np.sqrt((x[np.abs(x) > 0.02] ** 2).mean()))(sf.read(V + p)[0])
    return 1.95 * f("n2.wav") / f(f"n{k}.wav")


V = "voices/"
spans = [
    voice(V + "caller.wav", CALL, 1.75, 0.13),
    voice(V + "n0.wav", HER, 1.7, 0.08),
] + [voice(V + f"n{k}.wav", t0, lev(k), 0.03 if k < 3 else 0.04) for k, t0 in SAY.items()]
vwet = np.stack([fftconvolve(vsend[:, c], ir[:, c])[: len(vsend)] for c in (0, 1)], 1) * 0.6
key = np.zeros(len(bed))
for i, j in spans:
    key[i:j] = 1
k = int(0.09 * SR)
key = np.convolve(key, np.hanning(2 * k) / np.hanning(2 * k).sum(), "same")


def aside(x, deep, mid):
    return (x - bp(x, 280, 5200, 1) * (mid * key)[:, None]) * (1 - deep * key)[:, None]  # step out of the voice's way


bed = aside(bed, 0.38, 0.80)
fx = aside(fx, 0.25, 0.72)
fxg = 1
pts = [
    (0, 0),
    (11.3, 0),
    (15.6, -1),
    (15.95, 0),
    (16.3, -3.5),
    (20.2, -3),
    (21.15, 0),
    (21.7, -4),
    (24.5, -3.5),
    (24.75, -1),
    (26.7, 1),
    (27.1, 0),
    (28.2, -5),
    (28.8, -4.5),
    (31, -4),
    (34.2, -2),
    (35.2, 0.5),
    (36.2, 0),
    (36.6, -2),
    (41.5, -2),
    (42.6, -3.5),
    (45.1, -3),
    (45.25, -0.5),
    (47.1, -2),
    (47.7, 1),
    (48.1, 0),
    (48.5, -5),
    (49.2, -4),
    (49.7, 1.5),
    (52.5, 1),
    (54.2, 1.5),
    (55, -1),
    (55.4, -3),
    (58.7, -3.5),
    (58.8, 1),
    (60, 1),
]  # the arc: quiet, so that loud means something
own_pts = [(0, -2.5), (0.4, -4), (2.6, -3), (2.75, 0), (3.1, -4.5), (3.9, -4), (4.3, 0), (4.9, 1)]
pts = sorted([(film(t), db) for t, db in pts] + [(AGENT + t, db) for t, db in own_pts])
arc = 10 ** (np.interp(np.arange(len(bed)) / SR, *zip(*pts)) / 20)[:, None]
bed = bed * arc
fx = fx * (arc**0.7)
mix = bed * 0.95 + fx * fxg * 0.9 + vox + vwet
mix = mix[:N]
band = lambda x, i, j: 20 * np.log10(np.sqrt((bp(x, 300, 4000)[i:j] ** 2).mean()) + 1e-9)
print(
    "voice over music, dB:",
    [round(float(band(vox, i, j) - band(bed * 0.95 + fx * 0.9 + vwet, i, j)), 1) for i, j in spans],
)
mix = np.tanh(mix * 0.82) / 0.82 * 0.9
f = int(0.9 * SR)
mix[-f:] *= np.linspace(1, 0, f)[:, None] ** 1.5
sf.write("sound.wav", mix, SR)
r = lambda a, b: round(20 * np.log10(np.sqrt((mix[int(film(a) * SR) : int(film(b) * SR)] ** 2).mean()) + 1e-9), 1)
print("peak", round(np.abs(mix).max(), 2))
print(
    {
        k: r(*v)
        for k, v in {
            "call": (0, 3.9),
            "race": (5, 6.1),
            "slam": (6.25, 6.55),
            "silence": (6.88, 6.95),
            "rise": (8.0, 8.6),
            "wave": (8.75, 9.2),
            "after": (9.2, 11.4),
        }.items()
    }
)
