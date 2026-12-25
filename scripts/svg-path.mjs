// Rewrites each closed subpath's absolute start as a move from the previous start.
// The shapes stay the same, but the repeated text compresses better.
export function relativeMoves(d) {
  let previous
  return d.replace(/M(-?[\d.]+)[ ,](-?[\d.]+)/g, (move, ...point) => {
    const [x, y] = point.map(Number)
    // toFixed only removes binary floating point noise from the difference.
    const step = previous && [x - previous[0], y - previous[1]].map(n => Number(n.toFixed(6)))
    previous = [x, y]
    return step ? `m${step[0]} ${step[1]}` : move
  })
}
