const map = document.querySelector<SVGSVGElement>('#light-map svg')!
const cells = map.querySelector('#cells')!
const source = map.querySelector<SVGGElement>('#light-source')!
const selection = map.querySelector('#selection')!
const title = document.querySelector<HTMLElement>('#light-kind')!
const move = document.querySelector<HTMLButtonElement>('#move-light')!
const buttons = [...document.querySelectorAll<HTMLButtonElement>('#sources button')]
const remove = document.querySelector<HTMLButtonElement>('#remove-light')!
const rows = [
  '312212231221123',
  '211000020000010',
  '110000020000110',
  '200000020000010',
  '100000020000000',
  '200000030000000',
  '200000000000000',
  '100000000000000',
  '200000030000001',
  '200010020000000',
  '300000010000000',
]
type Tile = {x:number,z:number}
const columns = rows.flatMap((row,z)=>[...row].map((h,x)=>({x,z,height:Number(h)})))
  .sort((a,b)=>a.x+a.z-b.x-b.z)
const start = {x:5,z:5}
let light:Tile = start
let selected:Tile = {x:9,z:5}
let kind = 1
let moving = false

interface Lighting {
  place(kind:number,x:number,z:number):void
  level(x:number,y:number,z:number):number
  wall(x:number,z:number,height:number):void
}

// Source-only builds illustrate the same stone layout with a flood fill.
// Above the tallest wall, no shortest light path needs to climb further.
function illustration():Pick<Lighting,'level'|'place'> {
  const values = new Uint8Array(5*32*32)
  const index = (x:number,y:number,z:number)=>y*1024+(z+8)*32+x+8
  return {
    level:(x,y,z)=>values[index(x,y,z)],
    place(kind,x,z) {
      values.fill(0)
      const queue = [[x,1,z,[0,14,10,7,1,15][kind]]]
      for (const [a,b,c,n] of queue) {
        if (!n || a< -1 || a>15 || c< -1 || c>11 || b>4 || b<=Number(rows[c]?.[a] ?? 0)) continue
        const at = index(a,b,c)
        if (values[at]>=n) continue
        values[at]=n
        for (const d of [-1,1]) queue.push([a+d,b,c,n-1],[a,b+d,c,n-1],[a,b,c+d,n-1])
      }
    },
  }
}
let engine = illustration()
let requested = false
export async function openLighting() {
  if (requested) return
  requested=true
  draw()
  const url=title.dataset.module
  if (!url) return
  try {
    const response = await fetch(url)
    if (!response.ok) throw new Error('Lighting HTTP '+response.status)
    const {instance} = await WebAssembly.instantiateStreaming(response,{})
    const live = instance.exports as WebAssembly.Exports & Lighting
    for (const {x,z,height} of columns) if (height) live.wall(x,z,height)
    engine=live
    draw()
    title.textContent='Glowberry lighting · WebAssembly'
  } catch (error) {
    engine=illustration()
    draw()
    console.warn('Using the illustrated courtyard.',error)
  }
}

function point({x,z}:Tile) {
  return [232+(x-z)*20,78+(x+z)*10]
}
// In this stone and air courtyard each step costs one level. A block can
// have several equally bright neighbours, so show one valid route.
const directions = [[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]]
const path = map.querySelector<SVGGElement>('#light-path')!
const toggle = document.querySelector<HTMLButtonElement>('#toggle-path')!
const route = document.querySelector('#route')!

function trace({x,z}:Tile,y:number,n:number) {
  path.style.display='none'
  if (!n || (x===light.x && z===light.z && y===1)) {
    route.textContent=n ? 'At the source' : 'Unlit'
    return
  }
  const direct=Math.abs(x-light.x)+Math.abs(z-light.z)+y-1
  const points:string[]=[]
  while (true) {
    const [u,v]=point({x,z})
    points.push(`${u},${v-(y-1)*20}`)
    if (x===light.x && z===light.z && y===1) break
    const next=directions.find(([dx,dy,dz])=>
      x+dx>=0 && x+dx<16 && z+dz>=0 && z+dz<16 && y+dy>=1 && y+dy<=4 &&
      engine.level(x+dx,y+dy,z+dz)===n+1)
    if (!next) {
      route.textContent='No trace available'
      return
    }
    x+=next[0]
    y+=next[1]
    z+=next[2]
    n++
  }
  const steps=points.length-1
  const extra=steps-direct
  route.textContent=`${steps} ${steps===1?'step':'steps'} · ${extra ? extra+' extra around the wall' : 'Direct'}`
  if (toggle.ariaPressed!=='true') return
  path.querySelector('polyline')!.setAttribute('points',points.join(' '))
  path.querySelector('g')!.innerHTML=points.slice(1,-1).map(p=>`<circle transform="translate(${p})" r="3"/>`).join('')
  path.style.display=''
}
function showPath(show:boolean) {
  toggle.ariaPressed=String(show)
  toggle.textContent=show?'Hide path':'Show path'
}
toggle.onclick=()=>{
  showPath(toggle.ariaPressed!=='true')
  inspect(selected)
}

