// Standalone terrain probe for comparison with the native reference.
import { loadContent } from './content'
import { fromCentre, type Region, type Update } from './region'

interface Generator extends WebAssembly.Exports {
  memory: WebAssembly.Memory
  alloc(length: number): number
  init(ptr: number, length: number, low: number, high: number): void
  generate(x: number, z: number): number
  block_name(state: number): number
  name_len(): number
}

const worker = self as unknown as DedicatedWorkerGlobalScope
const send = (update: Update) => worker.postMessage(update)
worker.onmessage = async ({ data: { seed, radius } }: MessageEvent<Region>) => {
  try {
    const bytes = await loadContent(new AbortController().signal)
    const { instance } = await WebAssembly.instantiate(await (await fetch('/demo/world.wasm')).arrayBuffer())
    const wasm = instance.exports as Generator
    const ptr = wasm.alloc(bytes.length)
    new Uint8Array(wasm.memory.buffer, ptr, bytes.length).set(bytes)
    wasm.init(ptr, bytes.length, Number(BigInt.asUintN(32, seed)), Number(seed >> 32n))
    const decoder = new TextDecoder()
    const palette = new Map<number, number>()
    for (const { x, z } of fromCentre(radius)) {
      const start = performance.now()
      const address = wasm.generate(x, z)
      const generationMs = performance.now() - start
      const blocks = new Uint16Array(wasm.memory.buffer, address, 24 * 4096)
      let originHash
      if (!x && !z) {
        originHash = 0xcbf29ce484222325n
        for (const block of blocks) originHash = BigInt.asUintN(64, (originHash ^ BigInt(block)) * 0x100000001b3n)
      }
      const heights = new Int16Array(256)
      const materials = new Uint8Array(256)
      for (let i = 0; i < 256; i++) {
        for (let y = 383; y >= 0; y--) {
          const state = blocks[y * 256 + i]
          let material = palette.get(state)
          if (material === undefined) {
            const name = decoder.decode(new Uint8Array(wasm.memory.buffer, wasm.block_name(state), wasm.name_len()))
            material = name.endsWith('air') ? 0 : name.endsWith('water') ? 2 : name.endsWith('sand') ? 3 : name.endsWith('grass_block') ? 1 : 4
            palette.set(state, material)
          }
          if (!material) continue
          heights[i] = y - 64
          materials[i] = material
          break
        }
      }
      send({type: 'chunk', surface: { x, z, heights, materials }, generationMs, originHash, memoryBytes: wasm.memory.buffer.byteLength})
    }
    send({ type: 'done' })
  } catch (error) {
    send({ type: 'error', message: String(error) })
  }
}
