import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { deflateRawSync } from 'node:zlib'
import { chromium } from 'playwright'

// Exercise the browser loader without contacting Mojang or bundling game content.
// Build a local ZIP range from the same definitions as the native reference.
async function fixture() {
  const json = JSON.parse(await readFile('wasm/target/worldgen.json', 'utf8'))
  const manifest = JSON.parse(await readFile('dist-test/demo/manifest.json', 'utf8'))
  const records = []
  let offset = 0
  manifest.files = manifest.files.map(([kind, id]) => {
    const value = kind === 'noise_settings'
      ? json[id === 'minecraft:nether' ? 'nether_noise_settings' : kind]
      : json[kind][id]
    const compressed = deflateRawSync(JSON.stringify(value))
    const header = Buffer.alloc(30)
    header.writeUInt32LE(0x04034b50)
    header.writeUInt16LE(8, 8)
    records.push(header, compressed)
    const entry = [kind, id, offset, compressed.length, 8]
    offset += header.length + compressed.length
    return entry
  })
  const bytes = Buffer.concat(records)
  manifest.spans = [[0, offset, createHash('sha256').update(bytes).digest('hex')]]
  return { bytes, manifest }
}

test('offline browser terrain matches native Glowberry and rejects corrupt ranges', { timeout: 60000 }, async t => {
  const { bytes, manifest } = await fixture()
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 1200, height: 740 } })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  let requests = 0
  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.href === manifest.url) {
      requests++
      return route.fulfill({ status: 206, body: bytes, headers: { 'access-control-allow-origin': '*' } })
    }
    if (url.origin !== 'https://demo.test') return route.abort()
    if (url.pathname === '/demo/manifest.json') return route.fulfill({ json: manifest })
    return route.fulfill({ path: 'dist-test' + (url.pathname === '/' ? '/index.html' : url.pathname) })
  })
  await page.goto('https://demo.test/')
  await page.waitForFunction(() => window.generate)
  await assert.rejects(page.evaluate(() => window.generate({seed: 42n, radius: 1}, false, () => {})), /EULA/)
  assert.equal(requests, 0)
  const radius = Number(process.env.DEMO_RADIUS ?? 1)
  const result = await page.evaluate(radius => new Promise((resolve, reject) => {
    const seen = new Set()
    const view = window.createView(document.querySelector('canvas'), radius)
    window.view = view
    const result = { count: 0, ms: 0, memory: 0 }
    window.generate({ seed: 42n, radius }, true, event => {
      if (event.type === 'error') return reject(new Error(event.message))
      if (event.type === 'done') return resolve(result)
      const { x, z, heights, materials } = event.surface
      if (Math.max(Math.abs(x), Math.abs(z)) !== Math.floor((Math.sqrt(seen.size) + 1) / 2)
        || heights.length !== 256 || materials.some(m => !m || m > 6)) return reject(new Error('Invalid surface'))
      seen.add([x,z].join())
      result.count = seen.size
      if (event.originHash) result.hash = event.originHash.toString(16)
      result.ms += event.generationMs
      result.memory = event.memoryBytes
      view.add(event.surface)
    })
  }), radius)
  console.log(result)
  assert.equal(result.count, (radius * 2 + 1) ** 2)
  const reference = await readFile('wasm/target/reference.txt', 'utf8')
  const expected = reference.split('\n').find(line => line.startsWith('42 0 0 '))?.split(' ')[3]
  assert.equal(result.hash, expected)
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  if (process.env.DEMO_SHOT) await page.screenshot({path: process.env.DEMO_SHOT})
  const original = await page.screenshot()
  await page.mouse.move(600, 370)
  await page.mouse.down()
  await page.mouse.move(730, 410, { steps: 3 })
  await page.mouse.up()
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  assert.ok(!original.equals(await page.screenshot()), 'Orbit should change the rendered view')
  await page.evaluate(() => window.view.dispose())
  bytes[0] ^= 1
  const error = await page.evaluate(() => new Promise(resolve => {
    window.generate({ seed: 42n, radius: 0 }, true, resolve)
  }))
  assert.equal(error.type, 'error')
  assert.match(error.message, /integrity/)
  assert.deepEqual(errors, [])
})

