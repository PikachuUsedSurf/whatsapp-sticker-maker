# Sticker website: build plan

**Goal:** build stage 1 of `docs/2026-12-23-sticker-maker-design.md` in look A, Peel sheet.
**Shape:** plain HTML, CSS and JavaScript modules with no build step. Conversion runs in a worker so the screen stays smooth.

| File | Job |
|---|---|
| `rules.js` | Pure maths and rules: crop, size limits, pack splitting, file names |
| `media.js` | Opens photos, GIFs and videos, and reads their frames |
| `worker.js` | Makes WebP and GIF files that fit the size limits |
| `app.js`, `index.html`, `style.css` | The three screens, saving and sharing |
| `store.js` | Remembers the pack on the phone |

## Steps
- [x] Rules, with tests (`node --test`)
- [x] Media and conversion
- [x] Screens, sharing and memory
- [x] Full run in a phone-sized browser, checking the finished files

## Likely trouble, each covered by a test
1. An unreadable file in a batch: named and skipped, and the rest continue.
2. A GIF with one frame: treated as still.
3. A very busy video: still ends up under 500 KB.
4. A pack with too few moving stickers: says how many more, and the still pack works.
5. The page reloads mid-pack: everything comes back.
