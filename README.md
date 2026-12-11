# Unlimited Krillion

A rare-answer trivia game that runs in any browser. Each prompt names a category ("Name a river"). Type **one** answer before the timer runs out. Any correct answer scores, but the **rarer** it is, the **deeper** you dive.

Plain HTML, CSS and JavaScript. No build step, no dependencies, works offline once loaded, and installs to an iPhone or Android home screen.

> Fan-made and unofficial. All prompts, answer lists and scoring here are original. This project is not affiliated with any other game.

## How it plays

| Mode | What it is |
| --- | --- |
| **Quick Dive** | 7 prompts, 25 seconds each (15 or 40 in Settings). A perfect run reaches 7,000 m. |
| **Endless Descent** | Three oxygen tanks. A miss costs one. The clock gets tighter the deeper you go. |
| **Chill Mode** | 7 prompts, no timer. Good for learning the rare answers. |

Every answer lands in one of six depth tiers. Each point is 10 metres.

| Tier | Points | Depth |
| --- | ---: | ---: |
| Surface | 10 | 100 m |
| Shallows | 25 | 250 m |
| Reef | 45 | 450 m |
| Twilight | 65 | 650 m |
| Abyss | 85 | 850 m |
| The Trench | 100 | 1,000 m |

Wrong or unknown answers score 0. Spelling is forgiving (typos, plurals, spacing, and common alternative names all work).

**Dive codes.** Every Quick Dive has a code like `K7M2QX`. Anyone who plays the same code gets the same seven prompts. Tap the code in the game to copy a link, or use **Today's dive** for a code shared by everyone playing that day. Opening a link ending in `#CODE` starts that dive straight away.

After each answer you see where it ranked, and every accepted answer for the rarer tiers, so you learn as you play.

## Publish it (GitHub Pages)

1. Open the repository on GitHub, then **Settings → Pages**.
2. Under **Build and deployment**, set **Source** to *Deploy from a branch*.
3. Pick branch `main` and folder `/ (root)`, then **Save**.
4. After a minute your game is live at `https://<your-username>.github.io/krillionunlimited/`.

**On iPhone:** open the link in Safari, tap Share, then **Add to Home Screen**.

## Run it locally

```sh
python3 -m http.server 8000
# then open http://localhost:8000
```

(Opening `index.html` directly also works, but the offline cache only registers over http/https.)

## Add or fix prompts

Prompts live in `js/data-*.js`. Each one is a single call:

```js
Q('Geography', 'Name a river', [
  'Nile, Amazon, Thames, Mississippi',      // 1 Surface    (10)  the obvious answers
  'Danube, Rhine, Ganges',                  // 2 Shallows   (25)
  'Mekong, Zambezi, Yellow River/Huang He', // 3 Reef       (45)  "/" separates aliases
  'Irrawaddy, Brahmaputra',                 // 4 Twilight   (65)
  'Parana, Sepik',                          // 5 Abyss      (85)
  'Kasai'                                   // 6 The Trench (100) keep this tier small
]);
```

- Items in a tier are separated by commas. Aliases for the same answer are separated by `/`; the first is the display name.
- Case, accents, punctuation, a leading "the/a/an", plurals, and small typos are handled automatically, so you don't need to list them.
- Put the answer in the tier that matches how many people would think of it.

If a correct answer isn't recognised in play, it is saved on your device. **Settings → Copy list** gives you every unrecognised answer to add.

Then check your changes:

```sh
npm test            # data integrity + matching + engine (Node, no dependencies)
```

The test suite rejects duplicate answers within a prompt, empty tiers, an over-full top tier, and stray punctuation.

An optional browser test drives a full playthrough of all three modes and the dialogs (needs [Playwright](https://playwright.dev)):

```sh
python3 -m http.server 8765 &
npm run test:e2e
```

## Project layout

```
index.html            page shell and dialogs
css/style.css         theme, ocean colours, layout
js/engine.js          matching, scoring, seeded dive codes (pure logic, unit tested)
js/app.js             game controller and UI
js/bank.js            prompt registry
js/data-*.js          the prompts
sw.js, manifest.*     offline support and home-screen install
test/                 node tests and the browser test
```
