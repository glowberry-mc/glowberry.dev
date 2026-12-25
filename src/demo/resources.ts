import { deleteResource, readResource, writeResource, sha256 } from './storage'
import { restoreJar, tail } from './jar'

const serverUrl = 'https://piston-data.mojang.com/v1/objects/61082a6d523bb729ae1e775a0c3c74bdee576c27/server.jar'

// SHA-256 of the whole deflated inner JAR. It names the pinned data in the baked image's version,
// and it is the key under which earlier versions of the demo stored their 23.8 MB download.
const source = 'cabe180e62f2ca6a1c07a52b181e4115a926cf2f2a9b47d5ff1e5c317d489ec6'

async function loadTail() {
  const stored = await readResource(tail.digest).catch(() => undefined)
  if (stored instanceof ArrayBuffer && await sha256(stored) === tail.digest) return stored
  // Mojang rejects CORS preflights. A single closed range is the only header browsers send without one.
  const response = await fetch(serverUrl, {
    headers: { Range: `bytes=${tail.first}-${tail.last}` }, cache: 'no-store',
  })
  if (response.status !== 206) {
    await response.body?.cancel()
    throw new Error('Minecraft data request returned HTTP ' + response.status)
  }
  const compressed = await response.arrayBuffer()
  if (await sha256(compressed) !== tail.digest) {
    throw new Error('Minecraft server data failed its integrity check')
  }
  void writeResource(tail.digest, compressed).catch(() => {})
  return compressed
}

export async function loadJar() {
  return restoreJar(await loadTail())
}

// One replaceable entry. The source digest identifies Minecraft's data,
// and the Rust reader also checks each image's format and baker fingerprint.
const bakedKey = 'baked'
const version = '1:' + source

async function readBaked() {
  const entry = await readResource(bakedKey).catch(() => undefined)
  if (!entry || typeof entry !== 'object' || !('version' in entry) || entry.version !== version ||
      !('bytes' in entry) || !(entry.bytes instanceof ArrayBuffer) || !('checksum' in entry) ||
      await sha256(entry.bytes) !== entry.checksum) return
  return entry.bytes
}

// Reads the baked image, and starts loading the JAR as soon as that misses.
export function openResources() {
  const baked = readBaked()
  const jar = baked.then(bytes => bytes ? undefined : loadJar())
  // The server awaits the JAR later and reports any error then.
  jar.catch(() => {})
  // Visitors with a baked image never reach loadTail, so remove the old download here.
  void deleteResource(source).catch(() => {})
  return {baked, jar}
}

export async function storeBaked(bytes: ArrayBuffer) {
  const checksum = await sha256(bytes)
  await writeResource(bakedKey, {version, bytes, checksum}).catch(() => {})
}
