// The stages in the order they run. Each starts from a clean world and inventory, so the order
// only decides what a reader sees first.
import dig from './dig.js'
import refused from './refused.js'
import pickup from './pickup.js'
import drop from './drop.js'
import names from './names.js'
import place from './place.js'
import fire from './fire.js'
import text from './text.js'
import teleport from './teleport.js'
import substitute from './substitute.js'
import window from './window.js'
import use from './use.js'
import fight from './fight.js'
import swing from './swing.js'
import fastClicks from './fast-clicks.js'
import sneak from './sneak.js'
import effects from './effects.js'
import vitals from './vitals.js'
import worlds from './worlds.js'
import guesses from './guesses.js'

export const STAGES = [dig, refused, pickup, drop, names, place, fire, teleport, text, substitute, window, guesses, fastClicks, use, sneak, effects, vitals, worlds, fight, swing]
