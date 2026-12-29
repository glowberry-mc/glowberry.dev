// Rounded mean settled RSS. Glowberry was measured again on 29 December 2026,
// vanilla in the paired run published the day before.
export const method = 'https://github.com/Glowberry-MC/glowberry/blob/main/docs/fabric-host.md#paired-comparison-on-264'
export const memory = {
  player: { label: 'One player', glowberry: 28, vanilla: 900 },
  idle: { label: 'Idle', glowberry: 19, vanilla: 732 },
} as const

// The paired run with five bots.
export const fabric = { plain: 36, glowberry: 51, capped: 712, defaults: 1105 } as const
