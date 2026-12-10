# Gloop's voice: the buttons that hand work to the AI

The user: "We are starting to have many variants, and I don't think we should say Claude. Gloop should represent the AI in
Workbench. I want this to be really creative and super goofy. Really commit to whatever is chosen, and I want it to be funny.
The idea of letting an AI handle the entire problem outright is quite hilarious." With emojis. Their own spitball: "💪<Gloop>" for when
he tackles something enthusiastically.

Gloop is Workbench's green blob (web/gloop.js): moods, idle acts, boings when poked, dozes off, holds his breath until he
bursts into a rainbow. He's called "he". Until now he was only a face; now he has a job and a mouth.

## The joke, in the user's words (this wins over everything below)

"I did the emojis because they seem like an actual arm coming out of Gloop. And it has no text in my idea, an image of Gloop with
a muscle arm coming out of him. That was the joke. Same with 'Let Claude handle this one ✋'. It's supposed to be funny."

So: **the emoji is his limb.** 💪 isn't decoration beside a label; it's a big human arm growing out of a small green blob. The
button is the picture: Gloop with that arm, and no words on it. ✋ is his raised hand: "I'll take this one". The humour is
physical and deadpan: a blob with no body has, for this job, exactly the arm it takes.

## The problem to solve

The mockups have about a dozen wordings ("Handle it, Claude", "Improve it, Claude", "Draft it", "Hand it over", "Commit sensibly and push,
Claude", "Explain it, Claude"…), and the app has more ("Ask Claude why this failed", "Resolve with Claude", "Draft with Claude", "Hand back
to Claude"). Someone has to know what each one will do.

## What has to hold, however silly it gets

1. **Few kinds, always the same.** What he does comes down to five jobs, each with its own emoji and wording, used everywhere:
   take the whole ticket · fix a problem · write a draft you read first · look and explain, changing nothing · commit and push.
2. **The joke never hides the facts.** Which of the five it is must be clear from the button, and one plain line (under a big
   button, on hover and focus for a small one) says exactly what will happen. What goes public says so in plain words.
3. **The button is him.** His real face is in it, alive, and reacts to hover and press.
4. **Funny the hundredth time.** Labels stay put, so they can be found without reading. Variety goes into what he says after the
   press, while working, when done, when stuck, when he asks something.
5. **Serious moments stay serious:** errors, losing work, merging, anything colleagues read. Nothing he writes into commits,
   tickets, merge requests or code has his voice, his name, an emoji or any mention of AI.
6. Model names stay where they're facts (Settings, usage). "Claude" goes from everything else the user reads.

## How that works with "few kinds" and "never hide the facts"

- Five jobs, five limbs, always the same one: that's how a wordless button is learned. To start from: ✋ take the whole ticket ·
  💪 fix a problem · ✍️ write a draft · a looking or pointing one for explaining · a pushing or throwing one for commit and push.
- What a press does is said beside the button, not on it: by the thing it sits next to ("Pipeline failed at build"), and by a plain
  line on hover and focus. The screen reader hears that line. The one big hand-over may have words around him, as today's
  "Let Claude handle this one ✋" does.
- Committing and pushing is public, so it keeps plain words beside him.
- "Gloop" as a verb on labels was a misunderstanding. Dropped.

## Settled (2026-12-10)

- The five arms are ✋ whole ticket, 💪 fix, ✍️ draft, 🔍 look and explain, 🫸 commit and push (`gloop.html`).
- Open hands are at his sides, slightly overlapping his body and in front of it, with a soft shadow, thumbs inwards. Never growing from
  the top of his head.
- Commit and push is the only one that keeps its words.
- **Buttons only** (the user: "I only wanted the buttons to show a cool emoji, the loading part of the normal chats is a no, too
  invasive"). No arms or acting in the chat, its loading state, the ticket list, the top bar or notifications, no spoken lines, and no
  page-wide rename of Claude. This wins over everything above.
- The new chat screen keeps its earlier layout; Gloop there only gains his ✋. He isn't a button. Two one-line buttons, and no explaining
  text: the user knows what it does ("a lot of the text can go, it's getting busy"). Details are on hover.
