// Where a text in the chat is on the screen of a 1.8 client, to point at it. The client logs every line it
// shows, so the log says what is there, and the game's own widths say where.

import { GUI_SCALE } from './client.js'

// How many of the interface's own pixels a letter takes in Minecraft's font, the space after it included.
const WIDTHS = Object.fromEntries(Object.entries({
  2: '!\',.:;i|',
  3: '`l',
  4: ' It[]',
  5: '"()*<>fk{}',
  7: '@~'
}).flatMap(([width, letters]) => [...letters].map(l => [l, Number(width)])))
// The apostrophe is one wider than the comma.
WIDTHS['\''] = 3

const CHAT_WIDTH = 320

export const widthOf = (text) => [...text].reduce((sum, letter) => sum + (WIDTHS[letter] ?? 6), 0)

/** The rows `text` takes in the chat: broken at spaces, as the game does it. */
export function rowsOf (text) {
  const rows = []
  let row = ''
  for (const word of text.split(' ')) {
    const longer = row ? `${row} ${word}` : word
    if (row && widthOf(longer) > CHAT_WIDTH) {
      rows.push(row)
      row = word
    } else row = longer
  }
  return [...rows, row]
}

/** The middle of `label` in the newest line that has it, on the screen. `log` is the client's log. */
export function chatPoint (display, log, label) {
  const rows = log.map(line => /\[CHAT\] (.*)$/.exec(line)?.[1]).filter(text => text !== undefined).flatMap(rowsOf)
  const at = rows.findLastIndex(row => row.includes(label))
  if (at < 0) throw new Error(`the chat has no ${label}`)
  const above = rows.length - 1 - at
  if (above > 18) throw new Error(`${label} has gone up out of the chat`)
  const row = rows[at]
  const x = 2 + widthOf(row.slice(0, row.indexOf(label))) + widthOf(label) / 2
  // The newest row ends 27 pixels over the bottom, and each is 9 high.
  const y = display.height / GUI_SCALE - 27 - 9 * above - 4
  return [x * GUI_SCALE, y * GUI_SCALE]
}
