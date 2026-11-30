import { AetherDice } from 'aether-dice'

const FRONT_SIDE = 0 // Three.js FrontSide (bundled by aether-dice).

// aether-dice 0.3.0 has no public label placement hook. Keep its face order,
// result mapping and physics, but put D4's numbers on the visible side faces.
export class TableDice extends AetherDice {
  _createDie(descriptor) {
    const die = super._createDie(descriptor)
    if (die.sides !== 4) return die

    const radius = this._radius(die.sides)
    const baseLabels = die.labels.slice()
    const faces = baseLabels.map((label) => ({ center: label.position.clone(), rotation: label.quaternion.clone() }))

    // Face order in 0.3.0 is 1–4. A bottom normal points away from its
    // opposite vertex; place that value near the vertex on all three incident faces.
    die.faceNormals.forEach((normal, bottom) => {
      const apex = normal.clone().multiplyScalar(-radius)
      let label = baseLabels[bottom]
      faces.forEach(({ center, rotation }, face) => {
        if (face === bottom) return
        if (!label) {
          label = this._makeLabel(bottom + 1, this.options.theme, radius, die.sides)
          die.labels.push(label) // AetherDice owns disposal on clear/destroy.
          die.group.add(label)
        }
        const towardApex = apex.clone().sub(center).applyQuaternion(rotation.clone().invert())
        label.position.copy(center).lerp(apex, 0.46)
        label.quaternion.copy(rotation)
        label.rotateZ(Math.atan2(-towardApex.x, towardApex.y))
        label.scale.setScalar(0.72)
        label.material.side = FRONT_SIDE
        label = null
      })
    })

    return die
  }
}