// Face codes match World::cave_tile. North is the low z edge and west the low x edge.
const faces = { horizontal: 0, north: 1, south: 2, west: 3, east: 4 } as const

export type CaveTileRequest = { x: number; z: number; face: keyof typeof faces; y: number }
export type CaveTile = CaveTileRequest & { materials: Uint8Array }
export type MobStats = [
  kind: string, x: number, y: number, z: number,
  uuid: string, health: number, maxHealth: number, monster: boolean,
]

interface CaveSource {
  memory: WebAssembly.Memory
  cave_tile(x: number, z: number, face: number, y: number): number
}

/** Read one loaded chunk face. Horizontal rows run south, wall rows run up from y.
 * Each row runs east on horizontal, north and south faces, or south on east and west faces.
 * The worker supplies its cached state-to-material lookup, including air, water and lava.
 */
export function readCaveTile(
  source: CaveSource,
  request: CaveTileRequest,
  materialForState: (state: number) => number,
): CaveTile | undefined {
  const { x, z, face, y } = request
  const ptr = source.cave_tile(x, z, faces[face], y)
  if (!ptr) return
  // Looking up a new material can call back into WASM and grow its memory.
  const states = new Uint16Array(source.memory.buffer, ptr, 256).slice()
  return { ...request, materials: Uint8Array.from(states, materialForState) }
}
