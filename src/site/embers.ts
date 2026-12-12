/// <reference types="astro/client" />
import tile from './art/embers.svg?raw'

const header = document.querySelector<HTMLElement>('.article header, .extensions header')
if (header) drift(header)

function drift(header: HTMLElement) {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const sparks = Array.from({length: 3}, () => {
    const spark = document.createElement('i')
    spark.className = 'ember'
    spark.setAttribute('aria-hidden', 'true')
    header.append(spark)
    return spark
  })
  const dots = document.createElement('div')
  dots.className = 'cinders'
  dots.setAttribute('aria-hidden', 'true')
  // Three tiles each way cover the widest part of the glow.
  dots.innerHTML = tile.repeat(9)
  const specks = [...dots.querySelectorAll('svg:is(:first-child,:nth-child(2),:nth-child(4)) path')]
  let visible = false
  let timer: number | undefined
  const enabled = () => visible && !document.hidden && !reduced.matches

  function scatter() {
    if (!enabled()) return
    for (const dot of specks) {
      if (Math.random() > .22) continue
      const x = Math.random() < .5 ? -2 : 2
      dot.animate([
        {transform: 'translate(0,0)'},
        {transform: 'translate(' + x + 'px,-2px)'},
        {transform: 'translate(' + x / 2 + 'px,1px)'},
        {transform: 'translate(0,0)'},
      ], {duration: 3800 + Math.random() * 1600, delay: Math.random() * 1200, easing: 'ease-in-out'})
    }
    const count = Math.random() < .5 ? 2 : 3
    for (const spark of sparks.slice(0, count)) {
      spark.style.right = Math.random() * 31 + '%'
      spark.style.top = 10 + Math.random() * 80 + '%'
      const rise = 10 + Math.random() * 8
      spark.animate([
        {opacity: 0, transform: 'translateY(0)'},
        {opacity: .56 + Math.random() * .18, offset: .36},
        {opacity: 0, transform: 'translateY(-' + rise + 'px)'},
      ], {duration: 3200 + Math.random() * 1800, delay: Math.random() * 1200, easing: 'ease-in-out'})
    }
    // Even the last spark has faded before the next group starts.
    timer = window.setTimeout(scatter, 6800 + Math.random() * 2100)
  }

  function update() {
    window.clearTimeout(timer)
    for (const motion of dots.getAnimations({subtree:true})) motion.cancel()
    for (const spark of sparks) {
      for (const motion of spark.getAnimations()) motion.cancel()
    }
    if (enabled()) header.closest('.wrap')!.prepend(dots)
    else dots.remove()
    if (enabled()) timer = window.setTimeout(scatter, 180 + Math.random() * 300)
  }

  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting
    update()
  }).observe(header)
  document.addEventListener('visibilitychange', update)
  reduced.addEventListener('change', update)
}
