# The video

**[Watch it](https://modemola.github.io/Stellar/pause.mp4)** (57 seconds, no sound yet: the captions tell the story). The file is [`apps/family/public/pause.mp4`](../apps/family/public/pause.mp4).

The story is made up, the app is real. It is filmed from the app playing on Stellar testnet: [the $900 that paused](https://stellar.expert/explorer/testnet/tx/e0c3571e866cdeb41a2f6b373b8aaf1b5ffe425bfa7bec573347774bafb86652) and [the block that sent it back](https://stellar.expert/explorer/testnet/tx/6b9d8395712fbc6f4d2696ca2357024e8c704cf032b7cf19902d21bbf0676c15) are the ones on screen. Only waiting time is cut. The film says so itself, and that most of the families counted are our own test runs.

## How it opens

No logo and no introduction: the first picture is the call, already running.

| Time | On screen | Caption |
|---|---|---|
| 0:00–0:04 | The scam call | "Do it now, while I'm on the line. And don't tell your family." |
| 0:04–0:05.5 | Close on the button: **Send $900** is pressed | none: the tap says it |
| 0:05.5–0:07.5 | **PAUSED · DANGER**, counting down | $900. Paused. |
| 0:07.5–0:10 | Tolu taps **Block it**; the dark turns to light | Her daughter blocks it. Every wallet that checks is warned. |

The name comes only then, and after it how it works: an everyday payment, the question to the contract, why a warning is hard to fake, the shared link, a different wallet, and where to try it.

## The two voices (still to record)

Two people, neither of them a computer's voice. The caller must sound helpful, not evil: that's why it works. A phone recording in a quiet room is enough; leave the pauses in.

| Start | Who | Says |
|---|---|---|
| 0:00 | Caller, calm and quick | "Do it now, while I'm on the line. And don't tell your family." Stops at 0:04, when the button is pressed. |
| 0:05.5 | Narrator | "Her money didn't leave." |
| 0:08.5 | Narrator | "One tap warns every wallet that checks." |
| 0:11 | Narrator | "This is Pause. Stop a scammer once, warn every wallet that checks." |
| 0:15.5 | Narrator | "Everyday payments go straight through. Families already pay this pharmacy." |
| 0:21 | Narrator | "Before money moves, the app asks a shared contract on Stellar. Here, it answers: danger." |
| 0:28.5 | Narrator | "A warning is hard to fake. Only a real payment counts, blocked by a family with money at stake." |
| 0:36 | Narrator | "Tolu shares the warning. The link asks the network, not the person who sent it." |
| 0:43 | Narrator | "A different wallet asks too. The pharmacy: clear. The scammer: danger." |
| 0:51.5 | Narrator | "Play it yourself, in about a minute. No wallet. No sign-up." |

"That checks" stays in, in the voice and in the captions: without it the sentence isn't true. With the recording as `voices.m4a`:

```sh
ffmpeg -i apps/family/public/pause.mp4 -i voices.m4a -c:v copy -c:a aac pause-with-voices.mp4
```

## Make it again

```sh
cd apps/family && npm ci && npm run build && npm run preview    # leave it running
node video/record.cjs /tmp/film                                 # plays and films the story on testnet
node video/render.cjs /tmp/film                                 # writes /tmp/film/pause.mp4 (needs ffmpeg)
```

Both need Playwright, like the [end-to-end tests](running.md). Captions, cuts and cameras are in [`video/stage.html`](../apps/family/video/stage.html).
