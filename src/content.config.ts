import { defineCollection } from 'astro:content'
import { glob } from 'astro/loaders'
import { z } from 'astro/zod'

// A line is a sentence followed by the server commits behind it.
const lines = z.array(z.string().transform((line, context) => {
  const match = /^(.+\.)((?: [0-9a-f]{8})+)$/.exec(line)
  if (match) return { text: match[1], commits: match[2].trim().split(' ') }
  context.addIssue({ code: 'custom', message: 'End the line with a full stop and its commit ids' })
  return z.NEVER
})).min(1).optional()

// One file per day, named after its date.
const updates = defineCollection({
  loader: glob({
    base: './src/updates',
    pattern: '*.yaml',
    generateId: ({ entry }) => z.iso.date().parse(entry.replace(/\.yaml$/, '')),
  }),
  schema: z.strictObject({ added: lines, changed: lines, fixed: lines }),
})

export const collections = { updates }
