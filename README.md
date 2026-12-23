# Sticker maker

Turns photos, GIFs and videos into WhatsApp and iMessage stickers, right on your phone. Nothing is uploaded.

## Run it on a computer

```bash
npm start
```

Then open http://localhost:8000. Opening `index.html` directly won't work, because browsers block parts of a page loaded that way.

## Check it

```bash
npm test
```

The full runs in a real browser need Playwright and ffmpeg: `node test/browser.cjs` and `node test/computer-and-app.cjs`.

## Put it online

It lives at https://sticker-maker-liard.vercel.app. `build.sh` is what Vercel runs. After changing the site, refresh `sources.sha1` (it lists each file's fingerprint, so a damaged upload is refused) and deploy again.

## The iPhone app

`ios/` holds a small app that shows these same screens and adds WhatsApp, Photos and iMessage buttons. On GitHub, `.github/workflows/iphone-app.yml` builds `StickerMaker.ipa` on a Mac. Install that file with AltStore or Sideloadly. With a free Apple ID it has to be renewed every 7 days.

The design is in `docs/`. Other people's code is in `vendor/`, with its licences.