async function openDemo(t) {
  const jar = await readFile(process.env.GLOWBERRY_SERVER_JAR ?? '../patina/data/server-26.4.jar')
  const bytes = jar.subarray(40336882, 64168941)
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
  t.after(() => browser.close())
  const context = await browser.newContext({viewport:{width:1440,height:960},deviceScaleFactor:0.5})
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', message => { if (message.type() === 'debug' || message.type() === 'error') console.log(message.text()) })
  let requests = 0
  await context.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.hostname === 'piston-data.mojang.com') {
      requests++
      assert.equal(route.request().headers().range,'bytes=40336882-64168940')
      return route.fulfill({ status: 206, body: bytes, headers: { 'access-control-allow-origin': '*' } })
    }
    if (url.origin !== 'https://demo.test') return route.abort()
    return route.fulfill({
      path: 'dist' + url.pathname,
      headers: {'cross-origin-opener-policy':'same-origin', 'cross-origin-embedder-policy':'require-corp'},
    })
  })
  // Inspect the same material volumes the renderer receives from the real server.
  await page.addInitScript(() => {
    window.Worker = class extends Worker {
      constructor(...args) {
        super(...args)
        this.addEventListener('message', ({data}) => {
          if (data.type === 'region') {
            window.flatChunks = 0
            window.mobs = []
          }
          if (data.type === 'stats') window.mobs = data.stats.mobs
          const chunk = data.surface
          if (!chunk?.voxels) return
          const {base, materials} = chunk.voxels
          if (data.type === 'chunk' && base === -64 && materials.length === 1024 &&
              chunk.heights.every(y => y === -61) && materials.every(id => id !== 0)) window.flatChunks++
          if (!window.hasCanopy) {
            window.hasCanopy = materials.some((id,i) => id === 7 && i >= 256 && materials[i-256] === 0)
          }
          if (chunk.x === 0 && chunk.z === 0) window.edited = materials[(100-base)*256+12*16+12] === 6
        })
      }
    }
  })
  await page.goto('https://demo.test/demo/index.html')
  assert.equal(await page.innerText('#status'), 'Offline')
  await page.waitForSelector('#grid g[transform]')
  assert.equal(await page.isVisible('canvas'), false)
  if (process.env.GRID_SHOT) await page.screenshot({ path: process.env.GRID_SHOT })
  const send = async text => {
    await page.fill('#input', text)
    await page.press('#input', 'Enter')
  }
  const editor = page.locator('.editor textarea')
  async function edit(before, after) {
    await page.click('#file-tab')
    await page.waitForSelector('.editor textarea:enabled')
    const text = await editor.inputValue()
    assert.ok(text.includes(before))
    await editor.fill(text.replace(before, after))
    await page.click('#save-file')
    await page.locator('.file-actions span').filter({hasText: /^Saved ·/}).waitFor()
    if (before === 'level-seed=42') await page.getByText('Saved · Use a new level-name to change seed.').waitFor()
    if (before.endsWith(":flat")) await page.getByText("Saved · Use a new level-name to change level-type.").waitFor()
    await page.click('#console-tab')
  }
  return {page, editor, edit, send, errors, requests: () => requests}
}

