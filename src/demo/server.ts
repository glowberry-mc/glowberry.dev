import type { CaveTile, MobStats } from './caves'
import type { Region, Surface } from './region'

export interface Stats {
  connected: boolean
  ticks: number
  time: number
  entities: number
  mobs: MobStats[]
  darken: number
  rain: number
  thunder: number
  revision: number
}

export type Event =
  | { type: 'region'; requestedFlat: boolean; flat: boolean; region: Region; name: string; configured: string | null }
  | { type: 'chunk'; heapUsed: number; heapPeak: number; restored: boolean; chunksPerSecond: number | null; surface: Surface; generationMs: number; memoryBytes: number }
  | { type: 'section'; depth: number; tiles: CaveTile[] }
  | { type: 'saved'; error?: string }
  | { type: 'surface'; surface: Surface }
  | { type: 'stats'; stats: Stats; heapUsed: number; heapPeak: number; memoryBytes: number; mspt: number; tps: number }
  | { type: 'error'; message: string }
  | { type: 'log'; message: string }

export type Request =
  | { type: 'start'; properties: string }
  | { type: 'depth'; depth: number }
  | { type: 'checkpoint'; final: boolean }
  | { type: 'command'; command: string }

export function launch(accepted: boolean, properties: string, receive: (event: Event) => void) {
  if (!accepted) throw new Error('Minecraft EULA acceptance required')
  const worker = new Worker(new URL('./server.worker.ts', import.meta.url), { type: 'module' })
  worker.onmessage = ({ data }: MessageEvent<Event>) => receive(data)
  worker.onerror = event => receive({ type: 'error', message: event.message || 'Server worker failed' })
  worker.postMessage({type:'start', properties} satisfies Request)
  return {
    stop() { worker.terminate() },
    depth(depth: number) { worker.postMessage({type: 'depth', depth} satisfies Request) },
    checkpoint(final = false) { worker.postMessage({ type: 'checkpoint', final } satisfies Request) },
    command(command: string) { worker.postMessage({ type: 'command', command } satisfies Request) },
  }
}
