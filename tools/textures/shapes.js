// Models of our own for the few items a game draws by code, for older games without that code:
// copper chests, golem statues, the piglin head, the decorated pot and the straw bed. They are put
// together of boxes, and show the newest client's own textures for them.
import { bare, copy, text } from './files.js'

const SIDES = ['down', 'up', 'north', 'south', 'west', 'east']

/**
 * An element for a box as the game's own code has it: `at` and `size`, and the corner `uv` of its net
 * on a texture of `sheet` pixels. `turned`: it is drawn with y down, and gets turned the right way up
 * around the x axis, so that its front, to the north, comes to the south.
 */
function box (texture, sheet, [u, v], at, size, { turned = false, grow = 0, sides = SIDES, turn } = {}) {
  const [w, h, d] = size
  // The net: where each side lies on the texture, as left, top, right, bottom.
  const net = {
    down: [u + d, v, u + d + w, v + d],
    up: [u + d + w, v + d, u + 2 * w + d, v],
    west: [u, v + d, u + d, v + d + h],
    north: [u + d, v + d, u + d + w, v + d + h],
    east: [u + d + w, v + d, u + 2 * d + w, v + d + h],
    south: [u + 2 * d + w, v + d, u + 2 * d + 2 * w, v + d + h]
  }
  // The same as a block model counts, from the top left corner of a side as one looks at it. The net
  // has a side's first row at the lowest y.
  const upright = {
    down: ([l, t, r, b]) => [l, t, r, b],
    up: ([l, t, r, b]) => [l, t, r, b],
    west: ([l, t, r, b]) => [r, b, l, t],
    north: ([l, t, r, b]) => [r, b, l, t],
    east: ([l, t, r, b]) => [r, b, l, t],
    south: ([l, t, r, b]) => [r, b, l, t]
  }
  const over = { down: 'up', up: 'down', north: 'south', south: 'north', west: 'west', east: 'east' }
  const faces = {}
  for (const side of sides) {
    const from = turned ? over[side] : side
    let [l, t, r, b] = upright[from](net[from])
    // Turned around the x axis a side is seen upside down, and left and right change places too.
    if (turned) [l, t, r, b] = 'down up'.includes(side) ? [l, t, r, b] : [r, b, l, t]
    faces[side] = { uv: [l, t, r, b].map(n => round(n * 16 / sheet)), texture: `#${texture}` }
  }
  const low = turned ? [at[0], -at[1] - h, -at[2] - d] : at
  return {
    from: low.map(n => round(n - grow)),
    to: low.map((n, i) => round(n + size[i] + grow)),
    faces,
    ...(turn && { rotation: turn })
  }
}

const round = n => Math.round(n * 1000) / 1000
const moved = (by, elements) => elements.map(e => ({
  ...e,
  from: e.from.map((n, i) => round(n + by[i])),
  to: e.to.map((n, i) => round(n + by[i])),
  ...(e.rotation && { rotation: { ...e.rotation, origin: e.rotation.origin.map((n, i) => n + by[i]) } })
}))

// How a thing with its front to the south is held and shown: `size` in the hand and on the ground,
// `up` for one that isn't centred in its block.
const display = (gui, size, up = 0) => ({
  gui: { rotation: [30, 45, 0], translation: [0, up * gui, 0], scale: [gui, gui, gui] },
  ground: { translation: [0, 3, 0], scale: [size, size, size] },
  fixed: { rotation: [0, 180, 0], translation: [0, up / 2, 0], scale: [0.5, 0.5, 0.5] },
  thirdperson_righthand: { rotation: [75, 315, 0], translation: [0, 2.5, 0], scale: [size * 1.5, size * 1.5, size * 1.5] },
  firstperson_righthand: { rotation: [0, 315, 0], translation: [0, up / 2, 0], scale: [0.4, 0.4, 0.4] }
})

