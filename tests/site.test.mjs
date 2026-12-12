import assert from 'node:assert/strict'
import test from 'node:test'
import { chromium } from 'playwright'

test('homepage interactions and navigation work without starting the server', async t => {
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 1366, height: 800 } })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.origin !== 'https://site.test' || url.pathname.endsWith('.wasm')) {
      errors.push(url.href)
      return route.abort()
    }
    return route.fulfill({path: 'dist' + url.pathname + (url.pathname.endsWith('/') ? 'index.html' : '')})
  })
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
  await page.setViewportSize({width:360,height:800})
  for (const link of ['/start/', '/status/', '/updates/', '/demo/']) {
    const target = link === '/start/' ? 'main .go' : 'nav a[href="' + link + '"]'
    await page.locator(target).first().click()
    await page.waitForURL('https://site.test' + link)
    assert.ok(await page.evaluate(() => document.body.scrollWidth <= innerWidth))
    await page.locator('nav .brand').click()
    await page.waitForURL('https://site.test/')
  }
  await page.click('#mods .fabric')
  await page.waitForURL('https://site.test/status/#fabric')
  await page.click('#fabric a[href*="gaps"]')
  await page.waitForURL('https://site.test/status/gaps/#fabric')
  assert.match(await page.innerText('main'), /shulker box/)
  await page.locator('nav .brand').click()
  await page.click('#ram .more')
  await page.getByRole('button', { name: 'Idle' }).click()
  assert.match(await page.innerText('#idle'), /651 MiB/)
  await page.locator('nav .brand').click()
  await page.click('#ticks .more')
  await page.getByRole('heading', {name:'Tick by tick.'}).waitFor()
  await page.getByRole('link', {name:'Lighting', exact:true}).click()
  await page.locator('[data-check="lighting"]').waitFor()
  assert.match(await page.locator('.rail:visible .more').getAttribute('href'), /light-harness$/)
  await page.click('footer a[href="/extensions/"]')
  await page.getByRole('button', {name:'Fell the tree'}).click()
  assert.equal(await page.locator('#mods button').getAttribute('aria-label'), 'Regrow the tree')
  assert.equal(await page.locator('main a[href*="/examples/"]').count(), 2)
  assert.deepEqual(errors, [])
})
