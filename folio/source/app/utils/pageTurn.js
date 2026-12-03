export function pageSlots(page, total, spread) {
  if (!total || page < 1 || page > total) return []
  if (!spread || total === 1) return [page]
  if (page === 1) return [null, 1]
  const left = page - page % 2
  return [left, left < total ? left + 1 : null]
}

function coverOffset(slots) {
  if (slots.length !== 2) return 0
  if (slots[0] === null) return -.5
  if (slots[1] === null) return .5
  return 0
}

function openingSlide(progress) {
  // Settle onto the open spine by the time the sheet is edge-on.
  const distance = Math.min(1, 1 - Math.cos(Math.PI * progress))
  return distance * distance * (3 - 2 * distance)
}

export function bookOffset(current, target = current, progress = 0) {
  const start = coverOffset(current)
  const end = coverOffset(target)
  if (start === end) return start
  if (start && end) {
    // A two-page PDF turns directly from one centred cover to the other.
    return start + (end - start) * (1 - Math.cos(Math.PI * progress)) / 2
  }
  return start ? start * (1 - openingSlide(progress)) : end * (1 - openingSlide(1 - progress))
}

export function pageScene(current, turn, progress) {
  if (!turn) {
    return current.flatMap((number, slot) => number ? [{ number, slot }] : [])
  }

  const { direction, target } = turn
  const forward = direction > 0
  const spread = current.length === 2

  if (!spread) {
    return [
      { number: target[0], slot: 0 },
      { number: current[0], slot: 0, angle: -direction * progress * 90, edge: forward ? 'left' : 'right' },
    ]
  }

  const stationary = forward ? [current[0], target[1]] : [target[0], current[1]]
  const front = progress < .5
  const slot = forward === front ? 1 : 0
  const number = front ? current[slot] : target[slot]
  // Draw the reverse with the destination artwork facing the reader. Each
  // face stops at edge-on, so the outgoing artwork can never be mirrored.
  const angle = front ? -direction * progress * 180 : direction * (1 - progress) * 180

  return [
    ...stationary.flatMap((page, position) => page ? [{ number: page, slot: position }] : []),
    { number, slot, angle, edge: slot === 0 ? 'right' : 'left' },
  ]
}

export function dragProgress(distance, width, current, turn) {
  if (distance <= 0 || width <= 0) return 0
  const fraction = distance / width
  if (current.length === 1) return Math.acos(1 - Math.min(1, fraction)) / (Math.PI / 2)

  const start = bookOffset(current)
  const shift = turn.direction * (start - bookOffset(turn.target))
  if (!shift) return Math.acos(1 - Math.min(2, fraction)) / Math.PI
  if (fraction >= 2 + shift) return 1

  // Track the outer edge after accounting for the book's horizontal slide.
  let low = 0
  let high = 1
  for (let step = 0; step < 12; step++) {
    const progress = (low + high) / 2
    const slide = bookOffset(current, turn.target, progress)
    const travel = 1 - Math.cos(Math.PI * progress) + turn.direction * (start - slide)
    if (travel < fraction) low = progress
    else high = progress
  }
  return (low + high) / 2
}