const BUILD = {
  chest: {
    textures: model => ({ all: `entity/chest/${bare(model.texture)}` }),
    elements: () => [
      box('all', 64, [0, 19], [1, 0, 1], [14, 10, 14]),
      box('all', 64, [0, 0], [1, 9, 1], [14, 5, 14]),
      box('all', 64, [0, 0], [7, 7, 15], [2, 4, 1])
    ],
    display: display(0.625, 0.25)
  },
  copper_golem_statue: {
    textures: model => ({ all: bare(model.texture).replace(/^textures\/|\.png$/g, '') }),
    elements: () => {
      const part = (uv, at, size) => box('all', 64, uv, at, size, { turned: true })
      return moved([8, 0, 8], [
        part([0, 15], [-4, -11, -3], [8, 6, 6]),
        part([0, 0], [-4, -16, -5], [8, 5, 10]),
        part([56, 0], [-1, -13, -6], [2, 3, 2]),
        part([37, 8], [-1, -20, -1], [2, 4, 2]),
        part([37, 0], [-2, -24, -2], [4, 4, 4]),
        part([36, 16], [-7, -12, -2], [3, 10, 4]),
        part([50, 16], [4, -12, -2], [3, 10, 4]),
        part([0, 27], [-4, -5, -2], [4, 5, 4]),
        part([16, 27], [0, -5, -2], [4, 5, 4])
      ])
    },
    display: display(0.55, 0.3, -4)
  },
  head: {
    textures: model => ({ all: `entity/${model.kind}/${model.kind}` }),
    elements: model => {
      if (model.kind !== 'piglin') throw new Error(`no shape for the head of ${model.kind}`)
      const part = (uv, at, size, more) => box('all', 64, uv, at, size, { turned: true, ...more })
      const ear = angle => ({ turn: { origin: [Math.sign(angle) * 4.5, 6, 0], axis: 'z', angle } })
      return moved([8, 0, 8], [
        part([0, 0], [-5, -8, -4], [10, 8, 8]),
        part([31, 1], [-2, -4, -5], [4, 4, 1]),
        part([2, 4], [2, -2, -5], [1, 2, 1]),
        part([2, 0], [-3, -2, -5], [1, 2, 1]),
        part([51, 6], [4.5, -6, -2], [1, 5, 4], ear(22.5)),
        part([39, 6], [-5.5, -6, -2], [1, 5, 4], ear(-22.5))
      ])
    },
    display: display(1, 0.5, 4)
  },
  decorated_pot: {
    textures: () => ({ base: 'entity/decorated_pot/decorated_pot_base', side: 'entity/decorated_pot/decorated_pot_side' }),
    elements: () => [
      {
        from: [1, 0, 1],
        to: [15, 16, 15],
        faces: {
          down: { uv: [0, 6.5, 7, 13.5], texture: '#base' },
          up: { uv: [7, 6.5, 14, 13.5], texture: '#base' },
          ...Object.fromEntries(['north', 'south', 'west', 'east'].map(s => [s, { uv: [1, 0, 15, 16], texture: '#side' }]))
        }
      },
      ...moved([0, 37, 16], [
        box('base', 32, [0, 0], [4, 17, 4], [8, 3, 8], { turned: true, grow: -0.1 }),
        box('base', 32, [0, 5], [5, 20, 5], [6, 1, 6], { turned: true, grow: 0.2, sides: SIDES.slice(2) })
      ])
    ],
    display: display(0.6, 0.25)
  }
}

// A box with its net laid out as in the newest client's block models, which is another way round.
function block (texture, sheet, [u, v], from, [w, h, d]) {
  const net = {
    down: [u + d + 2 * w, v, u + d + w, v + d],
    up: [u + d + w, v + d, u + d, v],
    north: [u + d, v + d, u + d + w, v + d + h],
    south: [u + 2 * d + w, v + d, u + 2 * d + 2 * w, v + d + h],
    west: [u + d + w, v + d, u + 2 * d + w, v + d + h],
    east: [u, v + d, u + d, v + d + h]
  }
  const faces = Object.fromEntries(SIDES.map(s => [s, { uv: net[s].map(n => n * 16 / sheet), texture: `#${texture}` }]))
  return { from, to: [from[0] + w, from[1] + h, from[2] + d], faces }
}

// The straw bed is two block models, and only games from 26.1 on can move one behind the other.
const STRAW_BED = {
  textures: { all: 'block/straw_bed', particle: 'block/straw_bed_particle' },
  elements: [
    block('all', 64, [0, 25], [0, 0, -16], [16, 4, 16]),
    block('all', 64, [0, 13], [0, 0, 0], [16, 4, 8]),
    block('all', 64, [0, 0], [0, 0, 8], [16, 5, 8])
  ],
  display: {
    gui: { rotation: [30, 160, 0], translation: [2, 3, 0], scale: [0.53, 0.53, 0.53] },
    ground: { translation: [0, 1, 2], scale: [0.25, 0.25, 0.25] },
    fixed: { rotation: [270, 0, 0], translation: [0, 4, -3], scale: [0.5, 0.5, 0.5] },
    thirdperson_righthand: { rotation: [30, 160, 0], translation: [0, 3, -2], scale: [0.23, 0.23, 0.23] },
    firstperson_righthand: { rotation: [30, 160, 0], translation: [0, 3, 0], scale: [0.38, 0.38, 0.38] }
  }
}

/** The name of a model of ours for item `name`, whose definition has it drawn by code, or null. */
export function shape (files, name, model) {
  if (name === 'straw_bed') {
    for (const t of Object.values(STRAW_BED.textures)) files.texture(t)
    files.put('assets/refract/models/item/straw_bed.json', text(STRAW_BED))
    return 'refract:item/straw_bed'
  }
  if (model.type === 'minecraft:select') return shape(files, name, model.fallback)
  if (model.type !== 'minecraft:special') return null
  const kind = bare(model.model.type)
  const build = BUILD[kind]
  if (!build) throw new Error(`${name} is drawn by code (${kind}) and has no shape in shapes.js`)
  const textures = Object.entries(build.textures(model.model)).map(([key, file]) => [key, file, file.split('/').slice(1).join('_')])
  for (const [, file, own] of textures) files.put(`assets/refract/textures/item/${own}.png`, copy(`textures/${file}.png`))
  const own = textures[0][2]
  files.put(`assets/refract/models/item/${own}.json`, text({
    textures: Object.fromEntries([...textures.map(([key,, t]) => [key, `refract:item/${t}`]), ['particle', `#${textures[0][0]}`]]),
    elements: build.elements(model.model),
    display: build.display
  }))
  return `refract:item/${own}`
}
