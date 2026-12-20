# Pause: feel prototype

A one-file, in-browser prototype for *feeling* the product before we build it on-chain. Everything is simulated; no blockchain calls.

**Try:** open `index.html` (or serve the folder: `python3 -m http.server -d prototype 8765`). Press **Play the whole story**, or do it by hand: Mum's phone rings ("Bank Security Team") → **Answer** and read the scammer's script → **Hang up** (his "safe account" and $900 are filled in) → Send → the payment pauses → on Tolu's phone, **Block it** → the money flies back and the scam radar counts one more family.

Tolu's phone shows a "Mum is protected" summary and a **scam radar**: accounts other families blocked this week, which updates live when Tolu blocks.

## Graphics levels (same logic, for fair measurement)
Add `#g1` … `#g4` to the URL.
- **g1** plain, functional
- **g2** polished static visuals (type, colour, device frames)
- **g3** g2 + motion (notification slide, freeze-in hold card, countdown ring, coin flight, balance roll)
- **g4** (default) g3 + no-jank fixes + finishing touches (receipt cards instead of disappearing cards, shield stamp, "flagged for N families" chip, backdrop; no device frame on phones)

## Performance (v2: with the scam call, summary and radar)

Scenario now: answer call → captions → hang up → send → block. Medians of 9 runs, 4× slowed CPU.

| Run | Frame p95 (ms) | Worst frame (ms) | Dropped frames | Longest stall (ms) | Tap→screen p50 / worst (ms) | Layout jumps (CLS) |
|---|---|---|---|---|---|---|
| desktop g1 | 16.7 | 33.3 | 0.15% | 0 | 24.1 / 29.2 | 0 |
| **desktop g4** | 16.8 | 33.4 | 0.26% | 0 | 24.9 / 32.5 | **0** |
| phone g1 | 16.7 | 33.4 | 0.14% | 0 | 23.5 / 26.5 | 0 |
| **phone g4** | 16.8 | 33.4 | 0.25% | 0 | 23.6 / 39.1 | **0** |

v2 fixes, each measured:
- The new content first brought back layout jumps on **every** level (0.02–0.08), plain included: call captions pushed earlier lines up as each appeared. Fixed by placing all lines up front, hidden, and revealing them in place → 0.
- Send started six things in one frame (lists, hold card, guardian alert, balance roll, coin, notifications); g4's worst frame was 50 ms. Spread over three frames → worst frame 33 ms, worst tap 56 → 33 ms (desktop).
- Remaining gap: g4 misses about one more single frame per ~14 s story than plain (0.25% vs 0.15%). Single 33 ms frames are below what people notice; plain has them too.

## Performance (v1: original scenario)
`prototype/perf/measure.mjs` runs the scam scenario with Playwright on a **4× slowed CPU** (mid-range phone), desktop 1280×800 and phone 390×844, **7 runs each, medians**:

```
python3 -m http.server -d prototype 8765 &
RUNS=7 NODE_PATH=$(npm root -g) node prototype/perf/measure.mjs http://127.0.0.1:8765/index.html 1,2,3,4
```

| Run | Frame p95 (ms) | Worst frame (ms) | Dropped frames | Longest stall (ms) | Tap→screen p50 / worst (ms) | Layout jumps (CLS) |
|---|---|---|---|---|---|---|
| desktop g1 | 16.7 | 33.3 | 0.34% | 0 | 24.2 / 24.9 | 0 |
| desktop g2 | 16.7 | 16.8 | 0% | 0 | 25.0 / 26.9 | 0 |
| desktop g3 | 16.7 | 33.4 | 0.34% | 0 | 24.2 / 39.8 | 0.04 |
| **desktop g4** | 16.8 | 33.4 | 0.68% | 0 | 25.2 / 38.5 | **0** |
| phone g1 | 16.7 | 16.8 | 0% | 0 | 25.2 / 26.7 | 0 |
| phone g2 | 16.7 | 16.8 | 0% | 0 | 25.0 / 26.4 | 0 |
| phone g3 | 16.7 | 33.3 | 0.29% | 0 | 25.0 / 26.3 | 0.02 |
| **phone g4** | 16.8 | 33.4 | 0.29% | 0 | 25.0 / 39.9 | **0** |

*g4 rows are from the final version; across repeated 7-run batches, g4 varied between 0% and 0.68% dropped (0–2 single missed frames per ~300), the same noise band as g1.*

What we learned:
- **Polish (g2) was free.** No measurable cost.
- **Motion (g3) added a layout jump** (the hold card vanished and content jumped up) and, in some runs, a ~57 ms main-thread stall on Send (full re-render, then a forced layout to measure the coin's path).
- **First g4 attempt made desktop worse** (frames up to 133 ms) because `contain: paint` on each phone forced its large soft shadow to repaint whenever anything inside changed. Measured A/B: removing paint containment and keeping `contain: layout` fixed it.
- **Final g4:** most graphics, no layout jumps, no stalls, taps as fast as the plain version (~25 ms on a 4× slower CPU; the floor is ~1.5 frames).

Rules the graphics follow: animate only `transform` and `opacity`; no animated filters or blurs; update only the parts of the page that changed; read layout before writing the DOM; all motion off under `prefers-reduced-motion`.
