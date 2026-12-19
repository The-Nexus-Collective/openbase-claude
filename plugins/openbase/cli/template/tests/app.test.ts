import { describe, expect, it } from 'vitest'
import { createTestClient } from '@openbase/app-sdk/testing'
import app from '../openbase.app'

// `openbase test` runs this suite against your deployed preview build in a
// fresh, empty test environment. Nothing here touches preview or live data.
// Each test names the design scenario it proves.
describe('notes', () => {
  const client = createTestClient(app)

  it('[S1] creates, updates and lists notes', async () => {
    const created = await client.collection('notes').insert({ title: 'First note', done: false })
    expect(created.title).toBe('First note')

    await client.collection('notes').update(created.id, { done: true })
    const all = await client.collection('notes').list()
    expect(all).toHaveLength(1)
    expect(all[0]?.done).toBe(true)
  })

  it('[S2] reports stats through a server action', async () => {
    const stats = await client.action<{ total: number; done: number; open: number }>('stats')
    expect(stats).toEqual({ total: 1, done: 1, open: 0 })
  })

  it('[S3] rejects a title longer than 200 characters', async () => {
    await expect(client.collection('notes').insert({ title: '' + 'x'.repeat(201) })).rejects.toThrow(/validation/i)
  })
})
