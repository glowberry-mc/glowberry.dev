const clientHash = '4c2bf9e253762186ec9d85a4583ace96caa2a82e'
const clientUrl = `https://piston-data.mojang.com/v1/objects/${clientHash}/client.jar`

type Group = 'noise' | 'density_function' | 'material_rule' | 'material_condition' | 'biome'
type Entry = [Group | 'noise_settings', string, number, number, number]
type Range = [start: number, end: number, sha256: string]

interface Manifest {
  url: string
  sha1: string
  spans: Range[]
  files: Entry[]
}

async function fetchRange([start, end, digest]: Range, signal: AbortSignal) {
  const response = await fetch(clientUrl, {
    headers: { Range: `bytes=${start}-${end - 1}` },
    cache: 'no-store',
    signal,
  })
  if (response.status !== 206) {
    await response.body?.cancel()
    throw new Error(`Minecraft client range request returned HTTP ${response.status}`)
  }
  const bytes = await response.arrayBuffer()
  if (bytes.byteLength !== end - start) throw new Error('Incomplete Minecraft client range')
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  const hex = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('')
  if (hex !== digest) throw new Error('Minecraft client range failed its integrity check')
  return { start, end, bytes }
}

export async function loadContent(signal: AbortSignal): Promise<Uint8Array> {
  const response = await fetch('/demo/manifest.json', { signal })
  if (!response.ok) throw new Error(`Terrain manifest returned HTTP ${response.status}`)
  const manifest: Manifest = await response.json()
  if (manifest.sha1 !== clientHash || manifest.url !== clientUrl) {
    throw new Error('Terrain manifest refers to a different Minecraft client')
  }
  const ranges = await Promise.all(manifest.spans.map(range => fetchRange(range, signal)))
  const groups: Record<Group, string[]> = {
    noise: [], density_function: [], material_rule: [], material_condition: [], biome: [],
  }
  const settings = new Map<string, string>()
  const decoder = new TextDecoder('utf-8', { fatal: true })
  for (const [kind, id, offset, size, method] of manifest.files) {
    signal.throwIfAborted()
    const range = ranges.find(range => offset >= range.start && offset + 30 <= range.end)
    if (!range) throw new Error(`Missing ZIP header for ${id}`)
    const header = new DataView(range.bytes, offset - range.start)
    if (header.getUint32(0, true) !== 0x04034b50 || header.getUint16(8, true) !== method) {
      throw new Error(`Invalid ZIP header for ${id}`)
    }
    const start = header.byteOffset + 30 + header.getUint16(26, true) + header.getUint16(28, true)
    const data = new Uint8Array(range.bytes, start, size)
    let text: string
    if (method === 0) {
      text = decoder.decode(data)
    } else if (method === 8) {
      const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
      text = decoder.decode(await new Response(stream).arrayBuffer())
    } else {
      throw new Error(`Unsupported ZIP compression for ${id}`)
    }
    if (kind === 'noise_settings') settings.set(id, text)
    else groups[kind].push(`${JSON.stringify(id)}:${text}`)
  }
  signal.throwIfAborted()
  const overworld = settings.get('minecraft:overworld')
  const nether = settings.get('minecraft:nether')
  if (!overworld || !nether) throw new Error('Missing dimension noise settings')

  // Preserve the original numeric literals for the terrain baker.
  const group = (kind: Group) => `"${kind}":{${groups[kind].join(',')}}`
  return new TextEncoder().encode(`{${[
    group('noise'), group('density_function'), group('material_rule'), group('material_condition'),
    `"noise_settings":${overworld}`, `"nether_noise_settings":${nether}`, group('biome'),
  ].join(',')}}`)
}
