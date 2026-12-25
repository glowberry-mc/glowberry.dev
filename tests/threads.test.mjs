import assert from 'node:assert/strict'
import test from 'node:test'
import {readFile, readdir} from 'node:fs/promises'
import {chromium} from 'playwright'
import {tail} from '../src/demo/jar.ts'

test('shared and serial workers return identical seed 42 map blocks', {timeout: 240000}, async t => {
  const jar = await readFile(process.env.GLOWBERRY_SERVER_JAR ?? '../patina/data/server-26.4.jar')
  const script = (await readdir('dist/demo-assets')).find(name => name.startsWith('server.worker-'))
  assert.ok(script)
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const context = await browser.newContext()
  const page = await context.newPage()
  page.on('console', message => console.log(message.text()))
  let isolated = false
  await context.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.hostname === 'piston-data.mojang.com') {
      return route.fulfill({status:206, body:jar.subarray(tail.first,tail.last+1), headers:{'access-control-allow-origin':'*'}})
    }
    if (url.origin !== 'https://demo.test') return route.abort()
    const headers = isolated ? {'cross-origin-opener-policy':'same-origin','cross-origin-embedder-policy':'require-corp'} : {}
    if (url.pathname === '/') return route.fulfill({headers, contentType:'text/html', body:'<!doctype html>'})
    return route.fulfill({headers, path:'dist'+url.pathname})
  })
  const radius = Number(process.env.SERVER_RADIUS ?? 2)
  async function generate(shared) {
    isolated = shared
    await page.goto('https://demo.test/')
    return page.evaluate(({script, radius, shared}) => new Promise((resolve, reject) => {
      const server = new Worker('/demo-assets/'+script, {type:'module'})
      const hashes = []
      let mode, start, joined, ticks = 0
      server.onerror = e => reject(new Error(e.message))
      server.onmessage = ({data}) => {
        if (data.type === 'error') return reject(new Error(data.message))
        if (data.type === 'region') start = performance.now()
        if (data.type === 'log' && data.message.startsWith('Generating terrain')) {
          mode = data.message
          console.log(mode)
        }
        if (data.type === 'stats') ticks = data.stats.ticks
        if (data.type !== 'chunk') return
        if (data.restored) return reject(new Error('Expected freshly generated chunks'))
        if (!(data.heapUsed > 0 && data.heapUsed <= data.heapPeak && data.heapPeak <= data.memoryBytes)) {
          return reject(new Error('Inconsistent Rust heap measurements'))
        }
        const {x,z,heights,voxels} = data.surface
        hashes.push(Promise.all([x,z, ...[heights,voxels.materials].map(async bytes =>
          Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))))]))
        if (hashes.length === 25) joined = performance.now()
        if (hashes.length === 25 || hashes.length === (radius*2+1)**2) {
          const ms = performance.now() - start
          console.log(hashes.length, 'chunks in', Math.round(ms), 'ms,',
            (1000 * hashes.length / ms).toFixed(1), 'chunks/s, peak Rust heap', data.heapPeak, 'bytes')
        }
        if (hashes.length === (radius*2+1)**2) {
          server.terminate()
          if (performance.now() - joined > 1000 && ticks === 0) {
            return reject(new Error('Server clock stalled during terrain generation'))
          }
          Promise.all(hashes).then(chunks => resolve({mode,chunks}), reject)
        }
      }
      const properties = `level-name=test${shared}\nlevel-seed=42\nview-distance=${radius}\nsimulation-distance=${radius}`
      server.postMessage({type:'start',properties})
    }), {script,radius,shared})
  }
  const serial = await generate(false)
  assert.match(serial.mode, /server worker/)
  if (await page.evaluate(() => navigator.hardwareConcurrency < 3)) {
    t.skip('Parallel generation needs three logical processors')
    return
  }
  const parallel = await generate(true)
  assert.match(parallel.mode, /[2-4] workers/)
  assert.deepEqual(parallel.chunks,serial.chunks)
})
