// The offline SVG uses the same orthographic projection as the live map.
// Keep it independent of WebGL so the renderer can load after consent.
export const eye = { x: 190, y: 167, z: 245 }
export const halfWidth = (radius: number, aspect: number) =>
  Math.max((radius * 16 + 8) * 1.52, aspect * ((radius * 16 + 8) * .69 + (radius > 3 ? 47 : 28)))

export function drawGrid(grid: SVGSVGElement, radius: number) {
  const edge = radius + .5
  const paths = Array.from({ length: radius * 2 + 2 }, (_, index) => {
    const at = index - edge
    return `M${at} ${-edge}V${edge} M${-edge} ${at}H${edge}`
  })
  grid.querySelector('path')!.setAttribute('d', paths.join(' '))
  const width = grid.clientWidth, height = grid.clientHeight
  if (!width || !height) return
  const horizontal = Math.hypot(eye.x, eye.z)
  const pitch = eye.y / Math.hypot(horizontal, eye.y)
  const scale = width * 8 / halfWidth(radius, width / height) / horizontal
  const x = eye.x * scale, z = eye.z * scale
  grid.querySelector('g')!.setAttribute('transform',
    `matrix(${z} ${x * pitch} ${-x} ${z * pitch} ${width / 2} ${height / 2})`)
}
