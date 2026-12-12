import type { Region, Update } from './region'

export function generate(region: Region, accepted: boolean, receive: (update: Update) => void) {
  if (!accepted) throw new Error('Minecraft EULA acceptance required')
  if (BigInt.asIntN(64, region.seed) !== region.seed) throw new RangeError('Expected a signed 64-bit seed')
  if (!Number.isInteger(region.radius) || region.radius < 0 || region.radius > 7) {
    throw new RangeError('Choose a radius from 0 to 7 chunks')
  }
  const worker = new Worker(new URL('./base-terrain.worker.ts', import.meta.url), { type: 'module' })
  const stop = () => worker.terminate()
  worker.onmessage = ({ data }: MessageEvent<Update>) => {
    if (data.type !== 'chunk') stop()
    receive(data)
  }
  worker.onerror = event => {
    stop()
    receive({ type: 'error', message: event.message || 'Terrain worker failed' })
  }
  worker.postMessage(region)
  return stop
}
