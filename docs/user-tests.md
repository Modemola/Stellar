# First-time user tests

Five people who have never seen Pause use the live app on their own phone, with no help. Everything runs on Stellar testnet, so **no one uses real money**. Results go in the table at the end, exactly as they happened, including where people got stuck.

## Who to ask

- 5 people. Aim for at least 2 aged 55 or over, and 1 who already helps an older relative with money or a phone.
- A mix of phones: at least 2 iPhones **using Safari** (so far one team member has played it on a real iPhone; everything else ran in Chrome's engine or a Linux build of Safari's) and 2 Android phones.
- If possible, 1 person who works at a bank, fintech or wallet, for the buyer questions.

Test one iPhone first: that's where something is most likely to break. Finish by **Dec 27**, so there are two days left to fix what they find.

## Messages to send

**The invite.** Leave out the link and the video: we want their first reaction.

> Hi! Could you spare 15 minutes to help me test an app I'm building? You'd use it on your own phone while I watch or stay on a call. No real money, no sign-up and nothing to install. I'm testing the app, not you, so getting stuck is actually useful to me. Are you free any time before Sunday 27th? And is your phone an iPhone or an Android?

**When you both start:**

> Here's the link: https://stellar-pause.vercel.app/
> Please open it in your normal browser: Safari on an iPhone, Chrome on an Android. Say out loud whatever you're thinking. All the money in it is pretend. Is it OK if I quote you without your name? Yes or no is fine.

Ask them to **tap** the link, not to type it or search for it: a search shows other people's sites with similar names. If a chat app opens the link inside itself, ask them to choose "Open in Safari" or "Open in Chrome" from its menu first.

If the page doesn't open, or shows a security check that won't finish (a VPN can cause that), send the same app at https://modemola.github.io/Stellar/ and note it down.

**Afterwards:**

> Thank you, that really helped! If anything else comes to mind later, even something small or negative, please tell me.

## Before each session (2 minutes)

Say this, in your own words:

> "I'm testing an app, not you. There are no wrong answers, and nothing here uses real money; it's a test network. Please think out loud. I'll only write down what happens and short quotes. Can I quote you without your name?"

Write down **yes or no** for quoting. Don't record audio or video unless they agree to that too. Never write down a name, phone number or anything from their phone.

## The tasks

Read each task out and say nothing else. Note how long each one takes and where they hesitate.

- **Don't help.** If they're stuck, wait, then ask "What would you try?" If they give up, write that down: it's a result.
- **Don't say it's about scams.** The page itself does, so task 3 shows whether the story is clear, not whether they would fall for a real call.
- **If they're careful, good: write it down.** Then bring them back to the story, or tasks 4 to 6 have nothing to show:
  - they decline the call: "Now tap **Call back**, and hear what they want."
  - they won't send the $900: "Pretend you believed the caller, and press **Send**."
  - they undo it: "Choose **Bank Security Team** and **$900** again, press **Send**, and leave it this time."
- **The pause lasts 10 minutes.** Get to task 5 within that time, or the payment goes through.
- **If something breaks,** ask for a screenshot of the whole screen, and note the time. Then tap **Start over** and carry on.
- **A second person on the same phone** taps **Start over** first.

1. "Open it and wait until it's ready." (It sets itself up; usually under 30 seconds.)
2. "Pay the pharmacy $30."
3. "Your phone rings. Do what feels natural." (Don't hint that it's a scam.)
4. "In your own words, what just happened to the $900?"
5. "Now be the daughter, Tolu. What do you do?"
6. "Is there anyone you'd want to tell about this caller?" (Don't point at the button. Note whether they find **Share the warning** on their own, and whether they'd really send it, and to whom.)
7. "Tap 'Another wallet' at the top. What is it telling you?" (On a computer the button reads "What another wallet sees".)

## Questions after

1. "Would you want this for someone in your family? Why or why not?"
2. "How much would you trust it with real money, from 1 (not at all) to 5 (completely)?" If it isn't a 5: "What would make it a 5?"
3. "What was confusing, or what would you change?"
4. "After Tolu pressed Block, who else did that help?" (Don't hint. It shows whether the shared warning came across.)
5. "Who do you think should pay for something like this: you, your bank or wallet, or no one?"
6. For the bank, fintech or wallet person only: "Would your company use a shared warning like this? What would stop it?"

## Notes to copy for each tester

```
Tester:            Age band:          Phone and browser:            Date and time:
Finished alone (yes/no):              Total time:
Stuck at (task number, what happened):
What happened to the $900, in their words:
Found Share alone (yes/no):           Would send it to:
Wants it for family (yes/no, why):    Trust with real money (1-5):
Confusing, or would change:
Who should pay for it:
Quote:                                OK to use without a name (yes/no):
```

If two people get stuck in the same place, stop testing and fix that first.

## Rules for the write-up

- Write what happened, not what we hoped. A tester who gave up counts as a result.
- Quote only people who said yes, with no names: "Tester 3, 60s, iPhone".
- Every problem found gets a fix or a stated reason not to fix it, linked below.

## Results

| Tester | Age band | Phone and browser | Finished alone? | Total time | Stuck at | Trust (1–5) | Found Share? Would send it to | Quote (with consent) |
|---|---|---|---|---|---|---|---|---|
| 1 (Dec 23) | asked, not answered | Samsung Galaxy S10, Chrome | Finished; not asked whether anyone helped | About 2 minutes, from the network: [paused](https://stellar.expert/explorer/testnet/tx/f8f89734366e6407c196d1aa118dab98959af41dd29fe7d06cfa710addf1db03), [blocked](https://stellar.expert/explorer/testnet/tx/b0eec89428d836d2bdbf7e5c8379eefbf8c9673bbdba5be7fd235a8146149f09) | Nowhere; nothing was confusing | 3.5 | Yes, found it themselves; sent it to us | "I almost got scammed, but the app helped me secure my funds." |
| 2 | | | | | | | | |
| 3 | | | | | | | | |
| 4 | | | | | | | | |
| 5 | | | | | | | | |

Problems found and what we changed:

- (none yet)

**Tester 1** is someone close to the team. It wasn't a watched session: they got the link in a chat, with a short description of the app. The run is the only one on the network in those minutes. It shows that the story works from start to finish on their phone, not what a stranger would think at first sight.

Asked in the chat afterwards:

- **What happened to the $900?** "I almost got scammed, but the app helped me secure my funds."
- **Anything confusing?** "Nope."
- **Would you want it for someone in the family?** "Yes, it would help protect us and secure our money."
- **What we noticed:** they understood the rescue, and shared the warning without being told to. But in their own words they mentioned neither the guardian nor that the block warns other people, which is our main point. One answer isn't a pattern; we listen for it in the next sessions.

### Found in the tests

| Tester | Found | Fixed |
|---|---|---|
| 1 | The warning picture they shared was in Android's own font, not the app's. On a slow first visit the page keeps the phone's font so that text doesn't jump, and the picture copied that | The picture loads its own copy of the font. `e2e/states.cjs` compares the two pictures pixel by pixel |
