// The end of the pinned 26.4 server JAR, from a deflate block boundary inside its inner JAR entry.
// It holds the language file, all of data/minecraft and the central directory, which is all the baker reads.
// This module has no imports so that Node's test runner can load it.
export const tail = {
  // Inclusive byte range in Mojang's file. The block starts 4 bits into the first byte.
  first: 58218102,
  last: 64168940,
  digest: 'f831e99d8fa64cb563ed0b6e389bc952b854b36db3f8a62370177b6386227f38',
}

// Offsets in the inflated inner JAR.
const size = 27252795
const start = 18450589
const firstHeader = 18468013
const windowSize = 32768

// Rebuilds the inner JAR from its verified tail. Everything before the tail stays zeroed.
export async function restoreJar(compressed: ArrayBuffer) {
  const bytes = new Uint8Array(compressed)
  // Deflate can refer back 32 KiB, so begin with a stored block of zeros.
  // Two empty fixed blocks then use up the 4 bits before the real block.
  const lead = new Uint8Array(5 + windowSize + 3)
  lead.set([0, 0, 128, 255, 127])
  lead.set([0x02, 0x08, bytes[0] & 0xf0], 5 + windowSize)
  const stream = new Blob([lead, bytes.subarray(1)]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
  const output = new Uint8Array(await new Response(stream).arrayBuffer())
  if (output.length !== windowSize + size - start) throw new Error('Unexpected Minecraft resource size')
  const jar = new Uint8Array(size)
  jar.set(output.subarray(windowSize), start)

  // The first local header is the only needed data that refers back past the tail, so rebuild it from the
  // central directory. The result is equivalent, not identical. Mojang leaves the CRC and sizes (header offsets
  // 14 to 25) as zeros and puts them in a data descriptor. The central directory has the real values.
  const view = new DataView(jar.buffer)
  let entry = view.getUint32(size - 6, true)
  while (view.getUint32(entry + 42, true) !== firstHeader) {
    entry += 46 + view.getUint16(entry + 28, true) + view.getUint16(entry + 30, true) + view.getUint16(entry + 32, true)
  }
  jar.set([80, 75, 3, 4], firstHeader)
  jar.copyWithin(firstHeader + 4, entry + 6, entry + 32)
  jar.copyWithin(firstHeader + 30, entry + 46, entry + 46 + view.getUint16(entry + 28, true))
  return jar.buffer
}
