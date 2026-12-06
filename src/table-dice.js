import { AetherDice } from 'aether-dice'
import { skinColors } from './dice-skins.js'

const FRONT_SIDE = 0 // Three.js FrontSide (bundled by aether-dice).

function settledFace(die) {
  const rotation = die.group.getWorldQuaternion(die.group.quaternion.clone())
  const direction = die.sides === 4 ? -1 : 1
  const normal = die.faceNormals[0].clone()
  let best = -Infinity
  let face = 0
  die.faceNormals.forEach((n, index) => {
    const alignment = normal.copy(n).applyQuaternion(rotation).y * direction
    if (alignment <= best) return
    best = alignment
    face = index
  })
  return face
}

function printApex(die, face, camera) {
  const bottom = die.faceNormals[face]
  const positions = die.geometry.getAttribute('position')
  // One projection for all three incident faces: their common vertices get
  // identical UVs, so the glyph is continuous across the physical creases.
  const project = (point) => {
    const p = die.group.localToWorld(point.clone()).project(camera)
    p.x *= camera.aspect // equal horizontal and vertical units on the canvas
    return p
  }
  const points = Array.from({ length: positions.count }, (_, i) => bottom.clone().fromBufferAttribute(positions, i))
  const base = []
  for (const point of points) {
    if (point.dot(bottom) > 0 && !base.some((p) => p.equals(point))) base.push(point)
  }
  const triangle = base.map(project)
  const center = triangle[0].clone().add(triangle[1]).add(triangle[2]).divideScalar(3)
  const apex = project(points.find((point) => point.dot(bottom) < 0))
  // Keep the ink near the true apex, nudged inward when perspective pushes it
  // toward an edge. Fit a square without using the apparent highest corner.
  const anchor = apex.clone().lerp(center, 0.42)
  const inset = (p) => Math.min(...triangle.map((a, i) => {
    const b = triangle[(i + 1) % 3]
    const x = b.x - a.x, y = b.y - a.y
    const side = (q) => x * (q.y - a.y) - y * (q.x - a.x)
    return side(p) * Math.sign(side(center)) / (Math.abs(x) + Math.abs(y))
  }))
  const centerInset = inset(center)
  if (inset(anchor) < centerInset * 0.72) anchor.lerp(center, 0.5)
  // AetherDice's single-digit ink fits in the middle 64% of its transparent texture.
  const size = 2 * inset(anchor) / 0.64
  const geometry = die.geometry.clone()
  const uv = geometry.getAttribute('uv')
  for (let i = 0; i < points.length; i += 3) {
    const underside = points.slice(i, i + 3).every((p) => p.dot(bottom) > 0)
    for (let j = i; j < i + 3; j++) {
      const p = project(points[j])
      uv.setXY(j, underside ? 0 : 0.5 + (p.x - anchor.x) / size, underside ? 0 : 0.5 + (p.y - anchor.y) / size)
    }
  }

  const label = die.labels[face]
  label.geometry.dispose()
  label.geometry = geometry // same shell as the body; the label material offsets its depth
  label.position.set(0, 0, 0)
  label.quaternion.identity()
  die.labels.forEach((mark) => { mark.visible = mark === label })
}

function orientTopMark(label, camera) {
  const rotation = label.getWorldQuaternion(label.quaternion.clone()).invert()
  const up = label.position.clone().set(0, 1, 0).transformDirection(camera.matrixWorld).applyQuaternion(rotation)
  label.rotateZ(Math.atan2(-up.x, up.y))
}

// aether-dice 0.3.0 has no public label placement API. Keep its geometry, font
// textures, result mapping and physics; change only the settled die-body ink.
export class TableDice extends AetherDice {
  constructor(options) {
    super(options)
    this.on('rollComplete', () => {
      if (!this._scene) return // no WebGL fallback
      const { camera } = this._scene
      for (const die of this._dice) {
        const face = settledFace(die)
        if (die.sides === 4) {
          printApex(die, face, camera)
        } else if (die.sides === 6 || face === 5 || face === 8) {
          // The supported top-reading dice number faces in order (index + 1).
          // Turn the factory 6./9. ink in its own plane, not the settled die.
          orientTopMark(die.labels[face], camera)
        }
      }
      this._scene.renderOnce() // also repaint the reduced-motion (one-shot) path
    })
  }

  /** @param {{ sides: number }[]} dice @param {{ results: number[] }} options @param {unknown} skin */
  async rollWithSkin(dice, options, skin) {
    // 0.3.0 has no public setTheme/per-roll theme API. Only _createDie reads
    // these two fields; each die gets its own ink texture, disposed by clear().
    // Keep the scene and its original lighting/physics. The UI serializes rolls.
    const theme = this.options.theme
    this.options.theme = { ...theme, ...skinColors(skin) }
    try {
      return await super.roll(dice, options)
    } finally {
      this.options.theme = theme
    }
  }

  _createDie(descriptor) {
    const die = super._createDie(descriptor)
    if (die.sides === 4) for (const mark of die.labels) mark.material.side = FRONT_SIDE
    return die
  }
}