test('browser runs Glowberry ticks, mob AI and commands without a network connection', { timeout: 180000 }, async t => {
  const {page, editor, edit, send, errors, requests} = await openDemo(t)
  const radius = Number(process.env.SERVER_RADIUS ?? 2)
  const properties = await readFile('dist/demo/server.properties', 'utf8')
  await page.click('#file-tab')
  await page.waitForSelector('.editor textarea:enabled')
  assert.equal(await editor.inputValue(), properties)
  await editor.fill(properties.replace('view-distance=7', 'view-distance=9'))
  await page.click('#save-file')
  await page.getByText('The browser supports view-distance up to 7.').waitFor()
  await page.click('#discard')
  assert.equal(await editor.inputValue(), properties)
  await page.press('#file-tab', 'ArrowLeft')
  if (radius !== 7) await edit('view-distance=7', 'view-distance=' + radius)
  assert.equal(await page.isChecked('#consent'), false)
  await page.click('.start')
  assert.equal(requests(), 0)
  await page.check('#consent')
  await page.click('.start')
  const ready = async () => {
    await page.waitForSelector('#status[data-state=ready], #status[data-state=error]',{ timeout:60000 })
    assert.equal(await page.innerText('#status'), 'Running', await page.innerText('.log'))
  }
  await page.waitForFunction(() => Number(document.querySelector('#chunks').textContent) > 0)
  if (process.env.GRID_SHOT) await page.screenshot({ path: process.env.GRID_SHOT + '.loading.png' })
  await ready()
  await page.waitForFunction(count => Number(document.querySelector('#chunks').textContent) === count, (radius*2+1)**2, {timeout: 60000})
  assert.match(await page.innerText('#chunk-rate'), /^\d+\.\d chunks\/s$/)
  assert.equal(await page.isVisible('#grid'), false)
  await page.waitForFunction(() => document.querySelector('#size').textContent.includes('Tick ') && Number(document.querySelector('#size').textContent.split('Tick ')[1]) >= 25)
  assert.ok(await page.evaluate(() => window.hasCanopy), 'Seed 42 should have air under leaves')
  await send('seed')
  await page.getByText('Seed: [42]').waitFor()
  await send('setblock 12 100 12 minecraft:stone')
  await page.getByText('Changed the block at 12, 100, 12').waitFor()
  await page.waitForFunction(() => window.edited)
  await send('say Hello from Glowberry')
  await page.getByText('[Demo] Hello from Glowberry').waitFor()
  await send('/help say')
  await page.locator('.log .info').filter({hasText: '/say'}).first().waitFor()
  await send('/time set night')
  await page.getByText('Set the time to 13000').waitFor()
  await send('summon pig')
  await page.getByText(/summoned.*pig/i).waitFor()
  await page.waitForSelector('#caves')
  assert.ok(parseFloat(await page.innerText('#memory')) > 0)
  assert.ok(parseFloat((await page.innerText('#peak')).slice(5)) >= parseFloat(await page.innerText('#memory')))
  const hover = await page.evaluate(() => {
    const canvas = document.querySelector('canvas')
    const box = canvas.getBoundingClientRect()
    for (let y = -120; y < 120; y += 4) {
      const clientX = box.x + box.width / 2, clientY = box.y + box.height / 2 + y
      canvas.dispatchEvent(new PointerEvent('pointermove', {clientX, clientY}))
      const label = document.querySelector('#mob')
      if (!label.hidden && label.textContent.includes('Pig')) return [clientX, clientY]
    }
  })
  assert.ok(hover, 'Summoned pig should be visible at the centre')
  await page.mouse.click(...hover)
  await page.mouse.move(0,0)
  await page.waitForFunction(() => document.querySelector('#mob small').textContent.includes('Following'))
  if (process.env.SERVER_SHOT) await page.screenshot({path:process.env.SERVER_SHOT + '.mob.png',fullPage:true})
  await page.keyboard.press('Escape')
  await page.click('#caves')
  await page.waitForFunction(() => document.querySelector('canvas').dataset.depth === '24')
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  if (process.env.SERVER_SHOT) await page.screenshot({path:process.env.SERVER_SHOT + '.cave.png',fullPage:true})
  await page.click('#lower')
  await page.waitForFunction(() => document.querySelector('canvas').dataset.depth === '23')
  await page.fill('#depth','-12')
  await page.press('#depth','Enter')
  await page.waitForFunction(() => document.querySelector('canvas').dataset.depth === '-12')
  await page.click('#surface')
  await page.click('#caves')
  assert.equal(await page.inputValue('#depth'), '-12')
  await page.click('#surface')
  await page.waitForFunction(() => document.querySelector('canvas').dataset.depth === '320')
  await send('weather rain')
  await page.getByText('Set the weather to rain').waitFor()
  await send('time set 25000')
  await send('time query daytime')
  await page.getByText(/The time is 1[0-9]{3}/).waitFor()
  if (process.env.SERVER_SHOT) await page.screenshot({path:process.env.SERVER_SHOT,fullPage:true})
  const [file] = await Promise.all([page.waitForEvent('download'), page.click('#download')])
  assert.equal(file.suggestedFilename(), 'glowberry-42.png')
  await send('time set 18000')
  await page.getByText('Set the time to 18000').waitFor()
  await edit('level-seed=42', 'level-seed=-51')
  assert.equal(await page.innerText('#seed'), 'Seed 42')
  if (process.env.SERVER_SHOT) {
    await page.click('#file-tab')
    await page.screenshot({path:process.env.SERVER_SHOT + '.properties.png',fullPage:true})
    await page.click('#console-tab')
  }
  const restart = performance.now()
  await page.click('#restart')
  await page.getByText('World saved in this browser.').waitFor()
  await page.getByText('Loaded ' + (radius * 2 + 1) ** 2 + ' chunks from local storage.').waitFor()
  await ready()
  await page.getByText('To use seed -51, choose an unused level-name in server.properties and restart.').waitFor()
  assert.equal(await page.textContent('#chunk-rate'), '')
  console.log('Restart including final save (ms)', performance.now() - restart)
  assert.match(await page.getAttribute('#size','title'), /Time 18\d{3}/)
  assert.equal(requests(), 1)
  await send('stop')
  await page.getByText('Stopping the server').waitFor()
  await page.waitForSelector('#status[data-state=stopped]')
  assert.equal(await page.innerText('#status'), 'Stopped')
  assert.equal(await page.locator('.log').getByText(/Save failed/).count(), 0)
  assert.equal(await page.getByText('World saved in this browser.').count(), 2)
  await page.reload()
  await page.waitForSelector('#grid g[transform]')
  assert.ok(await page.isChecked('#consent'))
  assert.equal(await page.innerText('#status'), 'Offline')
  await page.click('.start')
  await ready()
  await page.getByText('Loaded baked server data from this browser.').waitFor()
  await page.getByText('Loaded ' + (radius * 2 + 1) ** 2 + ' chunks from local storage.').waitFor()
  assert.match(await page.getAttribute('#size','title'), /Time 18\d{3}/)
  assert.equal(requests(), 1)
  assert.equal(await page.innerText('#seed'), 'Seed 42')
  if (radius === 2) {
    await edit('view-distance=2', 'view-distance=3')
    await page.click('#restart')
    await page.getByText('Loaded 25 chunks from local storage.').last().waitFor()
    await page.waitForFunction(() => document.querySelector('#chunks').textContent === '49')
    await edit('level-name=world', 'level-name=second')
    await page.click('#restart')
    await page.getByText('Seed -51', {exact:true}).waitFor()
    await ready()
    assert.doesNotMatch(await page.getAttribute('#size','title'), /Time 18\d{3}/)
    await edit('level-name=second', 'level-name=world')
    await page.click('#restart')
    await page.getByText('Loaded 49 chunks from local storage.').waitFor()
    assert.equal(await page.innerText('#seed'), 'Seed 42')
  }
  await page.click('#halt')
  await page.waitForSelector('#status[data-state=stopped]')
  assert.deepEqual(errors, [])
})