function inspect(tile:Tile) {
  selected=tile
  const {x,z}=tile
  const height=Number(rows[z][x])
  const n=engine.level(x,height+1,z)
  const [u,v]=point(tile)
  const y=v-height*20
  trace(tile,height+1,n)
  const offset=y<60 ? 31 : -31
  const side=u>416 ? -1 : 1
  selection.setAttribute('transform',`translate(${u} ${y})`)
  selection.querySelector('#leader')!.setAttribute('d',`M${side*19} 0l${side*62} ${offset}h${side*21}`)
  const label=selection.querySelector('text')!
  label.setAttribute('x',String(108*side))
  label.setAttribute('text-anchor',side===1?'start':'end')
  label.setAttribute('y',String(offset+6))
  label.textContent=String(n)
  document.querySelector('#level')!.textContent=`Selected block · ${n}`
}

function draw() {
  engine.place(kind,light.x,light.z)
  const tint = kind===2 ? [10,170,216] : kind===3 ? [255,40,12] : [260,124,8]
  let art=''
  for (const column of columns) {
    const {x,z,height}=column
    const [u,v]=point(column)
    for (let y=0;y<=height;y++) {
      const shade=26+(x*19+z*37+x*z+y*5)%6+(y?12:0)
      function colour(a:number,b:number,c:number,brightness:number) {
        const f=(engine.level(a,b,c)/15)**1.38
        return 'rgb('+tint.map((channel,i)=>Math.round((shade+[0,1,6][i]+f*channel)*brightness)).join(',')+')'
      }
      const h=y?20:14
      art+=`<g transform="translate(${u} ${v-y*20})" stroke="#0006" stroke-width=".65" data-x="${x}" data-z="${z}">
        <path fill="${colour(x,y,z+1,.9)}" d="M-20 0L0 10v${h}l-20-10Z"/>
        <path fill="${colour(x+1,y,z,.66)}" d="M20 0L0 10v${h}l20-10Z"/>
        <path fill="${colour(x,y+1,z,1)}" d="M-20 0L0-10 20 0 0 10Z"/></g>`
    }
  }
  cells.innerHTML=art
  source.style.display=kind?'':'none'
  map.querySelector<SVGRadialGradientElement>('#firelight')!.style.color=['','#ffae35','#4beaff','#ff4024','#ffc474','#ffae35'][kind]
  source.setAttribute('transform',`translate(${point(light)})`)
  source.querySelector('use')!.setAttribute('href','#source-'+kind)
  const halo=source.querySelector('circle')!
  halo.setAttribute('r',String([0,35,33,27,10,39][kind]))
  halo.setAttribute('cy',kind===4?'-9':'-24')
  buttons.forEach((button,i)=>button.ariaPressed=String(i+1===kind))
  remove.disabled=move.disabled=!kind
  document.querySelector('#emission')!.textContent=kind
    ? buttons[kind-1].textContent+' · '+engine.level(light.x,1,light.z)
    : 'No light source'
  inspect(selected)
}

function arm(value:boolean) {
  moving=value
  move.ariaPressed=String(value)
  move.textContent=value?'Cancel move':'Move light'
}
function relocate(tile:Tile) {
  if (rows[tile.z][tile.x]!=='0') return
  light=tile
  draw()
}
buttons.forEach((button,i)=>button.onclick=()=>{
  kind=i+1
  arm(false)
  draw()
})
remove.onclick=()=>{kind=0;arm(false);draw()}
move.onclick=()=>arm(!moving)
document.querySelector<HTMLButtonElement>('#reset-light')!.onclick=()=>{
  kind=1
  showPath(true)
  light=start
  selected={x:9,z:5}
  arm(false)
  draw()
}

function tileAt(event:PointerEvent) {
  const cell=document.elementsFromPoint(event.clientX,event.clientY)
    .find(el=>cells.contains(el))?.closest<SVGGElement>('[data-x]')
  if (cell) return {x:Number(cell.dataset.x),z:Number(cell.dataset.z)}
}
let drag:number|undefined
let dragged=false
source.onpointerdown=event=>{
  if (event.button!==0 || !event.isPrimary) return
  drag=event.pointerId
  dragged=false
  source.setPointerCapture(drag)
}
source.onpointermove=event=>{
  if (event.pointerId!==drag) return
  const tile=tileAt(event)
  if (tile && (tile.x!==light.x || tile.z!==light.z) && rows[tile.z][tile.x]==='0') {
    dragged=true
    relocate(tile)
  }
}
source.onlostpointercapture=()=>{drag=undefined}
map.onpointerup=event=>{
  if (!event.isPrimary || event.button!==0) return
  if (event.pointerId===drag) {
    if (!dragged) inspect(light)
    arm(false)
    return
  }
  const tile=tileAt(event)
  if (!tile) return
  if (moving && rows[tile.z][tile.x]==='0') {
    relocate(tile)
    arm(false)
  } else inspect(tile)
}
map.onkeydown=e=>{
  if (e.key==='Escape') return arm(false)
  if (e.key==='Enter' && kind) {
    if (rows[selected.z][selected.x]==='0') {relocate(selected);arm(false)}
    return
  }
  const dx=Number(e.key==='ArrowRight')-Number(e.key==='ArrowLeft')
  const dz=Number(e.key==='ArrowDown')-Number(e.key==='ArrowUp')
  if (!dx && !dz) return
  e.preventDefault()
  inspect({x:Math.max(0,Math.min(14,selected.x+dx)),z:Math.max(0,Math.min(10,selected.z+dz))})
}
