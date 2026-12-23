<div align="center">

<img src="art/cat.svg" width="120" alt="A ginger cat in sunglasses">

# Meowstamp

**Turn your photos, GIFs and videos into WhatsApp and iMessage stickers.**

[Try it in your browser](https://sticker-maker-liard.vercel.app)

<table>
<tr>
<td><img src="docs/screens/home.webp" width="200" alt="First page, with a sheet of stickers"></td>
<td><img src="docs/screens/pack.webp" width="200" alt="A sticker pack with four stickers"></td>
<td><img src="docs/screens/save.webp" width="200" alt="The Save button split into Photos and iMessage"></td>
<td><img src="docs/screens/packs.webp" width="200" alt="Saved packs, shown as cats with stickers peeking out"></td>
</tr>
<tr align="center">
<td>Add pictures</td>
<td>Make a pack</td>
<td>Save it</td>
<td>Come back to it</td>
</tr>
</table>

</div>

## What it does

- Takes photos, GIFs and videos, one at a time or many at once
- Crops with a pinch and turns with a twist
- Makes files that fit WhatsApp's size limits
- Keeps your pictures on your device, unless you press **Send to phone** on a computer

| | Website | iPhone app |
|---|:---:|:---:|
| Save to Photos | ✓ | ✓ |
| WhatsApp packs | through a sticker app | ✓ |
| iMessage stickers | by hand, from Photos | ✓ |
| Stickers with sound, in WhatsApp | | ✓ |
| Many saved packs | | ✓ |
| Send to phone with a QR code | on a computer | |

## Get the iPhone app

1. Sign in to GitHub and open the newest finished build under [Actions](https://github.com/PikachuUsedSurf/whatsapp-sticker-maker/actions/workflows/iphone-app.yml).
2. Download **Meowstamp** under Artifacts and unzip it to get `Meowstamp.ipa`.
3. Install it with AltStore or Sideloadly. It needs iOS 16 or newer.

With a free Apple ID you have to renew it every 7 days. Packs are stored only on your phone, so deleting the app deletes them. Sounds need WhatsApp 2.26.48.23 or newer.

## For developers

It is plain HTML, CSS and JavaScript, with no framework. `ios/` is a small app that shows the same screens and connects them to WhatsApp, Photos and iMessage.

Run it, then open http://localhost:8000. Opening `index.html` directly won't work, because browsers block parts of a page loaded that way.

```bash
npm start
```

Check the rules:

```bash
npm test
```

The full runs in a real browser need Playwright and ffmpeg: `node test/browser.cjs`, `node test/computer-and-app.cjs`, `node test/app-packs.cjs`, `node test/swipe.cjs` and, after `npm install`, `node test/send-to-phone.cjs`.

**Putting it online:** `build.sh` is what Vercel runs. After changing the site, refresh `sources.sha1` (it lists each file's fingerprint, so a damaged upload is refused) and deploy again.

**Send to phone:** the packs are scrambled in the browser, stored in Vercel Blob by `api/share.js`, and deleted within two days. The key is only in the QR code. The phone opens this site, which hands each pack to the Sticker Maker app through the share menu. It needs the online version: `npm start` has no storage.

**The iPhone app:** `.github/workflows/iphone-app.yml` builds it on a Mac after every push.

The design is in `docs/`. Other people's code is in `vendor/`, with its licences.
