const schema = 1
type Store = 'worlds' | 'ranges'

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('glowberry-demo', schema)
    let blocked = false
    request.onupgradeneeded = () => {
      request.result.createObjectStore('worlds')
      request.result.createObjectStore('ranges')
    }
    request.onblocked = () => {
      blocked = true
      reject(new Error('Another tab is blocking the demo storage upgrade'))
    }
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      if (blocked) request.result.close()
      else resolve(request.result)
    }
  })
}

async function access<T>(store: Store, mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open()
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(store, mode)
      const request = run(tx.objectStore(store))
      tx.oncomplete = () => resolve(request.result)
      tx.onabort = () => reject(tx.error ?? new Error('Demo storage transaction aborted'))
    })
  } finally {
    db.close()
  }
}

export async function sha256(bytes: ArrayBuffer) {
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('')
}

function validRadius(radius: unknown): radius is number {
  return typeof radius === 'number' && Number.isInteger(radius) && radius >= 0 && radius <= 7
}

async function checksum(seed: bigint, radius: number, bytes: ArrayBuffer) {
  return [schema, seed, radius, await sha256(bytes)].join(':')
}

export async function loadWorld(name: string, initialSeed: bigint): Promise<{seed: bigint; radius: number; bytes: ArrayBuffer} | undefined> {
  let record: unknown = await access('worlds', 'readonly', store => store.get('level:' + name))
  // Only the default world inherits the original seed-keyed save.
  if (record === undefined && name === 'world') {
    record = await access('worlds', 'readonly', store => store.get(String(initialSeed)))
  }
  if (record == null) return undefined
  if (!record || typeof record !== 'object' || !('version' in record) || record.version !== schema) {
    throw new Error('Unsupported demo save version')
  }
  const seed = 'seed' in record ? record.seed : initialSeed
  if (typeof seed !== 'bigint' || !('radius' in record) || !validRadius(record.radius) ||
      !('bytes' in record) || !(record.bytes instanceof ArrayBuffer) ||
      !('checksum' in record) || record.checksum !== await checksum(seed, record.radius, record.bytes)) {
    throw new Error('Demo save failed its integrity check')
  }
  return { seed, radius: record.radius, bytes: record.bytes }
}

export async function saveWorld(name: string, seed: bigint, radius: number, bytes: ArrayBuffer): Promise<void> {
  if (!validRadius(radius)) throw new RangeError('Invalid demo save radius')
  const record = { version: schema, seed, radius, bytes, checksum: await checksum(seed, radius, bytes) }
  await access('worlds', 'readwrite', store => store.put(record, 'level:' + name))
}

type CachedResource = ArrayBuffer | {version: string; bytes: ArrayBuffer; checksum: string}

export async function readResource(key: string): Promise<unknown> {
  return access('ranges', 'readonly', store => store.get(key))
}

export async function writeResource(key: string, value: CachedResource) {
  await access('ranges', 'readwrite', store => store.put(value, key))
}

export async function deleteResource(key: string) {
  await access('ranges', 'readwrite', store => store.delete(key))
}

export interface WorldEntry {
  key: string
  name: string
  seed?: bigint
  size?: number
  legacy: boolean
}

// Keep only metadata while walking saves. Each snapshot can be several MiB.
export async function listWorlds() {
  const worlds: WorldEntry[] = []
  const db = await open()
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('worlds')
      const request = tx.objectStore('worlds').openCursor()
      request.onsuccess = () => {
        const cursor = request.result
        if (!cursor) return
        const key = String(cursor.key)
        const legacy = !key.startsWith('level:')
        const record: unknown = cursor.value
        if (record !== null) {
          const data = typeof record === 'object' ? record : {}
          const seed = 'seed' in data ? data.seed : undefined
          const size = 'bytes' in data && data.bytes instanceof ArrayBuffer ? data.bytes.byteLength : undefined
          worlds.push({key, legacy, size, name: legacy ? 'world' : key.slice(6),
            seed: typeof seed === 'bigint' ? seed : legacy && /^-?\d+$/.test(key) ? BigInt(key) : undefined})
        }
        cursor.continue()
      }
      tx.oncomplete = () => resolve()
      tx.onabort = () => reject(tx.error ?? new Error('Could not read saved worlds'))
    })
    return worlds
  } finally {
    db.close()
  }
}

// The server holds this lock until its worker exits, including the final save.
export function withWorldLock<T>(name: string, action: () => Promise<T>) {
  return navigator.locks.request('glowberry:world:' + name, {ifAvailable:true}, lock => {
    if (!lock) throw new Error('Stop the server using this world first, including in other tabs.')
    return action()
  })
}

export function deleteWorld({name,key}: WorldEntry) {
  return withWorldLock(name, async () => {
    // A deleted default world must not silently reimport an older seed save.
    if (key === 'level:world') await access('worlds', 'readwrite', store => store.put(null, key))
    else await access('worlds', 'readwrite', store => store.delete(key))
  })
}
