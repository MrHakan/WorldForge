# WorldForge

Grow a world from a single word, watch a thousand years of its history, and change what happened.

**[Open WorldForge](https://mrhakan.github.io/WorldForge/)**. It runs entirely in your browser: no account, no server, nothing sent anywhere.

## What it does

Type a seed. Plates collide, rivers carve the mountains they raise, and peoples settle the valleys. Then history runs: chiefdoms become kingdoms, heirs dispute thrones, faiths split, plagues follow the trade roads, empires outgrow themselves and come apart.

- **Read the map.** Six lenses: realms, land, peoples, faiths, population and trade. Zoom from the whole world to single villages, castles and old battlefields.
- **Drag through time.** The strip along the foot is a *histomap*, after John B. Sparks's wall chart of 1931. Each realm is a band as wide as its share of the world's people.
- **Ask why.** Events remember what caused them. Follow the chain back from a fallen empire to the marriage that began it.
- **Ask what if.** Kill a king in 312, loose a plague, or send a conqueror. A second history grows from that year, and you can compare the two.
- **Follow a story.** Pick up any loose end of any year and play it through. Endings can become history.
- **Go in.** Walk the street plan of any town as it grows and burns and is rebuilt, and meet who lives there. Or go down into the tombs and ruins that history left.
- **Know the people.** Everyone has a face, a life story and a family tree. Every war is told year by year, with a plan of each battle.
- **Make it yours.** Rename anything, keep notes on anything, and save the map, the chronicle or the data.

A link to a world holds only its seed and your changes. Whoever opens it grows the same world again. Names and notes stay with you unless you send a world file.

## Working on it

Needs Node 22.18 or later.

```sh
npm install
npm run dev
```

| Command | Does |
| --- | --- |
| `npm run dev` | Serves the app and reloads on change |
| `npm run check` | Type-checks |
| `npm test` | Tests the world, the simulation, the prose and saving |
| `npm run build` | Type-checks and builds `dist/` |
| `npm run test:browser` | Drives the built app in Chromium |

`npm run test:browser` needs a browser: run `npx playwright install chromium` once, or set `CHROMIUM_PATH` to one you have.

## How it is put together

```
src/util        Exact maths, keyed random numbers, printing inks
src/world       Land: plates, erosion, climate, rivers, provinces
src/lang        Languages and names
src/sim         History, one year at a time
src/chronicle   Reading history back: prose, ages, lives, battles, towns, ruins, quests
src/plans       Drawing towns, ruins, battles, portraits and family trees
src/map         Drawing: WebGL terrain, lettering, lenses
src/ui          The page: reader, histomap, search, dialogs, saving
```

Each folder imports only from those above it.

Three rules hold the rest up:

1. **The same seed gives the same world, in every browser.** Browsers may round `Math.sin` or `Math.exp` differently, and one stray bit is enough to change a millennium. `src/world`, `src/lang` and `src/sim` therefore use only `src/util/dmath.ts`. A test enforces it.
2. **Random draws are keyed, not streamed.** Each decision draws from a generator named after who is deciding and when. An earthquake in one valley cannot reshuffle the dice in another, so two histories differ only where the change has reached.
3. **Events name their causes.** Anything added to the simulation should record an event with `causes`, and `src/chronicle/prose.ts` should be able to say it in a sentence.

Ruins, quests, towns, villages, lives and battles are read out of history and never write to it, so they can be changed freely. Anything they name must use `Language.name`, which does not reserve the name. The small events in `src/sim/life.ts` are part of the record but must not touch the state the simulation runs on.

Changing the simulation changes the worlds that existing links lead to. A test holds a fingerprint of the course of one history so that this never happens by accident, and a second one for what is written down about it.

Merging to `main` publishes the site and, when the version in `package.json` is new, a release with its notes from `CHANGELOG.md`.

## Licence

[GPL-3.0](LICENSE)
