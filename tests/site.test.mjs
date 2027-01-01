import assert from 'node:assert/strict'
import { existsSync, readdirSync, statSync } from 'node:fs'
import test from 'node:test'
import { chromium } from 'playwright'

const journeys = [terrainLift, animations, navigation, search, memory, redstone, lighting]
const selected = process.argv.slice(2)
for (const name of selected) {
  if (!journeys.some(journey => journey.name === name)) {
    throw new Error(`Unknown journey "${name}". Choose from ${journeys.map(journey => journey.name).join(', ')}`)
  }
}

assert.ok(existsSync('dist/index.html'), 'Run pnpm build before testing the site')

// The focused command skips Astro. Refuse to test output older than its inputs.
if (!process.env.NODE_TEST_CONTEXT) {
  const built = statSync('dist/index.html').mtimeMs
  const inputs = ['astro.config.mjs', 'demo-headers.mjs', 'package.json', 'pnpm-lock.yaml']
  for (const dir of ['src', 'public', 'scripts', 'wasm']) {
    inputs.push(dir, ...readdirSync(dir, { recursive: true }).map(file => `${dir}/${file}`))
  }
  const newer = inputs.find(file => statSync(file).mtimeMs > built)
  assert.ok(!newer, `Rebuild with pnpm build before testing changes to ${newer}`)
}

let browser
test.before(async () => { browser = await chromium.launch() })
test.after(() => browser?.close())

for (const journey of journeys) {
  if (selected.length && !selected.includes(journey.name)) continue
  test(journey.name, async t => {
    const mobile = [search, memory, redstone, lighting].includes(journey)
    const page = await browser.newPage({ viewport: { width: mobile ? 360 : 1366, height: 800 } })
    t.after(() => page.close())
    const errors = []
    const modules = []
    page.on('pageerror', error => errors.push(error.message))
    await page.route('**/*', route => {
      const url = new URL(route.request().url())
      if (url.pathname.endsWith('.wasm')) modules.push(url.pathname)
      if (url.origin !== 'https://site.test' || (url.pathname.endsWith('.wasm') && !['/demo/redstone.wasm','/demo/light.wasm'].includes(url.pathname))) {
        errors.push(url.href)
        return route.abort()
      }
      return route.fulfill({path: 'dist' + url.pathname + (url.pathname.endsWith('/') ? 'index.html' : '')})
    })
    await journey(page, modules)
    assert.deepEqual(errors, [])
  })
}

async function terrainLift(page, modules) {
  await page.goto('https://site.test/')
  const terrain = page.locator('.terrain')
  await terrain.focus()
  await page.waitForFunction(() => document.querySelector('.moving')?.getAnimations()[0]?.playState === 'finished')
  await page.keyboard.press('ArrowRight')
  await page.waitForFunction(() => document.querySelectorAll('.moving').length === 1)
  assert.match(await page.innerText('.pin'), /CHUNK 0, 1/)
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => !document.querySelector('.moving'))
  // Sample the actual lift midway and reverse it before it reaches the top.
  const height = await terrain.evaluate(el => {
    el.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter'}))
    const layer = el.querySelector('.moving')
    const motion = layer.getAnimations()[0]
    motion.currentTime = 210
    const y = layer.getCTM().f - el.querySelector('svg').getCTM().f
    el.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter'}))
    return [y, layer.getCTM().f - el.querySelector('svg').getCTM().f]
  })
  assert.ok(height[0] < -1 && height[0] > -95)
  assert.ok(Math.abs(height[0] - height[1]) < 1)
  await page.waitForFunction(() => !document.querySelector('.moving'))
  assert.deepEqual(modules, [])
}

async function animations(page, modules) {
  await page.goto('https://site.test/')
  // The selected chunk keeps its finished lift animation until dismissed.
  await page.locator('.terrain').press('Escape')
  await page.waitForFunction(() => !document.querySelector('.moving'))
  await page.locator('#world img').scrollIntoViewIfNeeded()
  await page.locator('#world img').evaluate(image => image.decode())
  await page.locator('.pair').scrollIntoViewIfNeeded()
  await page.waitForFunction(() => document.querySelector('.pulse').getAnimations().length > 0)
  await page.waitForSelector('#mods .felled')
  await page.waitForFunction(() => !document.querySelector('#mods .felled'))
  await page.waitForFunction(() => document.querySelector('.pulse').getAnimations().length > 0)
  await page.emulateMedia({reducedMotion:'reduce'})
  await page.waitForFunction(() => document.getAnimations().length === 0)
  await page.locator('#mods button').press('Enter')
  assert.equal(await page.locator('#mods button').getAttribute('aria-label'), 'Regrow the tree')
  assert.equal(await page.locator('.crate-description:visible').count(), 12)
  assert.deepEqual(modules, [])
}

