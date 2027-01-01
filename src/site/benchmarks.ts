const docs = 'https://github.com/Glowberry-MC/glowberry/blob/main/docs/'
export const sources = {
  memory: docs + 'fabric-host.md#server-memory-on-264',
  startup: docs + 'comparison.md#startup-and-view-loading',
  commands: docs + 'internals/ram.md#the-264-comparison',
  fabric: docs + 'fabric-host.md#paired-comparison-on-264',
} as const

// Rounded mean settled RSS over five runs, published on 1 January 2027.
// Normal terrain, seed 42, structures on, view distance 10. `capped` is vanilla
// with the smallest heap that passed.
export const memory = {
  player: { label: 'One player', glowberry: 61, vanilla: 1075, capped: 738 },
  idle: { label: 'Idle', glowberry: 21, vanilla: 920, capped: 519 },
} as const

// Median seconds over 12 runs of the same world. `join` is from launch until a
// player can join, `view` is from then until their view is full.
// `restart` was measured on a later build than `fresh`.
export const startup = {
  fresh: { join: { glowberry: .24, vanilla: 7.08 }, view: { glowberry: .9, vanilla: 5.24 } },
  restart: { join: { glowberry: .19, vanilla: 5.44 }, view: { glowberry: .85, vanilla: 1.03 } },
} as const

// An older run with five bots on a flat world, on a different machine. Don't chart it with the figures above.
export const fabric = { plain: 36, glowberry: 51, capped: 712, defaults: 1105 } as const

// Non-breaking spaces keep each figure with its unit.
export const mib = (amount: number) => amount.toLocaleString('en-GB') + '\u00a0MiB'
export const seconds = (time: number) => time.toFixed(2) + '\u00a0s'