test('flat worlds survive restart and cannot be deleted from another tab while running', {timeout:120000}, async t => {
  const {page, edit, send, errors, requests} = await openDemo(t)
  await page.emulateMedia({reducedMotion:'reduce'})
  const flat = String.raw`level-name=superflat42
level-seed=42
level-type=minecraft\:flat
generator-settings={}
view-distance=7
simulation-distance=7
gamemode=creative
difficulty=normal
generate-structures=true
max-players=1`
  // Keep another save in the same browser to check deletion is scoped by name.
  await page.click('#worlds-tab')
  await page.getByText('No worlds saved in this browser.').waitFor()
  await page.evaluate(() => new Promise((resolve, reject) => {
    const request = indexedDB.open('glowberry-demo')
    request.onsuccess = () => {
      const db = request.result
      const tx = db.transaction('worlds','readwrite')
      tx.objectStore('worlds').put({seed: 42n, bytes: new ArrayBuffer(1536)}, 'level:world')
      tx.oncomplete = () => { db.close(); resolve() }
      tx.onabort = () => reject(tx.error)
    }
    request.onerror = () => reject(request.error)
  }))
  await edit(await readFile('dist/demo/server.properties', 'utf8'), flat)
  await page.check('#consent')
  await page.click('.start')
  await page.waitForFunction(() => window.flatChunks === 225)
  await page.waitForSelector('#status[data-state=ready]')
  // A size-four slime has 16 HP. Track this individual through a hop and a reload.
  await send('summon slime ~ ~ ~5 {Size:3}')
  await page.getByText(/summoned.*slime/i).waitFor()
  // Natural spawns stay outside the player exclusion radius.
  const newSlime = await page.waitForFunction(() => window.mobs.find(([kind,x,,z]) =>
    kind === 'minecraft:slime' && Math.hypot(x - 8.5, z - 13.5) < 4))
  const slime = await newSlime.jsonValue()
  assert.deepEqual(slime.slice(5), [16,16,true])
  await page.waitForFunction(id => window.mobs.some(([, , y, , uuid]) => uuid === id && y > -60), slime[4])
  // Corrupt the derived cache. The verified local JAR must be enough to rebuild it.
  await page.evaluate(() => new Promise((resolve, reject) => {
    const open = indexedDB.open('glowberry-demo')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const db = open.result
      const tx = db.transaction('ranges', 'readwrite')
      const store = tx.objectStore('ranges')
      const read = store.get('baked')
      read.onsuccess = () => {
        const record = read.result
        if (!record?.bytes?.byteLength) return tx.abort()
        new Uint8Array(record.bytes)[0] ^= 1
        store.put(record, 'baked')
      }
      tx.oncomplete = () => { db.close(); resolve() }
      tx.onabort = () => reject(tx.error ?? new Error('No baked data to corrupt'))
    }
  }))
  await edit('minecraft\\:flat', 'minecraft\\:normal')
  await page.click('#restart')
  await page.getByText(/This save uses flat terrain/).waitFor()
  assert.equal(requests(), 1)
  assert.equal(await page.getByText('Preparing server data from the Minecraft JAR.').count(), 2)
  await page.waitForFunction(() => window.flatChunks === 225)
  await page.waitForSelector('#status[data-state=ready]')
  await page.waitForFunction(id => window.mobs.some(([kind,,,,uuid,,max]) =>
    kind === 'minecraft:slime' && uuid === id && max === 16), slime[4])
  await page.click('#worlds-tab')
  await page.locator('#world-list strong').filter({hasText:'Running'}).waitFor()
  const saved = page.locator('#world-list > div').filter({hasText:'superflat42'})
  assert.match(await saved.innerText(), /[0-9]+\.[0-9] [KM]iB/)
  assert.equal(await page.getByRole('button', {name:'Delete superflat42'}).count(), 0)
  const other = await page.context().newPage()
  await other.goto('https://demo.test/demo/index.html')
  await other.click('#worlds-tab')
  await other.getByRole('button', {name:'Delete superflat42'}).click()
  await other.locator('#world-message').filter({hasText:'Stop the server'}).waitFor()
  await other.close()
  await page.click('#halt')
  await page.waitForSelector('#status[data-state=stopped]')
  await page.waitForSelector('#grid g[transform]')
  assert.equal(await page.isVisible('canvas'), false)
  const remove = page.getByRole('button', {name:'Delete superflat42'})
  await remove.click()
  await page.getByText('Deleted “superflat42”.').waitFor()
  await page.reload()
  await page.click('#worlds-tab')
  await page.getByRole('button', {name:'Delete world',exact:true}).waitFor()
  assert.equal(await page.innerText('#world-list [title]'), '1.5 KiB')
  assert.equal(await remove.count(), 0)
  await page.uncheck('#consent')
  await page.reload()
  await page.waitForSelector('#grid g[transform]')
  assert.equal(await page.isChecked('#consent'), false)
  await page.evaluate(() => localStorage.setItem('glowberry.minecraft.eula', 'old'))
  await page.reload()
  await page.waitForSelector('#grid g[transform]')
  assert.equal(await page.isChecked('#consent'), false)
  assert.deepEqual(errors, [])
})

