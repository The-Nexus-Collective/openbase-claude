import { defineApp, defineCollection, f } from '@openbase/app-sdk'

// The data model of your app. OpenBase.one validates every write against it.
// Add fields freely; renaming or removing a field does not migrate old records.
// Without `writes: 'direct'` records change only through server actions and
// transitions; keep it only where people edit records freely on their screens.
export const notes = defineCollection({
  label: 'Notes',
  classification: 'internal',
  writes: 'direct',
  fields: {
    title: f.string({ required: true, maxLength: 200, label: 'Title' }),
    body: f.text({ label: 'Body' }),
    done: f.boolean({ label: 'Done' }),
  },
})

export default defineApp({
  name: '__APP_NAME__',
  // The language the app is written in: its strings/ and store page have it.
  language: 'en',
  description: 'Built with Cursor on OpenBase.one',
  icon: 'sparkles',
  collections: { notes },
})
