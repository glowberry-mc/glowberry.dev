import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import { checkDist } from '../scripts/check-dist.mjs'

test('production output rejects extra files, directories and links at allowed paths', async t => {
  const root = await mkdtemp(join(tmpdir(), 'glowberry-output-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  for (const dir of ['demo', 'demo-assets', 'cache', 'dist-test']) await mkdir(join(root, dir))
  for (const file of ['server.jar', 'demo/seed42.png', 'demo/manifest.json', 'demo/world.wasm', 'demo-assets/extra.12345678.js']) {
    await writeFile(join(root, file), '')
  }
  await symlink('../server.jar', join(root, 'demo/server.wasm'))
  await assert.rejects(checkDist({ dir: pathToFileURL(root) }), {
    message: [
      'Unexpected production output in dist', 'cache', 'demo-assets/extra.12345678.js',
      'demo/manifest.json', 'demo/seed42.png', 'demo/server.wasm', 'demo/world.wasm', 'dist-test', 'server.jar',
    ].join('\n'),
  })
})
