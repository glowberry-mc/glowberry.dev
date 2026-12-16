// Minimal reader for Anvil region files written by Glowberry or vanilla 26.4.
// Used by scripts/hero-terrain.mjs to turn a pregenerated world into hero art data.
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'

function nbt(buffer) {
  let at = 0
  const u8 = () => buffer.readUInt8(at++)
  const i16 = () => (at += 2, buffer.readInt16BE(at - 2))
  const i32 = () => (at += 4, buffer.readInt32BE(at - 4))
  const i64 = () => (at += 8, buffer.readBigInt64BE(at - 8))
  const string = () => {
    const length = buffer.readUInt16BE(at)
    at += 2 + length
    return buffer.toString('utf8', at - length, at)
  }
  const payload = type => {
    switch (type) {
      case 1: return buffer.readInt8(at++)
      case 2: return i16()
      case 3: return i32()
      case 4: return i64()
      case 5: return (at += 4, buffer.readFloatBE(at - 4))
      case 6: return (at += 8, buffer.readDoubleBE(at - 8))
      case 7: { const n = i32(); at += n; return buffer.subarray(at - n, at) }
      case 8: return string()
      case 9: { const inner = u8(); const n = i32(); return Array.from({length: n}, () => payload(inner)) }
      case 10: {
        const out = {}
        for (let tag; (tag = u8()) !== 0;) { const name = string(); out[name] = payload(tag) }
        return out
      }
      case 11: { const n = i32(); return Array.from({length: n}, i32) }
      case 12: { const n = i32(); return Array.from({length: n}, i64) }
      default: throw new Error('Unknown NBT tag ' + type)
    }
  }
  const type = u8()
  string()
  return payload(type)
}

/** Reads one chunk's NBT from a dimension's region directory, or undefined if absent. */
export function readChunk(regionDir, cx, cz) {
  const file = path.join(regionDir, `r.${cx >> 5}.${cz >> 5}.mca`)
  if (!fs.existsSync(file)) return
  const region = fs.readFileSync(file)
  const entry = region.readUInt32BE(4 * ((cx & 31) + (cz & 31) * 32))
  if (!entry) return
  const start = (entry >>> 8) * 4096
  const length = region.readUInt32BE(start)
  const compression = region.readUInt8(start + 4)
  const body = region.subarray(start + 5, start + 4 + length)
  if (compression === 2) return nbt(zlib.inflateSync(body))
  if (compression === 1) return nbt(zlib.gunzipSync(body))
  if (compression === 3) return nbt(body)
  throw new Error(`Unsupported chunk compression ${compression} at ${cx}, ${cz}`)
}

/** Returns a lookup of block names by absolute (x, y, z) within one chunk, or 'minecraft:air'. */
export function blocks(chunk) {
  const sections = new Map()
  for (const section of chunk.sections ?? []) {
    const states = section.block_states
    if (!states) continue
    // 26.4 writes a bare name (wrapped under an empty key in mixed lists) or {id, properties}.
    const palette = states.palette.map(entry => entry[''] ?? entry.id ?? entry.Name)
    const data = states.data
    if (!data) { sections.set(section.Y, () => palette[0]); continue }
    const bits = BigInt(Math.max(4, Math.ceil(Math.log2(palette.length))))
    const perLong = 64n / bits
    const mask = (1n << bits) - 1n
    sections.set(section.Y, index => {
      const word = BigInt.asUintN(64, data[Math.floor(index / Number(perLong))])
      return palette[Number(word >> BigInt(index % Number(perLong)) * bits & mask)]
    })
  }
  return (x, y, z) => sections.get(y >> 4)?.((((y & 15) * 16) + (z & 15)) * 16 + (x & 15)) ?? 'minecraft:air'
}
