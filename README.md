# Sticker maker

Turns photos, GIFs and videos into WhatsApp and iMessage stickers, right on your phone. Nothing is uploaded, unless you press **Send to phone** on a computer.

## Run it on a computer

```bash
npm start
```

Then open http://localhost:8000. Opening `index.html` directly won't work, because browsers block parts of a page loaded that way.

## Check it

```bash
npm test
```

The full runs in a real browser need Playwright and ffmpeg: `node test/browser.cjs`, `node test/computer-and-app.cjs`, `node test/app-packs.cjs` and, after `npm install`, `node test/send-to-phone.cjs`.

## Put it online

It lives at https://sticker-maker-liard.vercel.app. `build.sh` is what Vercel runs. After changing the site, refresh `sources.sha1` (it lists each file's fingerprint, so a damaged upload is refused) and deploy again.

## Send to phone

On a computer, **Send to phone** shows a QR code. The packs are scrambled in the browser, stored in Vercel Blob by `api/share.js`, and deleted within two days. The key is only in the QR code. The phone opens this site, which hands each pack to the Sticker Maker app through the share menu. It needs the online version: `npm start` has no storage.

## The iPhone app

`ios/` holds a small app that shows these same screens and adds WhatsApp, Photos and iMessage buttons, sounds for WhatsApp stickers, and a shelf of saved packs (**My packs**). On GitHub, `.github/workflows/iphone-app.yml` builds `StickerMaker.ipa` on a Mac. Install that file with AltStore or Sideloadly. With a free Apple ID it has to be renewed every 7 days.

The design is in `docs/`. Other people's code is in `vendor/`, with its licences.
