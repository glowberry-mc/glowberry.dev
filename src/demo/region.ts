export type Region = { seed: bigint; radius: number }
export type Surface = { x: number; z: number; heights: Int16Array; materials: Uint8Array; voxels?: { base: number; materials: Uint8Array } }
export type Update =
  | { type: 'chunk'; surface: Surface; generationMs: number; memoryBytes: number; originHash?: bigint }
  | { type: 'done' }
  | { type: 'error'; message: string }

export function* fromCentre(radius: number) {
  for (let r = 0; r <= radius; r++) {
    for (let z = -r; z <= r; z++) {
      for (let x = -r; x <= r; x++) {
        if (Math.max(Math.abs(x), Math.abs(z)) === r) yield { x, z }
      }
    }
  }
}
