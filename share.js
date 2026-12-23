// Sends packs from a computer to a phone. They are scrambled here first, and the key is only in the QR code's link:
// the bit after # that browsers never send to a website.
import { zipSync, unzipSync } from './vendor/libs.js'

const PART = 4e6, MOST = 10
const hex = bytes => [...bytes].map(b => b.toString(16).padStart(2, '0')).join('')
const unhex = text => Uint8Array.from(text.match(/../g), h => parseInt(h, 16))
const cipher = key => crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['encrypt', 'decrypt'])
// Every pack gets a new key that is used once, so the usual random starting value can stay at zero.
const once = { name: 'AES-GCM', iv: new Uint8Array(12) }

// Turns { name: bytes } into scrambled pieces, and the end of the link that opens them.
export async function lock(files) {
  const id = hex(crypto.getRandomValues(new Uint8Array(16))), key = crypto.getRandomValues(new Uint8Array(16))
  const all = new Uint8Array(await crypto.subtle.encrypt(once, await cipher(key), zipSync(files, { level: 0 })))
  const parts = []
  for (let i = 0; i < all.length; i += PART) parts.push(all.slice(i, i + PART))
  if (parts.length > MOST) throw new Error('This pack is too big to send. Try fewer moving stickers.')
  return { id, parts, hash: `#get=${id}.${parts.length}.${hex(key)}` }
}
export function readLink(hash) {
  const m = /^#get=([0-9a-f]{32})\.(\d{1,2})\.([0-9a-f]{32})$/.exec(hash)
  return m && +m[2] >= 1 && +m[2] <= MOST ? { id: m[1], count: +m[2], key: unhex(m[3]) } : null
}
export async function unlock(parts, key) {
  return unzipSync(new Uint8Array(await crypto.subtle.decrypt(once, await cipher(key), await new Blob(parts).arrayBuffer())))
}

const at = (id, part) => `/api/share?id=${id}&part=${part}`
// Gives back the link for the phone.
export async function send(files) {
  const { id, parts, hash } = await lock(files)
  await Promise.all(parts.map(async (body, i) => {
    const r = await fetch(at(id, i), { method: 'POST', body, headers: { 'content-type': 'application/octet-stream' } })
    if (!r.ok) throw new Error('The stickers could not be sent. Please try again.')
  }))
  return location.origin + '/' + hash
}
export async function receive({ id, count, key }) {
  const parts = await Promise.all(Array.from({ length: count }, async (_, i) => {
    const r = await fetch(at(id, i))
    if (r.status === 404) throw new Error('These stickers have expired. Make a new QR code on your computer.')
    if (!r.ok) throw new Error('The stickers could not be loaded. Check your internet and scan the code again.')
    return r.arrayBuffer()
  }))
  return unlock(parts, key)
}
