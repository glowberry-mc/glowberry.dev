import { imports } from './wasi'
import { instantiate } from './runtime'

export async function serverRuntime() {
  const count = Math.min(4, navigator.hardwareConcurrency - 1)
  if (!self.crossOriginIsolated || typeof SharedArrayBuffer === 'undefined' || !(count >= 2)) {
    return instantiate()
  }
  try {
    const memory = new WebAssembly.Memory({initial: 512, maximum: 16384, shared: true})
    const module = await WebAssembly.compileStreaming(fetch('/demo/server-threaded.wasm'))
    const workers: Worker[] = []
    let tid = 1
    const instance = await WebAssembly.instantiate(module, {
      env: {memory}, wasi_snapshot_preview1: imports(() => memory),
      wasi: {'thread-spawn': (arg: number) => {
        const worker = workers.shift()
        if (!worker) return -1
        worker.postMessage({tid: ++tid, arg})
        return tid
      }},
    })
    const init = instance.exports._initialize
    if (typeof init === 'function') init()
    return {
      ...await instantiate(instance),
      async startPool() {
        // Instantiate all helpers before Rust can block waiting for a result.
        try {
          await Promise.all(Array.from({length: count}, () => new Promise<void>((resolve, reject) => {
            const worker = new Worker(new URL('./terrain.worker.ts', import.meta.url), {type: 'module'})
            workers.push(worker)
            const timer = setTimeout(() => reject(new Error('Terrain worker timed out')), 10000)
            worker.onerror = event => {
              event.preventDefault()
              clearTimeout(timer)
              reject(new Error(event.message))
            }
            worker.onmessage = () => {
              clearTimeout(timer)
              worker.onerror = null
              resolve()
            }
            worker.postMessage({module, memory})
          })))
          return this.server.terrain_workers?.(count) ?? 0
        } catch (err) {
          console.debug('Using serial terrain generation', err)
          return 0
        } finally {
          for (const worker of workers) worker.terminate()
        }
      },
    }
  } catch (err) {
    console.debug('Using single-threaded WASM', err)
    return instantiate()
  }
}
