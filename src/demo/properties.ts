import { worldList } from './worlds'
import { instantiate } from './runtime'

const key = 'glowberry.server.properties'

async function readFile() {
  try {
    const local = localStorage.getItem(key)
    if (local !== null) return local
  } catch { /* The bundled file also works without browser storage. */ }
  const response = await fetch('/demo/server.properties', { cache: 'no-store' })
  if (!response.ok) throw new Error('Could not read server.properties')
  return response.text()
}

export function propertiesEditor(get: <T extends Element = HTMLElement>(selector: string) => T) {
  const tabs = [get('#console-tab'), get('#file-tab'), get('#worlds-tab')]
  const panels = [get('#console-panel'), get('#file-panel'), get('#worlds-panel')]
  const worlds = worldList()
  const tools = get('.term .tools')
  const input = get<HTMLTextAreaElement>('.editor textarea')
  const preview = get('.editor pre')
  const status = get('.file-actions span')
  const discard = get<HTMLButtonElement>('#discard')
  const save = get<HTMLButtonElement>('#save-file')
  const start = get<HTMLButtonElement>('.start')
  const restart = get<HTMLButtonElement>('#restart')
  let world: {name: string; seed: bigint; flat: boolean} | undefined
  let hint = 'Applies on restart'
  function restartHint(name: string, seed: string | null, flat: boolean) {
    if (world?.name === name && flat !== world.flat) return 'Use a new level-name to change level-type.'
    return world?.name === name && seed !== String(world.seed)
      ? 'Use a new level-name to change seed.'
      : 'Applies on restart'
  }
  let saved: string | undefined
  let pending: Promise<string> | undefined

  function paint() {
    const lines = document.createDocumentFragment()
    for (const line of input.value.split('\n')) {
      const split = line.indexOf('=')
      if (split < 0 || /^\s*[#!]/.test(line)) {
        lines.append(line, '\n')
        continue
      }
      const value = document.createElement('span')
      value.textContent = line.slice(split + 1)
      if (/^(true|false)$/i.test(value.textContent)) value.className = 'boolean'
      lines.append(line.slice(0, split + 1), value, '\n')
    }
    preview.replaceChildren(lines)
    preview.scrollTo(input.scrollLeft, input.scrollTop)
    discard.disabled = save.disabled = input.value === saved
    status.textContent = input.value === saved ? hint : 'Unsaved changes'
  }

  async function read() {
    if (saved !== undefined) return saved
    try {
      pending ??= readFile()
      const text = await pending
      input.value = text
      saved = input.value
      input.disabled = false
      paint()
      return saved
    } finally {
      pending = undefined
    }
  }

  function select(index: number) {
    tabs.forEach((tab, i) => {
      tab.tabIndex = i === index ? 0 : -1
      tab.setAttribute('aria-selected', String(i === index))
      panels[i].hidden = i !== index
    })
    tools.hidden = index !== 0
    if (index === 2) void worlds.refresh(world?.name)
    if (index === 1) void read().catch(error => { status.textContent = String(error) })
  }

  tabs.forEach((tab, i) => {
    tab.onclick = () => select(i)
    tab.onkeydown = event => {
      if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) return
      event.preventDefault()
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1
        : (i + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length
      select(next)
      tabs[next].focus()
    }
  })

  input.onscroll = () => preview.scrollTo(input.scrollLeft, input.scrollTop)
  input.oninput = paint
  input.onkeydown = event => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
      event.preventDefault()
      save.click()
    }
  }
  discard.onclick = () => {
    input.value = saved ?? ''
    paint()
    input.focus()
  }
  save.onclick = async () => {
    const text = input.value
    start.disabled = restart.disabled = true
    input.readOnly = discard.disabled = save.disabled = true
    status.textContent = 'Checking file…'
    try {
      // Validate with Glowberry in isolation, without touching the running game.
      const runtime = await instantiate()
      const config = runtime.configure(text)
      localStorage.setItem(key, text)
      saved = text
      hint = restartHint(config.name, config.seed, config.flat)
      status.textContent = 'Saved · ' + hint
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : String(error)
      discard.disabled = save.disabled = false
    } finally {
      start.disabled = restart.disabled = input.readOnly = false
    }
  }
  return {
    read,
    console: () => select(0),
    stopped() {
      world = undefined
      hint = 'Applies on restart'
      if (input.value === saved) status.textContent = 'File loaded'
      if (!panels[2].hidden) void worlds.refresh()
    },
    loaded(name: string, seed: bigint, configured: string | null, flat: boolean, requestedFlat: boolean) {
      world = {name, seed, flat}
      if (!panels[2].hidden) void worlds.refresh(name)
      hint = restartHint(name, configured, requestedFlat)
      if (input.value === saved) status.textContent = hint === 'Applies on restart' ? 'File loaded' : hint
    },
  }
}
