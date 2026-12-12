import { imports } from './wasi'

const worker = self as unknown as DedicatedWorkerGlobalScope
worker.onmessage = async ({data}: MessageEvent<{module: WebAssembly.Module; memory: WebAssembly.Memory}>) => {
  const {module, memory} = data
  const instance = await WebAssembly.instantiate(module, {
    env: {memory}, wasi_snapshot_preview1: imports(() => memory),
    wasi: {'thread-spawn': () => -1},
  })
  const start = instance.exports.wasi_thread_start
  if (typeof start !== 'function') throw new Error('Missing WASI thread entry point')
  worker.onmessage = ({data}: MessageEvent<{tid: number; arg: number}>) => {
    start(data.tid, data.arg)
    worker.close()
  }
  worker.postMessage('ready')
}
