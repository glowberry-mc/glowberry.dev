import assert from 'node:assert/strict'
import { hash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { inflateRawSync } from 'node:zlib'
import { restoreJar, tail } from '../src/demo/jar.ts'

test('the downloaded tail restores everything the baker reads', async () => {
  const outer = await readFile(process.env.GLOWBERRY_SERVER_JAR ?? '../patina/data/server-26.4.jar')
  const jar = inflateRawSync(outer.subarray(40336882, 64168941))
  const compressed = Uint8Array.from(outer.subarray(tail.first, tail.last + 1))
  assert.equal(hash('sha256', compressed, 'hex'), tail.digest)
  const restored = Buffer.from(await restoreJar(compressed.buffer))
  assert.equal(restored.length, jar.length)

  // Walk Mojang's own central directory to find where the baker's first entry starts.
  let entry = jar.readUInt32LE(jar.length - 6)
  let first = Infinity, count = 0
  while (jar.readUInt32LE(entry) === 0x02014b50) {
    const end = entry + 46 + jar.readUInt16LE(entry + 28)
    const name = jar.toString('utf8', entry + 46, end)
    if (name === 'assets/minecraft/lang/en_us.json' || name.startsWith('data/minecraft/')) {
      first = Math.min(first, jar.readUInt32LE(entry + 42))
      count++
    }
    entry = end + jar.readUInt16LE(entry + 30) + jar.readUInt16LE(entry + 32)
  }
  assert.ok(count > 10000)

  // Mojang's first header leaves its CRC and sizes to a data descriptor. The rebuilt one fills them in.
  assert.ok(jar.subarray(first + 14, first + 26).every(byte => byte === 0))
  restored.fill(0, first + 14, first + 26)
  assert.ok(restored.subarray(first).equals(jar.subarray(first)))
})
