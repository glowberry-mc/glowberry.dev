import assert from 'node:assert/strict'
import { glob, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import domino from '@mixmark-io/domino'
import { checkDist } from '../scripts/check-dist.mjs'

test('production output rejects extra files, directories and links at allowed paths', async t => {
  const root = await mkdtemp(join(tmpdir(), 'glowberry-output-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  for (const dir of ['demo', 'demo-assets', 'cache', 'dist-test']) await mkdir(join(root, dir))
  for (const file of ['server.jar', 'file.class', 'data.zip', 'demo/seed42.png', 'demo/manifest.json', 'demo/world.wasm', 'demo-assets/extra.12345678.js', 'demo-assets/grain.12345678.png']) {
    await writeFile(join(root, file), '')
  }
  await symlink('../server.jar', join(root, 'demo/server.wasm'))
  await assert.rejects(checkDist({ dir: pathToFileURL(root) }), {
    message: [
      'Unexpected production output in dist', 'cache', 'data.zip', 'demo-assets/extra.12345678.js', 'demo-assets/grain.12345678.png',
      'demo/manifest.json', 'demo/seed42.png', 'demo/server.wasm', 'demo/world.wasm', 'dist-test', 'file.class', 'server.jar',
    ].join('\n'),
  })
})

test('the production build requires all reviewed modules', async t => {
  const root = await mkdtemp(join(tmpdir(), 'glowberry-modules-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  await mkdir(join(root, 'demo'))
  const dir = pathToFileURL(root)
  await assert.rejects(checkDist({ dir }), { code: 'ENOENT' })
  for (const name of ['light', 'redstone', 'server', 'server-threaded']) {
    await writeFile(join(root, 'demo', name + '.wasm'), 'unexpected payload')
  }
  await assert.rejects(checkDist({ dir }), /Unreviewed WebAssembly module/)
})

test('the sitemap and agent guide cover every built page with matching canonical links', async () => {
  const sitemap = await readFile('dist/sitemap.xml', 'utf8')
  const guide = await readFile('dist/llms.txt', 'utf8')
  const titles = new Set()
  const descriptions = new Set()
  const urls = []
  assert.match(await readFile('dist/robots.txt', 'utf8'), /^Sitemap: https:\/\/glowberry\.dev\/sitemap\.xml$/m)
  for await (const path of glob('**/index.html', { cwd: 'dist' })) {
    const url = 'https://glowberry.dev/' + path.slice(0, -'index.html'.length)
    const document = domino.createDocument(await readFile('dist/' + path, 'utf8'))
    assert.equal(document.querySelector('link[rel=canonical]').getAttribute('href'), url)
    assert.equal(document.querySelector('link[rel=alternate]').getAttribute('href'), url + 'index.md')
    const description = document.querySelector('meta[name=description]').content
    assert.ok(document.title && description)
    titles.add(document.title)
    descriptions.add(description)
    urls.push(url)
    assert.ok(guide.includes(`[${document.title}](${url}index.md)`))
    const markdown = await readFile('dist/' + path.replace(/html$/, 'md'), 'utf8')
    assert.ok(markdown.includes(`[Original page](${url})`))
    for (const code of document.querySelectorAll('main pre code')) assert.ok(markdown.includes(code.textContent))
  }
  assert.deepEqual(Array.from(sitemap.matchAll(/<loc>(.*?)<\/loc>/g), match => match[1]), urls.sort())
  assert.equal(titles.size, urls.length)
  assert.equal(descriptions.size, urls.length)
})
