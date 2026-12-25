import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { relativeMoves } from '../scripts/svg-path.mjs'

test('subpath starts become relative moves without rounding', () => {
  assert.equal(relativeMoves('M8 -4h7v7h-7ZM16 0h7v7h-7ZM16.35 -0.25h7v7h-7Z'), 'M8 -4h7v7h-7Zm8 4h7v7h-7Zm0.35 -0.25h7v7h-7Z')
})

test('the checked-in artwork keeps the form the hero script writes', async () => {
  for (const name of ['chunks', 'caves', 'layers']) {
    const svg = await readFile(`src/site/art/${name}.svg`, 'utf8')
    for (const [, d] of svg.matchAll(/ d="([^"]*)"/g)) assert.equal(d, relativeMoves(d), name)
  }
})
