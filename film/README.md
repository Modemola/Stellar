# The film

How the demo film is made. None of this is part of the app: it needs no build, no tests depend on it, and it can be deleted without breaking anything. What the film shows, and the proof that the app in it is real, is in [docs/video.md](../docs/video.md).

| File | What it is |
|---|---|
| `film.js` | the opening, 0–12 s, and the loop that draws one frame |
| `scenes.js` | everything after it: the name, a normal day, inside the contract, hard to fake, the share, another wallet, the agent, the end |
| `kit.js` | building blocks: time, solid letters, phones, wallets |
| `look.js` | light, shadow, motion blur, focus: one shader for every solid thing |
| `record.cjs` | plays the real app on testnet and records what the phones show |
| `sound.py`, `voices.py` | the music, the effects and the two voices |
| `draw.cjs`, `card.cjs`, `master.sh` | the steps below |

Everything on screen is a function of the second it is on screen, so any frame can be drawn on its own. Twice the picture slows down so the voice can finish, and once it holds still while the agent has its five seconds (`WAITS` in `kit.js`). The phones show recorded pictures of the real app; nothing on their screens is drawn here.

## Make it again

Needs Node, Python 3, ffmpeg and Playwright (`npm i -g playwright`). About an hour on four cores; no graphics card needed.

```sh
cd apps/family && npm ci && npm run build && npm run preview    # leave it running
node film/record.cjs film/footage                               # plays and records the story on testnet

cd film && npm ci --ignore-scripts
(cd ../apps/family && npx vite --port 5202) &                   # for the next line only
node card.cjs                                                   # the shared picture, drawn by the app
node draw.cjs still 6.3 24 57                                   # a quick look: pictures in out/
node draw.cjs film                                              # every frame, then picture.mp4

pip install -r requirements.txt && python voices.py && python sound.py
./master.sh                                                     # writes pause.mp4
```

## What it uses

- 3D drawing: [three.js](https://threejs.org) and [opentype.js](https://opentype.js.org) (MIT). Font: Schibsted Grotesk (SIL Open Font License), the app's own.
- Voices: spoken by a computer, [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) (Apache-2.0), with the voices `af_heart` and `am_michael`. No real person was recorded or imitated.
- Music and effects: ours, computed in `sound.py`. No samples, no stock footage.
