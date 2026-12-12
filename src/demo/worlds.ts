import { deleteWorld, listWorlds, type WorldEntry } from './storage'

export function worldList() {
  const list = document.querySelector<HTMLElement>('#world-list')!
  const message = document.querySelector<HTMLElement>('#world-message')!
  const tab = document.querySelector<HTMLButtonElement>('#worlds-tab')!
  let revision = 0

  async function refresh(active?: string, notice = '') {
    const current = ++revision
    list.replaceChildren()
    message.textContent = 'Reading local saves…'
    try {
      const entries = await listWorlds()
      if (current !== revision) return
      message.textContent = notice || (entries.length ? 'Saved in this browser' : 'No worlds saved in this browser.')
      for (const entry of entries) {
        const row = document.createElement('div')
        const title = document.createElement('code')
        title.textContent = label(entry)
        const seed = document.createElement('span')
        seed.textContent = entry.seed === undefined ? 'Unknown seed' : 'Seed ' + entry.seed
        const size = document.createElement('span')
        size.textContent = entry.size === undefined ? 'Unknown size' : formatSize(entry.size)
        if (entry.size !== undefined) size.title = 'Saved world · ' + entry.size.toLocaleString('en-GB') + ' bytes'
        row.append(title, seed, size)
        if (active === entry.name) {
          const running = document.createElement('strong')
          running.textContent = 'Running'
          row.append(running)
        } else {
          const remove = document.createElement('button')
          remove.textContent = 'Delete'
          remove.setAttribute('aria-label', 'Delete ' + label(entry))
          remove.onclick = async event => {
            // A double click can land on the next row after the list refreshes.
            if (event.detail > 1) return
            remove.disabled = true
            try {
              await deleteWorld(entry)
              if (current !== revision) return
              tab.focus()
              await refresh(active, 'Deleted “' + label(entry) + '”.')
            } catch (error) {
              if (current !== revision) return
              message.textContent = String(error)
              remove.disabled = false
              remove.focus()
            }
          }
          row.append(remove)
        }
        list.append(row)
      }
    } catch (error) {
      if (current === revision) message.textContent = String(error)
    }
  }
  return {refresh}
}

function label(entry: WorldEntry) {
  return entry.legacy ? 'Legacy world · ' + entry.key : entry.name
}

function formatSize(bytes: number) {
  if (bytes < 1024) return bytes + ' B'
  if (bytes < 1024 ** 2) return (bytes / 1024).toFixed(1) + ' KiB'
  return (bytes / 1024 ** 2).toFixed(1) + ' MiB'
}
