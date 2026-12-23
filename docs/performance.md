# Performance

**The build that is live after the Dec 22 audit** starts about three times lighter than the one before it. Side by side on the same machine, CPU throttled 4× to phone speed: longest task at start-up 286 → 87 ms, page blocked 263 → 113 ms, first live answer 1,175 → 938 ms; in the whole story on a phone, longest task 262 → 82 ms, taps paint in 19–56 ms (18–52 before), frames over 33 ms 0.49% (0.44% before), layout shift 0. What changed and how it was measured: [audit report](audit-report.md#4-before-and-after).

Below is the history. The table is the Dec 21 build; each later build was measured against the one before it, in the notes under the table.

Measured with Playwright through the whole story on testnet, CPU throttled 4× to phone speed. Single runs vary a lot (testnet replies land at different moments), so these are medians of several runs, alternating with the previous build to compare fairly (`PERF=1 node e2e/story.cjs`):

| | Phone 390×844 (3 runs) | Desktop 1280×900 (3 runs) |
|---|---|---|
| Frames over 33 ms | 0.29% (previous build 0.21%) | 0.29% (previous build 0.26%) |
| Tap to next paint (incl. Share) | 17–37 ms | 17–39 ms |
| Layout shift (CLS) | 0.000 | 0.000 |
| Long tasks | ~250 ms SDK start-up at page load (before any input) | same |

The security build (Dec 21: pinned contract code, pre-signing checks, CSP, frame guard) was measured against the build before it: on the phone it drops fewer slow frames (1–3 per run against 3–5), on desktop about one more (6 against 4–5, out of roughly 2,300). Both differences are within the run-to-run spread; checking the contract code's hash costs nothing visible, because it happens once per contract at start-up. Both builds show rare taps of ~100 ms when a tap lands while the Stellar SDK is decoding a reply. Each animation was also measured on its own, with no testnet, 5 times each at 4× CPU: the network ping, the warning wave, the pause card and the coin each drop **0 frames**. All motion uses transform and opacity only, and nothing animates while idle. The frosted phone tabs were measured too: scrolling under them at 4× CPU, 6 runs with the blur and 6 without, missed 0 frames either way (the blur is drawn by the compositor, which this test only partly sees, so it is kept to that one bar).

The share build (Dec 21) costs one or two more slow frames per phone run than the build before it (table above): the warning picture is drawn once, in idle time after the block (19–43 ms at 4× CPU), so the Share tap itself paints in 22–36 ms.

The passkey and agent build (Dec 21) was measured the same way against the build before it: phone medians 0.17% against 0.17%, desktop about 0.39% against 0.35% over 6 runs each, inside the previous build's own spread (0.26–0.69%). The passkey code loads only when someone chooses it.

The live firewall card on the set-up screen (Dec 21) was measured the same way: phone frames 0.17% against 0.18% for the build before it (median of 3 alternating runs), desktop 0.26% against 0.27%, taps 16–38 ms on both, layout shift 0.000 at 320, 390, 768 and 1280 px. Its one cost is about 20 ms more in the start-up task at page load, before any input.

The own-wallet build (Dec 22) was measured the same way on the phone, 3 alternating runs each: slow frames 0.62% against 0.61% for the build before it (medians), taps 17–50 ms against 17–52 ms, layout shift 0.000 on both. Both builds measured slower that day than in the table above, so compare the pairs, not the days. The main script grew from 39.6 to 42.0 KB; the extension wallet's 10.9 KB library loads only when someone chooses it.

The accessibility and error-state build (Dec 22) was measured the same way, 3 alternating runs each on phone and desktop. The test machine was slower that day, for both builds. Slow frames, medians: phone 1.06% against 0.75% for the build before it, desktop 1.55% against 1.48%; two more phone pairs with each long task timed gave 0.86% and 0.70% against 0.71% and 0.72%. Those showed the same long tasks at the same story moments in both builds, plus one or two of about 50 ms during the set-up wait, before the first tap. Taps: median 44 ms against 35 ms on the phone, 47 ms against 48 ms on desktop, none over 96 ms. One phone run of the new build had a layout shift (0.086), most likely the "Loading" card showing for a moment when a testnet node was a ledger behind; set-up now waits for the account, and six more phone runs had none.

Each testnet transaction takes 3–6 s to reach a ledger. The app shows Ada's own actions at once and confirms them when the ledger closes. Each confirmed step links to the explorer. The app checks for the result every second (the SDK's default checks back at 1, 2.5, 4.75 and 8.1 s, so a payment that landed at 5 s showed at 8). Each transaction also declares a small resource margin (+1 KB written, +10% CPU, paid for in its fee): without it, about half of the test payments were rejected with "byte-write resources exceeds amount specified" and had to be sent twice. With both, 6 of 6 test payments confirmed on the first try in 4.9–6.4 s, where about half had needed two rounds and around 11 s.

Browsers: the build targets Safari/iOS 15.4+, Chrome 100+ and Firefox 100+. Newer CSS (`light-dark()`, `color-mix()`) is lowered at build time by Lightning CSS, with plain fallbacks where it can't be, and switching that on changed no computed colour, size or spacing on any of the 792 elements checked on both pages (light and dark, phone and desktop). Tested in Chromium only: Safari is checked by build targets, not by running it.

The app has also been run end to end with Playwright's Pixel 7, Galaxy S9+, iPhone SE and iPhone 14 Pro Max profiles (screen size, pixel density, touch taps; Chromium engine, not Safari): `DEVICE="Pixel 7" node e2e/story.cjs`. The whole story also passes in WebKit, the engine Safari is built on, at iPhone SE, iPhone, iPhone Pro Max and desktop size (`node e2e/webkit.cjs 390 844`; a Linux build, so not timed). It has been played once on a real iPhone (Dec 23), not timed there.
