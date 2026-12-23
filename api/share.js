// Holds a scrambled pack for a short while, on its way from a computer to a phone. The key to unscramble it never comes here.
import { get, put } from '@vercel/blob'

const LARGEST = 4e6 + 1000 // Vercel refuses anything much bigger than this in one go
// shortcut: anyone can store files here, up to the free allowance; add a rate limit if it gets misused.
function place(request) {
  const query = new URL(request.url).searchParams, id = query.get('id'), part = query.get('part')
  return /^[0-9a-f]{32}$/.test(id) && /^[0-9]$/.test(part) ? `${id}/${part}` : null
}

export async function POST(request) {
  const name = place(request)
  if (!name) return new Response('Bad address', { status: 400 })
  if (+request.headers.get('content-length') > LARGEST) return new Response('Too big', { status: 413 })
  const body = await request.arrayBuffer()
  if (!body.byteLength || body.byteLength > LARGEST) return new Response('Wrong size', { status: 413 })
  await put(name, body, { access: 'private', ttlDays: 1, contentType: 'application/octet-stream' })
  return new Response(null, { status: 204 })
}

export async function GET(request) {
  const name = place(request)
  if (!name) return new Response('Bad address', { status: 400 })
  const file = await get(name, { access: 'private' })
  if (!file) return new Response('Gone', { status: 404 })
  return new Response(file.stream, { headers: { 'content-type': 'application/octet-stream', 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' } })
}
