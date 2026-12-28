// Rounded mean settled RSS from the paired run published on 28 December 2026.
export const method = 'https://github.com/Glowberry-MC/glowberry/blob/main/docs/fabric-host.md#paired-comparison-on-264'
export const memory = {
  player: { label: 'One player', glowberry: 30, vanilla: 900 },
  idle: { label: 'Idle', glowberry: 23, vanilla: 732 },
} as const

// The same run with five bots.
export const fabric = { plain: 36, glowberry: 51, capped: 712, defaults: 1105 } as const
