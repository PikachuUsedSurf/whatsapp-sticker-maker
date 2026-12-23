# Sticker maker: design for stage 1 (the website)

Status: approved, look A (Peel sheet). Stage 1 is built. GIFs start with their whole length (up to 10 seconds) selected, because cutting them breaks the loop.

## What it's for

A simple, playful website, used mainly on an iPhone. You turn pictures, GIFs and videos into stickers for WhatsApp and iMessage, one at a time or in bulk. My reading is that it's for fun stickers with friends.

It works if you can go from photos to a sticker in a chat without reading instructions.

## How you use it

    1. ADD                  2. CROP                 3. YOUR PACK
    +------------------+    +------------------+    +------------------+
    |  Make stickers   |    |  2 of 8          |    |  Beach trip   /  |
    |                  |    |  +------------+  |    |  [o] [o] [o]     |
    |    ( stack of    |    |  |            |  |    |  [o] [o] [+]     |
    |      stickers )  |    |  |  drag and  |  |    |                  |
    |                  |    |  |   pinch    |  |    |  5 still 3 moving|
    |                  |    |  +------------+  |    |                  |
    |                  |    |  zoom ----o----  |    | [Save to Photos] |
    | [ Add pictures ] |    |  clip [==---]    |    | [WhatsApp pack ] |
    +------------------+    |  [Skip]  [Next]  |    +------------------+
                            +------------------+

1. **Add.** One button opens the iPhone's own picker for one or many files. You can add more at any time. On a computer you can also drag files in.
2. **Crop.** Each file appears in a square. Drag to move it, and pinch or use the slider to zoom. Zooming out leaves the edges see-through. Videos and GIFs also get a control for start and length. "Skip" keeps the automatic centred crop, so bulk uploads are quick.
3. **Your pack.** All stickers in a grid. Tap one to crop it again or remove it. Name the pack, then choose how to finish:
   - **Save to Photos:** opens the iPhone share sheet with the whole batch. A short animated guide then shows the "hold the picture, Add Sticker" step.
   - **WhatsApp pack:** makes a `.wastickers` file to open in a free sticker app. A mixed pack becomes two files, one still and one moving.

## Rules

| Rule | Value |
|---|---|
| Sticker size | 512 x 512 pixels |
| File limit | 100 KB still, 500 KB moving. The site lowers quality, then frames per second, until it fits |
| Moving sticker length | Up to 10 seconds, starting at 3 **(my call: short clips look better at this size)** |
| WhatsApp pack | 3 to 30 stickers. Outside that, the button says what to change. Save to Photos works with any number |
| Saved to Photos as | PNG for still, GIF for moving **(my call)** |

- **Privacy:** everything happens on your phone. Files are never sent to a server.
- **Not losing work (my call):** iPhones often reload a page after you switch apps, and finishing requires switching apps. The pack is therefore remembered on your phone until you clear it.
- **Problems:** an unreadable file is named and skipped, and the rest of the batch continues.

## Look and motion (my call)

- Stickers should feel like real ones: a white cut-out edge in the app's display, a slight tilt, and a peel when picked up.
- Uploads drop in one after another, a finished crop slaps onto the pack, and removing one peels it off.
- Big buttons within thumb reach.
- People who turn on "Reduce Motion" get simple fades. Everything also works with a keyboard and a screen reader.
- The design skill you asked for (`/impeccable`) is now installed, so I'll use it for this part.

## Ways considered

1. **Website, then app (you picked this).** Usable early, and the app reuses the same screens.
2. **Website only.** Simplest, but never gets a direct "Add to WhatsApp" button.
3. **App only.** Best fit for iPhone, but every fix needs a new build and install.

## How it's made (my call)

- Plain HTML, CSS and JavaScript, with no framework. This keeps it small, readable for a beginner, and easy to put inside the app.
- Ready-made libraries only where the iPhone browser falls short: `wasm-webp` (WhatsApp's picture format, which Safari can't create), `gifuct-js` (reading GIFs), `gifenc` (writing GIFs) and `fflate` (the pack file).
- Automatic checks for the crop maths, size limits, pack splitting and pack file, plus a full run in a phone-sized browser.
- Hosted on a free secure (https) address, which the share sheet requires. I'll ask before putting anything online.

## Left out

Background removal (iPhone's "Add Sticker" already cuts out the subject), text and drawing, accounts, and sharing packs by link.

## Not proven yet

- **Moving stickers from Photos.** iPhone may turn a GIF still when you use "Add Sticker". You can still send the GIF as a picture.
- **Automatic cut-out.** "Add Sticker" may trim away part of your crop.
- **Pack files.** I know the common format, but haven't tested it in an iPhone sticker app.
- **Speed.** A 5-second test clip converted in about 2 seconds in a desktop browser. An iPhone hasn't been tried.

These need your iPhone, so we test them as soon as the first version runs.

## Stage 2 (the app), designed separately later

The app shows these same screens and adds "Add to WhatsApp" and an iMessage sticker drawer. It starts with a tiny test app that proves both work when sideloaded on a free Apple ID. It needs a GitHub account to build it and a PC or Mac to install it.
