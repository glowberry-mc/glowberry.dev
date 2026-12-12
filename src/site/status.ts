const area = document.querySelector<HTMLSelectElement>('#area')!
const support = document.querySelector<HTMLSelectElement>('#support')!
const query = document.querySelector<HTMLInputElement>('#query')!
const clear = document.querySelector<HTMLButtonElement>('#clear')!
const showAll = document.querySelector<HTMLButtonElement>('#show-all')!
const atlas = document.querySelector<HTMLElement>('.atlas')!
const matches = document.querySelector('#matches')!
const landmarks = document.querySelectorAll<HTMLButtonElement>('[data-landmark]')
const summaries = document.querySelectorAll<HTMLElement>('[data-summary]')
const rows = [...document.querySelectorAll<HTMLElement>('[data-area]')].map(row => ({
  row, text: (row.dataset.area+' '+row.innerText).toLowerCase().replaceAll('’', "'")
}))

function update() {
  const terms = query.value.trim().toLowerCase().replaceAll('’', "'").split(/\s+/).filter(Boolean)
  const active = Boolean(area.value || support.value || terms.length)
  const matchingAreas = new Set<string>()
  let count = 0
  for (const {row,text} of rows) {
    row.hidden = Boolean((area.value && row.dataset.area !== area.value) ||
      (support.value && row.dataset.status !== support.value) || !terms.every(term => text.includes(term)))
    if (!row.hidden) {
      count++
      matchingAreas.add(row.dataset.area!)
    }
  }
  for (const button of landmarks) {
    button.ariaPressed = String(area.value === button.dataset.landmark)
    button.classList.toggle('match', active && matchingAreas.has(button.dataset.landmark!))
  }
  atlas.hidden = terms.length > 0 && ![...landmarks].some(button => matchingAreas.has(button.dataset.landmark!))
  for (const summary of summaries) summary.hidden = summary.dataset.summary !== area.value
  showAll.hidden = !area.value
  clear.hidden = !active
  matches.textContent = !active ? '' : count ? count+' '+(count===1?'feature':'features') : 'No matches. Try another search or clear the filters.'
}
for (const button of landmarks) button.onclick = () => {
  area.value = area.value === button.dataset.landmark ? '' : button.dataset.landmark!
  update()
}
function reset() {
  area.value = support.value = query.value = ''
  update()
  query.focus()
}
clear.onclick = showAll.onclick = reset
area.onchange = support.onchange = query.oninput = update
window.addEventListener('pageshow', update)
update()

export {}
