export function wrapPosition(value: number, span: number) {
  return ((value + span / 2) % span + span) % span - span / 2
}

export function projectTile(x: number, y: number, radius: number) {
  const distance = Math.hypot(x, y)
  const normalised = distance / Math.max(radius, 1)
  const projection = distance ? radius * Math.tanh(normalised) / distance : 1
  const scale = 1 / Math.cosh(normalised) ** 2
  return { x: x * projection, y: y * projection, scale, distance }
}
