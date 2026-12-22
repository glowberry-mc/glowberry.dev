import { defineCollection } from 'astro:content'
import { glob } from 'astro/loaders'
import { z } from 'astro/zod'

// One file per day, named after its date. Newest entries go first.
const updates = defineCollection({
  loader: glob({
    base: './src/updates',
    pattern: '*.yaml',
    generateId({ entry }) {
      const day = entry.replace(/\.yaml$/, '')
      return z.iso.date().parse(day)
    },
  }),
  schema: z.strictObject({
    entries: z.array(z.strictObject({
      title: z.string(),
      href: z.string().regex(/^(\/|https:\/\/)/).optional(),
      commits: z.array(z.string().regex(/^[0-9a-f]{8}$/)).default([]),
      note: z.string(),
    })).min(1),
  }),
})

export const collections = { updates }
