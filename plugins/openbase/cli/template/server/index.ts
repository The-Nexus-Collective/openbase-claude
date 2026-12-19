import { createWorker, defineAction } from '@openbase/app-sdk/server'
import app from '../openbase.app'

// Server actions run isolated inside OpenBase.one, as the person who calls them.
// They reach data only through ctx; there is no network, no filesystem and no secrets.
const stats = defineAction(
  app,
  { description: 'Counts all, done and open notes', effect: 'read' },
  async (_input, ctx) => {
    const notes = ctx.db.collection('notes')
    const [total, done] = await Promise.all([notes.count(), notes.count({ done: true })])
    return { total, done, open: total - done }
  },
)

export default createWorker(app, { actions: { stats } })
