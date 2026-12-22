// Which of a client's blocks a newer one goes as when it has Refract's resource pack, from the engine's own table.
import { blocks, stateOf, statesOf } from '../../../tools/textures/data.js'
import { shownOn } from '../../../tools/textures/shown.js'

/** The number in 26.4 of a block as a command has it. What it leaves out is as the game places it. */
export function stateId (text) {
  const [, name, list] = /^([^[]+)(?:\[(.*)\])?$/.exec(text)
  const [, usual] = stateOf(blocks.get(name).defaultState)
  return statesOf(name, { ...usual, ...Object.fromEntries((list ?? '').split(',').filter(Boolean).map(p => p.split('='))) })[0][0]
}

/** What `protocol` gets for each state its pack changes, as 26.4's numbers. */
export function looksOf (protocol) {
  const { looks, real } = shownOn(protocol)
  return new Map([...looks, ...real])
}

/** Whether a client's block is 26.4's state `id`, by its name and those properties that the client's version has too. */
export function isState (seen, id) {
  if (!seen) return false
  const [name, props] = stateOf(id)
  return seen.name === name && Object.entries(props).every(([key, value]) => !(key in seen.props) || String(seen.props[key]) === value)
}