async function navigation(page, modules) {
  await page.emulateMedia({reducedMotion:'reduce'})
  await page.goto('https://site.test/')
  // The level under the middle of the viewport feeds the debug overlay.
  await page.locator('#start .go').scrollIntoViewIfNeeded()
  await page.waitForSelector('#start.here')
  await page.keyboard.press('F3')
  assert.match(await page.innerText('.hud pre'), /Y -64/)
  await page.keyboard.press('Escape')
  await page.setViewportSize({width:360,height:800})
  assert.ok(await page.locator('.tap').isVisible())
  for (const link of ['/start/', '/performance/', '/status/', '/updates/', '/demo/']) {
    const target = link === '/start/' ? 'main a[href="/start/"]' : 'nav a[href="' + link + '"]'
    await page.locator(target).first().click()
    await page.waitForURL('https://site.test' + link)
    assert.ok(await page.evaluate(() => document.body.scrollWidth <= innerWidth))
    await page.locator('nav .brand').click()
    await page.waitForURL('https://site.test/')
  }
  assert.deepEqual(modules, [])
}

async function search(page, modules) {
  await page.emulateMedia({reducedMotion:'reduce'})
  await page.goto('https://site.test/status/')
  await page.getByRole('button', {name:'Villages'}).click()
  const results = page.locator('.index article:visible')
  assert.ok(await results.getByText('Raids', {exact:true}).isVisible())
  await page.selectOption('#area', 'Worlds')
  await page.selectOption('#support', 'Partial')
  assert.ok(await results.getByText('Older worlds', {exact:true}).isVisible())
  assert.ok(await results.getByText('World saves', {exact:true}).isHidden())
  await page.fill('#query', 'older')
  assert.deepEqual(await results.locator('h3').allTextContents(), ['Older worlds'])
  await page.fill('#query', 'hoppers')
  assert.equal(await results.count(), 0)
  await page.click('#clear')
  await page.fill('#query', 'hoppers')
  assert.deepEqual(await results.locator('h3').allTextContents(), ['Hoppers and droppers'])
  await page.fill('#query', 'wheat')
  assert.ok(await page.locator('[data-landmark=Farming].match').isVisible())
  await page.click('#clear')
  await page.locator('nav .brand').click()
  await page.click('#mods .fabric')
  await page.waitForURL('https://site.test/status/#fabric')
  await page.click('#fabric a[href*="gaps"]')
  await page.waitForURL('https://site.test/status/gaps/#fabric')
  assert.match(await page.innerText('main'), /could save End chunks as void/)
  await page.locator('nav .brand').click()
  assert.deepEqual(modules, [])
}

async function memory(page, modules) {
  await page.emulateMedia({reducedMotion:'reduce'})
  await page.goto('https://site.test/')
  await page.click('#ram .more')
  await page.getByRole('heading', { name: 'Idle' }).waitFor()
  assert.match(await page.innerText('#idle'), /920\sMiB/)
  const blocks = page.locator('[data-block]')
  assert.equal(await blocks.count(), 61)
  assert.equal(await page.locator('#player [data-cell]').count(), 61)
  await page.locator('#player button').first().focus()
  assert.match(await page.innerText('#player .detail'), /Glowberry 61 MiB · Vanilla 128 MiB/)
  await page.locator('#idle button').nth(5).hover()
  assert.match(await page.innerText('#idle .detail'), /Glowberry 0 MiB · Vanilla 128 MiB/)
  // Vanilla passes 1 GiB with one player, so the stick needs a ninth chip.
  await page.locator('#player button').nth(8).hover()
  assert.match(await page.innerText('#player .detail'), /Chip 9 · Glowberry 0 MiB · Vanilla 51 MiB/)
  await page.emulateMedia({reducedMotion:'no-preference'})
  await page.locator('#play').click()
  await page.waitForFunction(() => document.querySelector('[data-block]').style.opacity === '0')
  await page.evaluate(() => scrollTo(0, 0))
  await page.waitForFunction(() => document.querySelector('[data-block]').style.opacity === '1')
  await page.emulateMedia({reducedMotion:'reduce'})
  await page.waitForFunction(() => !document.querySelector('[data-block]').hasAttribute('transform'))
  assert.equal(await page.locator('#play').isVisible(), false)
  await page.locator('nav .brand').click()
  assert.deepEqual(modules, [])
}

