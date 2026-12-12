import { readResource, writeResource, sha256 } from './storage'

// The single deflated inner server JAR entry of the pinned 26.4 distribution.
const serverUrl = 'https://piston-data.mojang.com/v1/objects/61082a6d523bb729ae1e775a0c3c74bdee576c27/server.jar'
const digest = 'cabe180e62f2ca6a1c07a52b181e4115a926cf2f2a9b47d5ff1e5c317d489ec6'

async function loadJar() {
  const stored = await readResource(digest).catch(() => undefined)
  if (stored instanceof ArrayBuffer && await sha256(stored) === digest) {
    return stored
  }
  const response = await fetch(serverUrl, {
    headers: { Range: 'bytes=40336882-64168940' }, cache: 'no-store',
  })
  if (response.status !== 206) {
    await response.body?.cancel()
    throw new Error('Minecraft data request returned HTTP ' + response.status)
  }
  const compressed = await response.arrayBuffer()
  if (await sha256(compressed) !== digest) {
    throw new Error('Minecraft server data failed its integrity check')
  }
  await writeResource(digest, compressed).catch(() => {})
  return compressed
}

// One replaceable entry. The source digest identifies Minecraft's data,
// and the Rust reader also checks each image's format and baker fingerprint.
const bakedKey = 'baked'
const version = '1:' + digest

export async function readBaked() {
  const entry = await readResource(bakedKey).catch(() => undefined)
  if (!entry || typeof entry !== 'object' || !('version' in entry) || entry.version !== version ||
      !('bytes' in entry) || !(entry.bytes instanceof ArrayBuffer) || !('checksum' in entry) ||
      await sha256(entry.bytes) !== entry.checksum) return
  return entry.bytes
}

export async function bakeResources(bake: (jar: ArrayBuffer) => ArrayBuffer) {
  const compressed = await loadJar()
  const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
  const jar = await new Response(stream).arrayBuffer()
  if (jar.byteLength !== 27252795) throw new Error('Unexpected Minecraft resource size')
  const bytes = bake(jar)
  const checksum = await sha256(bytes)
  await writeResource(bakedKey, {version, bytes, checksum}).catch(() => {})
}
