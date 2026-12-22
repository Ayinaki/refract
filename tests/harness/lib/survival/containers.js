// What the container stages share: opening a window, reading what it shows against what the server
// has, and clicking in it.
import { serverStack } from './server.js'
import { clientStack, describe, stackProblems } from './items.js'
import { component, languageOf, plainText, rawKeys } from './text.js'
import { spot } from './context.js'

/** The menu a client of this version should open for the server's, or null for none. */
export function shownMenu (protocol, menu) {
  const before = (version, other) => protocol < version ? other : menu
  switch (menu) {
    case 'shulker_box': return before(315, 'generic_9x3')
    case 'blast_furnace':
    case 'smoker': return before(477, 'furnace')
    case 'grindstone':
    case 'cartography_table': return before(477, 'anvil')
    // Older clients read the book in their hand, without a window.
    case 'lectern': return before(477, null)
    // A chest whose lower rows are what can be made.
    case 'loom':
    case 'stonecutter': return before(477, 'generic_9x6')
    // The older smithing table has no slot for the template, and the oldest clients have no such table.
    case 'smithing': return before(762, 'hopper')
    case 'crafter_3x3': return before(765, 'generic_3x3')
    case 'jukebox': return before(778, 'generic_9x3')
    default: return menu
  }
}

/** Reads faults the window model found, such as more slots than the client has. */
export function screenFaults (ctx, what) {
  const { screens } = ctx.client
  for (const f of [...screens.faults.splice(0), ...(screens.current?.faults.splice(0) ?? [])]) ctx.problem(`${what}: ${f}`)
}

/**
 * Waits for the window `open()` should bring and checks its type and title. Returns the Screen, or
 * null with a problem recorded. `kind` null means the client has no such window: then it must stay
 * without one.
 */
export async function openScreen (ctx, what, open, { kind, title = null }) {
  const { client } = ctx
  const { opened } = client.screens
  await open()
  if (kind === null) {
    await ctx.idle(800)
    screenFaults(ctx, what)
    if (client.screens.opened !== opened) ctx.problem(`${what}: a ${client.screen?.kind} window opened, which this version cannot use for it`)
    return null
  }
  const screen = await ctx.until(() => client.screens.opened !== opened && client.screen?.filled ? client.screen : null, 3000)
  screenFaults(ctx, what)
  if (!screen) {
    ctx.problem(`${what}: ${client.screens.opened === opened ? 'no window opened' : 'the window opened without its contents'}`, ctx.packets(/window|slot/))
    return client.screen
  }
  if (screen.kind !== kind) ctx.problem(`${what}: opens as ${screen.kind}, not ${kind}`)
  checkTitle(ctx, what, screen, title)
  return screen
}

function checkTitle (ctx, what, screen, title) {
  if (screen.kind === 'horse' && ctx.protocol >= 477) return
  const language = languageOf(ctx.protocol)
  for (const k of rawKeys(screen.title, ctx.protocol, language)) ctx.problem(`${what}: the title shows the key ${k.key}`)
  const tree = component(screen.title)
  const shown = plainText(tree).replace(/<([^>]+)>/g, (all, key) => language?.[key] ?? tree.fallback ?? all)
  if (!shown.trim()) ctx.problem(`${what}: the window has no title`)
  if (title && shown !== title) ctx.problem(`${what}: the title is "${shown}", not "${title}"`)
}

/** Puts a block entity down and opens it. */
export async function openBlock (ctx, pos, block, menu, { title } = {}) {
  await ctx.put(pos, block)
  const what = block.replace(/[[{].*$/, '')
  return openScreen(ctx, what, () => ctx.client.use(pos), { kind: shownMenu(ctx.protocol, menu), title })
}

/**
 * Differences between the server's container and the open window. `parts` are the blocks that hold
 * its slots, in order, as `{ pos, slots }`, and `hide` the server slots this client has no place for.
 */
export async function containerDiff (ctx, screen, parts, hide = []) {
  const out = []
  let first = 0
  for (const { pos, slots } of parts) {
    const items = await ctx.server.items(pos)
    let n = first
    for (let slot = 0; slot < slots; slot++) {
      if (hide.includes(slot)) continue
      for (const p of stackProblems(ctx.protocol, items.get(slot) ?? null, screen.read(n))) out.push(`container slot ${slot}: ${p}`)
      n++
    }
    first = n
  }
  const own = await ctx.server.inventory()
  for (let slot = 9; slot < 45; slot++) {
    for (const p of stackProblems(ctx.protocol, own[slot], screen.read(screen.at(slot)))) out.push(`slot ${slot}: ${p}`)
  }
  return out
}

const show = (ctx, raw) => { const s = clientStack(ctx.protocol, raw); return s ? `${s.count} ${s.name ?? s.id}` : 'nothing' }
const picture = (ctx, screen) => [...screen.view().map(s => show(ctx, s)), show(ctx, ctx.client.cursor())]

/**
 * Does something in a window, then waits until the client and the server agree. `exact` also asks
 * that the server did what the client had shown at once.
 */
export async function act (ctx, what, screen, parts, fn, { hide, exact = true, ms = 1500 } = {}) {
  await fn()
  const want = picture(ctx, screen)
  let diff
  await ctx.idle(150)
  await ctx.until(async () => (diff = await containerDiff(ctx, screen, parts, hide)).length === 0, ms)
  await ctx.idle(100)
  if (ctx.client.screen !== screen && screen.id !== 0) { ctx.problem(`${what}: the window is gone`); return false }
  for (const d of diff) ctx.problem(`${what}: ${d}`)
  if (exact && !diff.length) {
    const got = picture(ctx, screen)
    const n = got.findIndex((s, i) => s !== want[i])
    if (n >= 0) ctx.problem(`${what}: the client showed ${want[n]} ${n === got.length - 1 ? 'on the cursor' : `in window slot ${n}`}, and the server left ${got[n]}`)
  }
  return !diff.length
}

/** Everything the player and the given blocks hold, by item, with the drops nearby. */
export async function holdings (ctx, blocks = []) {
  const total = {}
  const add = s => { if (s) total[s.name] = (total[s.name] ?? 0) + s.count }
  for (const s of await ctx.server.inventory()) add(s)
  for (const s of await ctx.server.drops()) add(s)
  for (const pos of blocks) for (const s of (await ctx.server.items(pos)).values()) add(s)
  return Object.fromEntries(Object.entries(total).sort())
}

/** Closes the window and checks that nothing was lost or made: `before` is from `holdings`. */
export async function closeChecked (ctx, what, before, blocks) {
  ctx.client.closeWindow()
  await ctx.idle(400)
  const after = await holdings(ctx, blocks)
  if (JSON.stringify(after) !== JSON.stringify(before)) ctx.problem(`${what}: had ${JSON.stringify(before)}, has ${JSON.stringify(after)} after closing`)
}

export { clientStack, describe, serverStack, spot }
