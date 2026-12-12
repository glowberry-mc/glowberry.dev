import { openLighting } from './light'
import { illustration, loadCircuits, type Circuits } from './circuits'

const stack = document.querySelector<HTMLButtonElement>('#stack')!
const layers = document.querySelector<HTMLButtonElement>('.layers')!
for (const control of [stack, layers]) {
  control.onclick = () => {
    firstLift.disconnect()
    layers.getAnimations({subtree:true}).forEach(animation=>{ if (!(animation instanceof CSSTransition)) animation.cancel() })
    const expanded = stack.ariaExpanded !== 'true'
    stack.ariaExpanded = layers.ariaExpanded = String(expanded)
    stack.textContent = expanded ? 'Stack layers ↓' : 'Separate layers ↑'
  }
}
const circuit = document.querySelector<SVGSVGElement>('.circuit')!
const lanes = circuit.querySelectorAll<SVGGElement>('[data-lane]')
const play = document.querySelector<HTMLButtonElement>('#play')!
const back = document.querySelector<HTMLButtonElement>('#back')!
const next = document.querySelector<HTMLButtonElement>('#next')!
const earlier = document.querySelector<HTMLButtonElement>('#earlier')!
const later = document.querySelector<HTMLButtonElement>('#later')!
const ticks = document.querySelector<HTMLInputElement>('.ticks input')!
const scope = document.querySelectorAll<HTMLButtonElement>('#scope button')
const tick = document.querySelector<HTMLOutputElement>('#tick')!
const state = document.querySelector('#state')!
const last = Number(ticks.max)
let timer: number | undefined
let preview = true

// End-of-tick observations from the 26.4 repeater_delays probe. Lamps can
// remain lit after their repeaters switch off. Tick 36 and 37 adjust delays.
const signals = [
  [{on:3, off:5, dark:9}, {on:21, off:31, dark:35}],
  [{on:5, off:9, dark:13}, {on:23, off:33, dark:37}],
  [{on:7, off:13, dark:17}, {on:25, off:35, dark:39}],
  [{on:9, off:17, dark:21}, {on:27, off:37, dark:41}],
]
for (const [i,row] of scope.entries()) {
  for (let t=0;t<=last;t++) {
    const cell = document.createElement('i')
    cell.classList.toggle('lit',signals[i].some(({on,dark})=>t>=on && t<dark))
    cell.dataset.tick = String(t)
    row.append(cell)
  }
  row.onclick = event => {
    const target = event.target
    if (target instanceof HTMLElement && target.dataset.tick) return seek(Number(target.dataset.tick))
    const focus = row.ariaPressed!=='true'
    scope.forEach(item=>item.ariaPressed=String(focus && item===row))
    updateJumps(ticks.valueAsNumber)
    lanes.forEach((lane,k)=>lane.style.opacity=focus && i!==k ? '.3' : '')
  }
}
function lampChanges() {
  const selected = [...scope].findIndex(row=>row.ariaPressed==='true')
  const pulses = selected<0 ? signals.flat() : signals[selected]
  return pulses.flatMap(({on,dark})=>[on,dark]).sort((a,b)=>a-b)
}
function updateJumps(t:number) {
  const changes = lampChanges()
  const prev = changes.findLast(at=>at<t)
  const following = changes.find(at=>at>t)
  earlier.disabled = prev===undefined
  later.disabled = following===undefined
  earlier.onclick = () => seek(prev ?? t)
  later.onclick = () => seek(following ?? t)
}
function delayPin(i:number,delay:number) {
  // The moving torch sits 7, 9, 11 or 13 sixteenths from the lamp edge.
  const offset = (8 - (7 + 2 * delay)) / 16
  lanes[i].querySelector('[data-delay]')!.setAttribute('transform', `translate(${35 * offset} ${-17.5 * offset})`)
  lanes[i].querySelector('text')!.textContent = '0' + (delay + 1)
}
function render(t: number) {
  ticks.valueAsNumber = t
  const powered = t === 2 || (t >= 20 && t < 30)
  circuit.classList.toggle('powered', powered)
  const lamps: number[] = []
  lanes.forEach((lane, i) => {
    const lit = signals[i].some(({on, dark}) => t >= on && t < dark)
    const active = signals[i].some(({on, off}) => t >= on && t < off)
    lane.querySelector('.lamp')!.classList.toggle('on', lit)
    lane.querySelector('.repeater')!.classList.toggle('on', active)
    const delay = i === 0 && t >= 36 ? 1 : i === 3 && t >= 37 ? 0 : i
    delayPin(i,delay)
    if (lit) lamps.push(i+1)
    scope[i].querySelector('.current')?.classList.remove('current')
    scope[i].children[t].classList.add('current')
  })
  tick.textContent = `Tick ${String(t).padStart(2,'0')} / ${last}`
  state.textContent = `Lever ${powered ? 'on' : 'off'} · Lamps lit ${lamps.join(', ') || '0'}`
  ticks.setAttribute('aria-valuetext', tick.textContent + ', ' + state.textContent)
  updateJumps(t)
  back.disabled = t === 0
  next.disabled = t === last
  if (t === last) pause()
}
function pause() {
  window.clearInterval(timer)
  timer = undefined
  play.textContent = ticks.valueAsNumber === last ? '↻ Replay' : '▶ Play'
}
function seek(t: number) {
  preview = false
  render(t)
  pause()
}
play.onclick = () => {
  if (timer !== undefined) return pause()
  if (preview || ticks.valueAsNumber === last) render(0)
  preview = false
  play.textContent = 'Ⅱ Pause'
  timer = window.setInterval(() => render(ticks.valueAsNumber + 1), 350)
}
ticks.oninput = () => seek(ticks.valueAsNumber)
back.onclick = () => seek(ticks.valueAsNumber - 1)
next.onclick = () => seek(ticks.valueAsNumber + 1)
document.addEventListener('visibilitychange', () => { if (document.hidden) pause() })