async function redstone(page, modules) {
  await page.emulateMedia({reducedMotion:'reduce'})
  await page.goto('https://site.test/')
  assert.deepEqual(modules, [])
  await page.click('#ticks .more')
  await page.getByRole('heading', {name:'Timing is everything.'}).waitFor()
  await page.getByText('Glowberry redstone · WebAssembly').waitFor({state:'attached'})
  assert.deepEqual(modules, ['/demo/redstone.wasm'])
  assert.ok(await page.isVisible('#engine-note'))
  await page.click('.delay')
  await page.click('#flip')
  await page.click('#flip', {timeout:500})
  assert.equal(await page.locator('#flip').getAttribute('aria-pressed'), 'false')
  await page.waitForSelector('.lamp.on')
  await page.click('#flip')
  await page.waitForFunction(() => document.querySelectorAll('.lamp.on').length === 4)
  assert.match(await page.innerText('#feedback'), /Lever on · 4 of 4 lit/)
  assert.match(await page.innerText('#delay-values'), /2 \/ 2 \/ 3 \/ 4/)
  await page.click('#trace')
  assert.equal(await page.isVisible('#engine-note'), false)
  const replay = page.getByRole('slider', {name:'Game tick'})
  assert.equal(await replay.inputValue(), '23')
  assert.equal(await page.locator('.lamp.on').count(), 2)
  await page.locator('#play').click()
  await page.waitForFunction(() => document.querySelector('.ticks input').valueAsNumber < 3)
  // Pause first: Home on a slider already at tick 0 fires no input event, so playback would keep running.
  await page.locator('#play').click()
  await replay.press('Home')
  await replay.press('ArrowRight')
  await page.locator('#next').click()
  assert.equal(await replay.inputValue(), '2')
  assert.equal(await page.locator('.lamp.on').count(), 0)
  await replay.press('ArrowRight')
  assert.equal(await page.locator('.lamp.on').count(), 1)
  assert.equal(await page.locator('.circuit.powered').count(), 0)
  await page.click('#later')
  assert.equal(await replay.inputValue(), '5')
  await page.click('#earlier')
  assert.equal(await replay.inputValue(), '3')
  await page.click('text=Observer chain')
  await page.click('#action')
  await page.waitForFunction(() => document.querySelector('[data-observer].on'))
  await page.click('#place')
  assert.equal(await page.innerText('#action'), 'Place block')
  await page.waitForFunction(() => document.querySelectorAll('[data-observer]')[2].classList.contains('on'))
  await page.click('#action')
  assert.equal(await page.innerText('#action'), 'Break block')
  await page.waitForFunction(() => document.querySelectorAll('[data-observer].on').length >= 2)
  await page.waitForSelector('#receiver.on')
  await page.click('#reset')
  assert.equal(await page.locator('#receiver.on, [data-observer].on').count(), 0)
}

async function lighting(page, modules) {
  await page.emulateMedia({reducedMotion:'reduce'})
  await page.goto('https://site.test/')
  await page.click('#ticks .more')
  await page.getByRole('link', {name:'Terrain', exact:true}).click()
  await page.locator('#stack').click()
  assert.equal(await page.locator('.layers').getAttribute('aria-expanded'), 'false')
  assert.match(await page.locator('.rail:visible .more').getAttribute('href'), /worlddiff.md$/)
  await page.getByRole('link', {name:'Lighting', exact:true}).click()
  await page.locator('[data-check="lighting"]').waitFor()
  assert.match(await page.locator('.rail:visible .more').getAttribute('href'), /light-harness$/)
  await page.getByText('Glowberry lighting · WebAssembly').waitFor()
  assert.equal(modules.at(-1), '/demo/light.wasm')
  const board = page.locator('#light-map svg')
  assert.equal(await page.innerText('#level'), 'Selected block · 8')
  const trace = page.locator('#light-path polyline')
  assert.equal(await page.innerText('#route'), '6 steps · 2 extra around the wall')
  assert.ok(await trace.isVisible())
  await page.click('#toggle-path')
  assert.ok(await trace.isHidden())
  await page.getByRole('button', {name:'Brown mushroom'}).click()
  assert.equal(await page.innerText('#route'), 'Unlit')
  assert.equal(await page.innerText('#level'), 'Selected block · 0')
  await board.press('Enter')
  assert.equal(await page.innerText('#route'), 'At the source')
  assert.equal(await page.innerText('#level'), 'Selected block · 1')
  await board.press('ArrowUp')
  assert.equal(await page.innerText('#level'), 'Selected block · 0')
  await page.getByRole('button', {name:'Lantern'}).click()
  assert.equal(await page.innerText('#level'), 'Selected block · 14')
  await page.click('#remove-light')
  assert.equal(await page.innerText('#level'), 'Selected block · 0')
  await page.click('#reset-light')
  assert.ok(await trace.isVisible())
  assert.equal(await page.innerText('#level'), 'Selected block · 8')
  await page.click('footer a[href="/extensions/"]')
  await page.getByRole('button', {name:'Fell the tree'}).click()
  assert.equal(await page.locator('#mods button').getAttribute('aria-label'), 'Regrow the tree')
  assert.equal(await page.locator('main a[href*="/examples/"]').count(), 2)
}
