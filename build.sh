#!/bin/bash
# Puts the finished website in public/, fetching other people's code and fonts fresh. Used by Vercel.
set -euo pipefail
sha1sum -c --quiet sources.sha1
t=$(mktemp -d)
npm install --prefix "$t" --no-audit --no-fund --ignore-scripts esbuild@0.28.2 gifuct-js@2.1.2 js-binary-schema-parser@2.0.3 gifenc@1.0.3 fflate@0.8.4 qrcode-generator@2.0.4 opus-recorder@8.0.5 wasm-webp@0.1.0 @fontsource/lilita-one@5.3.1 @fontsource/nunito@5.3.1
m="$t/node_modules"
mkdir -p public/vendor public/fonts public/docs
cp -r docs/screens public/docs/
cp -r index.html privacy.html style.css app.js media.js motion.js rules.js share.js sound.js store.js worker.js art public/
echo "export {parseGIF,decompressFrame} from 'gifuct-js';export {GIFEncoder,quantize,applyPalette} from 'gifenc';export {zipSync,unzipSync,strToU8} from 'fflate';export {default as qrcode} from 'qrcode-generator'" > "$t/e.js"
"$m/.bin/esbuild" "$t/e.js" --bundle --format=esm --outfile=public/vendor/libs.js
cp "$m"/wasm-webp/dist/esm/webp-wasm.{js,wasm} public/vendor/
cp "$m/opus-recorder/dist/encoderWorker.min.js" public/vendor/opus-encoder.js
for p in gifuct-js js-binary-schema-parser gifenc fflate opus-recorder wasm-webp; do echo "== $p"; cat "$m/$p"/LICENSE*; echo; done > public/vendor/LICENSES.txt
{ echo "== qrcode-generator"; head -16 "$m/qrcode-generator/dist/qrcode.mjs"; } >> public/vendor/LICENSES.txt
cp "$m/@fontsource/lilita-one/files/lilita-one-latin-400-normal.woff2" public/fonts/lilita-one.woff2
for w in 700 800; do cp "$m/@fontsource/nunito/files/nunito-latin-$w-normal.woff2" public/fonts/nunito-$w.woff2; done
