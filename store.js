// Remembers the pack on this device, because iPhones often reload a page after you switch apps.
const db = new Promise((ok, no) => {
  const r = indexedDB.open('sticker-maker', 1)
  r.onupgradeneeded = () => r.result.createObjectStore('stickers', { keyPath: 'id' })
  r.onsuccess = () => ok(r.result)
  r.onerror = () => no(r.error)
})
db.catch(() => {})

const run = async (mode, act) => {
  const tx = (await db).transaction('stickers', mode)
  const req = act(tx.objectStore('stickers'))
  return new Promise((ok, no) => { tx.oncomplete = () => ok(req.result); tx.onerror = tx.onabort = () => no(tx.error) })
}
export const loadAll = () => run('readonly', s => s.getAll())
export const save = item => run('readwrite', s => s.put(item))
export const remove = id => run('readwrite', s => s.delete(id))
export const clear = () => run('readwrite', s => s.clear())