const get = (id:string) => document.getElementById(id)!
const action = document.querySelector<HTMLButtonElement>('#action')!
const flip = document.querySelector<HTMLButtonElement>('#flip')!
const delays = document.querySelectorAll<HTMLButtonElement>('.delay')
const trace = get('trace')
const choices = document.querySelectorAll<HTMLButtonElement>('#circuits button:not(#trace)')
const descriptions = [
  [0,'Repeater delays','Timing is everything.','Flip the lever, then tap a repeater to change its delay. Can you light all four lamps together?'],
  [2,'Observer chain','Pass it on.','Change the block at the start of the line. Watch six observers pass a pulse to the lamp.'],
] as const
const feedback = get('feedback')
const engineLabel = get('engine')
const observers = document.querySelectorAll('[data-observer]')
let selected: (typeof descriptions)[number] = descriptions[0]
let placed = false
let sequence: number | undefined
let release = false
let remaining = 0
let sim = illustration()
let requested = false
let touched = false
let ready: Circuits | undefined

// Never replace a circuit somebody is using. A late download takes effect
// on their next reset or circuit change.
function loadEngine() {
  const url=engineLabel.dataset.module
  if (!url || requested) return
  requested=true
  loadCircuits(url).then(engine=>{
    ready=engine
    if (!touched && trace.ariaExpanded!=='true') reset()
    else engineLabel.textContent='Reset to run Glowberry in WebAssembly'
  }).catch(error=>{
    if (ready) {
      ready=undefined
      sim=illustration()
      reset()
    }
    console.warn('Using the illustrated circuits.',error)
  })
}
function drawBoard() {
  const [choice]=selected
  const powered=sim.powered(choice)
  const lamps=sim.lamps(choice)
  if (choice===2) {
    get('trigger').style.opacity=placed ? '1' : '0'
    action.textContent=placed ? 'Break block' : 'Place block'
    get('place').ariaLabel=action.textContent
    observers.forEach((block,i)=>block.classList.toggle('on',Boolean(powered & (1<<i))))
    get('receiver').classList.toggle('on',Boolean(lamps))
    const count=document.querySelectorAll('[data-observer].on').length
    feedback.textContent=count || lamps
      ? `${count} of 6 powered · Lamp ${lamps?'on':'off'}`
      : 'Waiting for a block change'
    return
  }
  const on=Boolean(sim.lever())
  circuit.classList.toggle('powered',on)
  flip.ariaPressed=String(on)
  action.disabled=on
  let count=0
  lanes.forEach((lane,i)=>{
    const lit=Boolean(lamps & (1<<i))
    if (lit) count++
    lane.querySelector('.repeater')!.classList.toggle('on',Boolean(powered & (1<<i)))
    lane.querySelector('.lamp')!.classList.toggle('on',lit)
  })
  feedback.textContent=`Lever ${on?'on':'off'} · ${count} of 4 lit`
}
function drawDelays() {
  const values=Array.from(delays,(button,i)=>{
    const value=sim.delay(i)
    delayPin(i,value-1)
    button.ariaLabel=`Repeater ${i+1}, delay ${value}. Change delay`
    return value
  })
  get('delay-values').textContent='Redstone ticks · '+values.join(' / ')
}
function advance() {
  sim.step()
  if (release) {
    release=false
    sim.interact(0)
  }
  drawBoard()
  if (--remaining===0) {
    window.clearInterval(sequence)
    sequence=undefined
  }
}
function edit(control:number,pulse=false) {
  touched=true
  if (control===0) release=pulse
  sim.interact(control)
  // Longest path: a short pulse stretched by a four-delay repeater,
  // then the lamp's four-tick tail. Stop the clock once it has settled.
  remaining=22
  if (sequence===undefined) sequence=window.setInterval(advance,90)
  drawBoard()
  if (control>=1 && control<=4) drawDelays()
}
flip.onclick=()=>edit(0)
delays.forEach((b,i)=>b.onclick=()=>edit(i+1))
action.onclick=()=>{
  if (selected[0]===0) edit(0,true)
  else {
    placed=!placed
    edit(placed ? 9 : 10)
  }
}
get('place').onclick=()=>action.click()
function reset() {
  pause()
  window.clearInterval(sequence)
  sequence=undefined
  placed=false
  release=touched=false
  if (ready) sim=ready
  sim.reset(selected[0])
  sim.step()
  get('engine-note').hidden=sim!==ready || trace.ariaExpanded==='true'
  engineLabel.textContent=sim===ready ? 'Glowberry redstone · WebAssembly' : 'Interactive diagram'
  action.disabled=false
  lanes.forEach((lane,i)=>{
    lane.style.opacity=''
    scope[i].ariaPressed='false'
  })
  drawBoard()
  if (selected[0]===0) {
    action.textContent='Send a pulse →'
    drawDelays()
  }
}
get('reset').onclick=reset
function display(recorded:boolean) {
  trace.ariaExpanded=String(recorded)
  reset()
  const [,topic,title,hint]=selected
  get('topic').textContent=recorded ? 'Recorded test / 26.4' : topic
  get('headline').textContent=title
  get('hint').textContent=recorded ? 'Select a lamp to isolate its pulses. Pick a tick or use « and » to jump between changes.' : hint
  trace.textContent=recorded ? 'Explore circuit ↑' : 'Show ticks ↓'
  get('recording').hidden=!recorded
  get('sandbox').hidden=get('edits').hidden=action.hidden=get('reset').hidden=recorded
  if (recorded) {
    preview=true
    render(23)
    pause()
  }
}
trace.onclick=()=>display(trace.ariaExpanded!=='true')
function choose(i:number) {
  selected=descriptions[i]
  choices.forEach((b,k)=>b.ariaPressed=String(i===k))
  get('delay-values').hidden=i!==0
  get('board').hidden=trace.hidden=get('explanation').hidden=i!==0
  get('mechanism').hidden=get('quirk').hidden=i===0
  display(false)
}
choices.forEach((b,i)=>b.onclick=()=>choose(i))
choose(0)
const rail = document.querySelector('.parity .rail')!
const tabs = [...rail.querySelectorAll<HTMLAnchorElement>('[data-tool]')]
const panels = document.querySelectorAll<HTMLElement>('[data-check]')
function selectCheck() {
  pause()
  if (sequence!==undefined) reset()
  const tab = tabs.find(item => item.hash === location.hash) ?? tabs[0]
  if (tab.hash==='#redstone') loadEngine()
  if (tab.hash==='#lighting') void openLighting()
  const focused = rail.contains(document.activeElement)
  for (const panel of panels) panel.hidden = panel.dataset.check !== tab.hash.slice(1)
  for (const item of tabs) item.ariaCurrent = item === tab ? 'location' : null
  rail.querySelector<HTMLAnchorElement>('.more')!.href = tab.dataset.tool!
  if (focused) tab.focus({preventScroll:true})
}
selectCheck()
const firstLift = new IntersectionObserver(entries=>{
  if (!entries.some(entry=>entry.isIntersecting)) return
  firstLift.disconnect()
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || stack.ariaExpanded!=='true') return
  layers.querySelectorAll('[data-layer]').forEach((layer,i)=>{
    layer.animate([{transform:`translateY(${[-140,-65,10,144][i]}px)`},{transform:'none'}],
      {duration:530,delay:i*40,fill:'backwards',easing:'cubic-bezier(.22,.68,.21,1)'})
  })
})
firstLift.observe(layers)
window.addEventListener('hashchange',selectCheck)
