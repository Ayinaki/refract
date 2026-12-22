import { at } from '../context.js'
import { openBlock, screenFaults } from '../containers.js'

const page = t => `{raw:"${t}"}`

export default {
  name: 'lectern',
  timeoutMs: 40000,
  async run (ctx) {
    const { server, client } = ctx
    const pos = at(0, 0, 2)
    const book = `{Page:0,Book:{id:"minecraft:written_book",count:1,components:{"minecraft:written_book_content":{title:{raw:"Tale"},author:"Someone",pages:[${['one', 'two', 'three'].map(page).join(',')}]}}}}`
    const screen = await openBlock(ctx, pos, `lectern[facing=south,has_book=true]${book}`, 'lectern')
    if (!screen) {
      // No window: the book opens in the hand, which then is as it was.
      const pages = raw => ctx.client.stack(raw)?.nbt?.value.pages?.value.value.length ?? 0
      if (!await ctx.until(() => client.read.length, 1500)) ctx.problem('the book on the lectern never opened')
      else if (pages(client.read[0]) !== 3) ctx.problem(`the client opened ${ctx.shownRaw(client.read[0])} with ${pages(client.read[0])} pages, not a book with 3`)
      await ctx.compare(300)
      // The player must still be able to do other things.
      await ctx.put(at(2, 0, 2), 'chest[facing=south]')
      ctx.touched.clear()
      await openBlock(ctx, at(2, 0, 2), 'chest[facing=south]', 'generic_9x3')
      client.closeWindow()
      return { opened: false }
    }
    if (!/written_book/.test(ctx.shownRaw(screen.read(0)))) ctx.problem(`the lectern shows ${ctx.shownRaw(screen.read(0))}, not a written book`)
    const press = n => client.write('enchant_item', { windowId: screen.id, enchantment: n })
    press(2)
    if (!await ctx.until(() => screen.props.get(0) === 1, 1500)) ctx.problem(`turning the page shows page ${screen.props.get(0)}, not 1`)
    if (await server.blockData(pos, 'Page') !== 1) ctx.problem(`the server's lectern is on page ${await server.blockData(pos, 'Page')}, not 1`)
    press(3)
    if (!await ctx.until(async () => await server.count('written_book') === 1, 1500)) ctx.problem('taking the book gave none')
    client.closeWindow()
    screenFaults(ctx, 'lectern')
    return { opened: true }
  }
}
