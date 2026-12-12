import { imports } from './wasi'

interface Server {
  memory: WebAssembly.Memory
  terrain_workers?(count: number): number
  alloc(len: number): number
  length(): number
  is_flat(): number
  configure(): number
  initialise(seed: bigint, cached: boolean): number
  take_baked(): number
  take_change(x: number, z: number): number
  generate(x: number, z: number): number
  surface(x: number, z: number): number
  voxels(x: number, z: number, base: number, top: number): number
  block_name(id: number): number
  start_game(): void
  expand(x: number, z: number): number
  cave_tile(x: number, z: number, face: number, y: number): number
  save_world(): number
  restore_world(): number
  heap_used(): number
  heap_peak(): number
  stats(): number
  step(): void
  command(): number
}

const decoder = new TextDecoder()
const encoder = new TextEncoder()

export async function instantiate(threaded?: WebAssembly.Instance) {
  let server: Server
  const wasi = imports(() => server.memory)
  const bytes = (ptr: number, size: number) => new Uint8Array(server.memory.buffer, ptr, size)
  const instance = threaded ?? (await WebAssembly.instantiateStreaming(fetch('/demo/server.wasm'), { wasi_snapshot_preview1: wasi })).instance
  server = instance.exports as WebAssembly.Exports & Server
  const output = (ptr: number) => decoder.decode(bytes(ptr, server.length()).slice())
  function input(value: Uint8Array) {
    const ptr = server.alloc(value.length)
    bytes(ptr, value.length).set(value)
  }
  return {
    server,
    output,
    save() {
      const ptr = server.save_world()
      const size = server.length()
      if (!ptr || !size) throw new Error('The server could not serialise the world')
      return bytes(ptr, size).slice().buffer
    },
    restore(snapshot: ArrayBuffer) {
      input(new Uint8Array(snapshot))
      const error = output(server.restore_world())
      if (error) throw new Error(error)
    },
    command(text: string) {
      input(encoder.encode(text))
      return output(server.command())
    },
    configure(properties: string) {
      input(encoder.encode(properties))
      const config: {error: string} | {name: string; seed: string | null; radius: number; flat: boolean} = JSON.parse(output(server.configure()))
      if ('error' in config) throw new Error(config.error)
      if (!config.name) throw new Error('Set level-name in server.properties.')
      if (config.radius > 7) throw new Error('The browser supports view-distance up to 7.')
      return config
    },
    initialise(data: ArrayBuffer, seed: bigint, cached: boolean) {
      input(new Uint8Array(data))
      const message = output(server.initialise(seed, cached))
      if (message) throw new Error(message)
    },
    takeBaked() {
      const ptr = server.take_baked()
      return bytes(ptr, server.length()).slice().buffer
    },
  }
}
