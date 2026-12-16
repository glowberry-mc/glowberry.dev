export {}

const reduced = matchMedia('(prefers-reduced-motion: reduce)')

function move(node: Element, frames: Keyframe[], duration: number, delay = 0) {
  if (reduced.matches) return
  node.animate(frames, { duration, delay, easing: 'ease-in-out', fill: 'backwards' })
}

function stop(scene: SVGSVGElement) {
  for (const animation of scene.getAnimations({ subtree: true })) animation.cancel()
}

// Preview a pair of pulses or one chop and regrowth on entry. A click takes over.
function preview(button: HTMLButtonElement, play: () => void, initial: number, second: number, reset?: () => void) {
  let visible = false
  let timer: number | undefined
  const enabled = () => visible && !document.hidden && !reduced.matches
  function update() {
    window.clearTimeout(timer)
    if (!enabled()) {
      stop(button.querySelector('svg')!)
      reset?.()
      return
    }
    timer = window.setTimeout(() => {
      play()
      timer = window.setTimeout(play, second)
    }, initial)
  }
  new IntersectionObserver(([entry]) => {
    visible = entry.intersectionRatio >= .45
    update()
  }, {threshold:.45}).observe(button)
  document.addEventListener('visibilitychange', update)
  reduced.addEventListener('change', update)
  button.onclick = () => {
    window.clearTimeout(timer)
    play()
  }
}

function circuit(svg: SVGSVGElement, button: HTMLButtonElement) {
  const paths = [...svg.querySelectorAll<SVGPathElement>('.pulse')]
  const lamps = [...svg.querySelectorAll('.lamp')]
  const pulse = () => {
    stop(svg)
    if (reduced.matches) {
      svg.classList.toggle('charged')
      return
    }
    for (const path of paths) {
      const length = path.getTotalLength()
      const nodes = lamps.slice(paths.indexOf(path)*4, paths.indexOf(path)*4+4)
      // Both paths have the same length. Time each lamp to the trace reaching its centre.
      for (const node of nodes) {
        const x = Number(node.querySelector('circle')!.getAttribute('cx'))
        let lo = 0, hi = length
        for (let i=0; i<12; i++) {
          const mid=(lo+hi)/2
          if (path.getPointAtLength(mid).x < x) lo=mid
          else hi=mid
        }
        move(node,[{opacity:.78,transform:'scale(1)'},{opacity:1,transform:'scale(1.55)',offset:.35},{opacity:.78,transform:'scale(1)'}],420,lo/length*1200)
      }
      path.animate([{strokeDashoffset:'.13',opacity:0},{opacity:1,offset:.1},{opacity:1,offset:.88},{strokeDashoffset:'-1',opacity:0}],{duration:1356})
    }
  }
  preview(button, pulse, 250, 4500)
}

function timber(svg: SVGSVGElement, button: HTMLButtonElement) {
  const logs = [...svg.querySelectorAll('.log')]
  const leaves = [...svg.querySelectorAll('.leaf')]
  const chips = [...svg.querySelectorAll('.chip')]
  const heart = svg.querySelector('.heart')!
  preview(button, () => {
    stop(svg)
    const cut = svg.classList.toggle('felled')
    button.setAttribute('aria-label',cut?'Regrow the tree':'Fell the tree')
    if (reduced.matches) return
    const frames = (node: Element, keys: Keyframe[], duration: number, delay: number) => move(node, cut?keys:keys.slice().reverse(),duration,delay)
    frames(heart,[{opacity:1},{opacity:0}],320,0)
    logs.forEach((node,i)=>{
      const x = (i%2?1:-1)*(18+i*11)
      frames(node,[
        {opacity:1,transform:'translate(0,0)'},
        {opacity:1,transform:'translate('+x+'px,'+(i*24+7)+'px) rotate(20deg) scale(.63)',offset:.72},
        {opacity:0,transform:'translate('+x+'px,'+(i*24+12)+'px) scale(.1)'}
      ],560,i*56)
    })
    leaves.forEach((node,i)=>{
      const x = ((i*37)%77)-38
      frames(node,[{opacity:1,transform:'translate(0,0)'},{opacity:0,transform:'translate('+x+'px,100px) rotate('+(x*.7)+'deg) scale(.28)'}],510,cut?195+i*5:320+i*4)
    })
    chips.forEach((node,i)=>{
      const x=Number(node.querySelector('circle')!.getAttribute('cx'))-300
      frames(node,[{opacity:1,transform:'translate(0,0)'},{opacity:0,transform:'translate('+x*.36+'px,65px) scale(.12)'}],550,110+i*38)
    })
  }, 2600, 1550, () => {
    svg.classList.remove('felled')
    button.setAttribute('aria-label', 'Fell the tree')
  })
}

for (const [id, setup] of [['ticks', circuit], ['mods', timber]] as const) {
  const button = document.querySelector<HTMLButtonElement>('#' + id + ' figure button')
  if (!button) continue
  const svg = button.querySelector('svg')!
  svg.setAttribute('aria-hidden', 'true')
  setup(svg, button)
}