test('kill selectors remove mobs and split slimes through the server console', {timeout: 120000}, async t => {
  const {page, edit, send, errors} = await openDemo(t)
  await edit(await readFile('dist/demo/server.properties', 'utf8'),
    'level-name=selectors\nlevel-type=flat\nlevel-seed=42\nview-distance=2\nsimulation-distance=2\ngamemode=creative\ndifficulty=normal')
  await page.check('#consent')
  await page.click('.start')
  await page.waitForSelector('#status[data-state=ready]')
  await send('gamerule spawn_mobs false')
  await send('summon pig')
  await send('summon slime ~ ~ ~5 {Size:3}')
  await page.waitForFunction(() => window.mobs.some(mob => mob[0] === 'minecraft:pig'))
  await send('/kill @e[type=pig]')
  await page.getByText('Killed Pig', {exact:true}).waitFor()
  await page.waitForFunction(() => !window.mobs.some(mob => mob[0] === 'minecraft:pig'))
  await send('kill @e[name=Pig]')
  await page.getByText('No entity was found', {exact:true}).waitFor()
  await send('kill @e[name=Slime,distance=..16]')
  await page.getByText('Killed Slime', {exact:true}).waitFor()
  await page.waitForFunction(() => window.mobs.filter(([kind,x,,z,,hp,max]) =>
    kind === 'minecraft:slime' && Math.hypot(x - 8.5, z - 8.5) < 16 && hp > 0 && max === 4).length >= 2)
  await send('summon pig')
  await page.waitForFunction(() => window.mobs.some(mob => mob[0] === 'minecraft:pig'))
  await send('kill @a')
  await page.getByText('Killed Demo', {exact:true}).waitFor()
  assert.ok(await page.evaluate(() => window.mobs.some(mob => mob[0] === 'minecraft:pig' && mob[5] > 0)))
  await send('kill @e')
  await page.getByText(/^Killed \d+ entities$/).waitFor()
  await page.waitForFunction(() => !window.mobs.some(mob => mob[0] === 'minecraft:pig'))
  assert.deepEqual(errors, [])
})
