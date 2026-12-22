// The attributes a client's own game has on each entity, for versions up to 1.15.2 (578).
//
// Told of one that the entity lacks, these games make it up with a default below its least value, which throws: the
// player stays, but whatever follows in the packet is lost. No bot notices. Which entity class has which attribute was read from the
// calls that register them, in the jars of 1.8.9, 1.9 to 1.9.4, 1.11.2, 1.12, 1.12.2, 1.13.2, 1.14.4 and 1.15.2.
import { load } from '../../../tools/registries/lists.mjs'

const LAST = 578
// By who has it, with the first protocol that does.
const ALIVE = { 'generic.maxHealth': 47, 'generic.movementSpeed': 47, 'generic.knockbackResistance': 47, 'generic.armor': 107, 'generic.armorToughness': 108 }
const PLAYER = { 'generic.attackDamage': 47, 'generic.attackSpeed': 107, 'generic.luck': 107 }
const HORSE = { 'horse.jumpStrength': 47 }
const BIRD = { 'generic.flyingSpeed': 335 }
const HORSES = new Set(['EntityHorse', 'horse', 'donkey', 'mule', 'skeleton_horse', 'zombie_horse', 'llama', 'trader_llama'])
const BIRDS = new Set(['parrot', 'bee'])

/** Remembers what the server put in the world, and says what the game would make up. */
export class Attributes {
  constructor (protocol) {
    this.protocol = protocol
    this.others = new Map()
    this.types = protocol <= LAST ? load('entity_type').get(protocol).list : []
  }

  /** What is wrong with a packet of the play state, as a list of sentences. */
  faults (name, params) {
    if (this.protocol > LAST || !params) return []
    if (name === 'spawn_entity_living') this.others.set(params.entityId, HORSES.has(this.types[params.type]) ? HORSE : BIRDS.has(this.types[params.type]) ? BIRD : {})
    else if (name === 'login') this.others.set(params.entityId, PLAYER)
    else if (name === 'named_entity_spawn') this.others.set(params.entityId, PLAYER)
    if (name !== 'entity_update_attributes' && name !== 'update_attributes') return []
    const own = this.others.get(params.entityId) ?? {}
    return params.properties
      .filter(p => !(this.protocol >= (ALIVE[p.key] ?? own[p.key] ?? Infinity)))
      .map(p => `entity ${params.entityId} has no ${p.key} in this game`)
  }
}
