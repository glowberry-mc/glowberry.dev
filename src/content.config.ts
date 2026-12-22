import { defineCollection } from 'astro:content'
import { file, glob } from 'astro/loaders'
import { z } from 'astro/zod'

// A line is a sentence followed by the server commits behind it.
const lines = z.array(z.string().transform((line, context) => {
  const match = /^(.+)\.((?: [0-9a-f]{8})+)$/.exec(line)
  if (match) return { text: match[1], commits: match[2].trim().split(' ') }
  context.addIssue({ code: 'custom', message: 'End the line with a full stop and its commit ids' })
  return z.NEVER
})).default([])

// Written by hand for the days before the server used pull requests.
const updates = defineCollection({
  loader: glob({
    base: './src/updates',
    pattern: '*.yaml',
    generateId: ({ entry }) => z.iso.date().parse(entry.replace(/\.yaml$/, '')),
  }),
  schema: z.strictObject({ added: lines, changed: lines, fixed: lines }),
})

const groups = { feat: 'added', perf: 'changed', fix: 'fixed' } as const

// Every day since, from the titles that `pnpm updates` saves.
const pulls = defineCollection({
  loader: file('./src/pull-requests.json'),
  schema: z.object({
    date: z.iso.date(),
    title: z.string().transform((title, context) => {
      const match = /^(feat|perf|fix)(?:\([^)]+\))?!?: (.+)$/.exec(title)
      if (match) {
        // The Added heading already says it.
        const text = match[2].replace(/^add /, '')
        return { group: groups[match[1] as keyof typeof groups], text: text[0].toUpperCase() + text.slice(1) }
      }
      context.addIssue({ code: 'custom', message: `Not a conventional title: ${title}` })
      return z.NEVER
    }),
  }),
})

export const collections = { updates, pulls }
