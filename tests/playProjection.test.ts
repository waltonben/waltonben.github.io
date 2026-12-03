import assert from 'node:assert/strict'
import test from 'node:test'
import { projectTile, wrapPosition } from '../app/utils/playProjection.ts'

test('panning wraps in either direction without a seam', () => {
  const span = 2016
  for(const value of [-100_000, -2017, -1008, -1, 0, 1, 1007, 2017, 100_000]) {
    const wrapped = wrapPosition(value, span)
    assert.ok(wrapped >= -span / 2 && wrapped < span / 2)
    assert.equal(wrapPosition(value + span * 3, span), wrapped)
    assert.equal(wrapPosition(value - span * 3, span), wrapped)
  }
})

test('fisheye tiles stay inside the gallery and get smaller towards its edge', () => {
  const radius = 300
  assert.deepEqual(projectTile(0, 0, radius), { x: 0, y: 0, scale: 1, distance: 0 })
  let lastScale = 1
  for(const distance of [1, 50, 224, 448, 896, 1_000_000]) {
    const result = projectTile(distance, distance, radius)
    assert.ok(Number.isFinite(result.x) && Number.isFinite(result.y))
    assert.ok(Math.hypot(result.x, result.y) <= radius + 1e-9)
    assert.ok(result.scale >= 0 && result.scale < lastScale)
    lastScale = result.scale
  }
})

test('projection is symmetric when dragging across the centre', () => {
  const right = projectTile(224, 112, 300)
  const left = projectTile(-224, -112, 300)
  assert.equal(left.x, -right.x)
  assert.equal(left.y, -right.y)
  assert.equal(left.scale, right.scale)
})
