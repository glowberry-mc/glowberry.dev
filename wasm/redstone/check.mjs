import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'

const module = new WebAssembly.Module(await readFile(process.argv[2]))
assert.deepEqual(WebAssembly.Module.imports(module), [])
const sim = new WebAssembly.Instance(module).exports

// Probe actions occur before the corresponding tick. Check each visible
// output, including the tail of each lamp pulse and both live delay edits.
function replay(kind, last, inputs, check) {
  sim.reset(kind)
  for (let tick=0; tick<=last; tick++) {
    if (tick in inputs) sim.interact(inputs[tick])
    sim.step()
    check(tick)
  }
}
replay(0,44,{2:0,3:0,20:0,30:0,36:1,37:4}, t=>{
  assert.equal(sim.lever(), Number(t===2 || (t>=20 && t<30)), 'lever at '+t)
  let powered=0, lamps=0
  for (let i=0;i<4;i++) {
    const delay = i===0 && t>=36 ? 2 : i===3 && t>=37 ? 1 : i+1
    assert.equal(sim.delay(i),delay, 'repeater delay at '+t)
    for (const [start,end] of [[3+2*i,5+4*i],[21+2*i,31+2*i]]) {
      if (t>=start && t<end) powered |= 1<<i
      if (t>=start && t<end+4) lamps |= 1<<i
    }
  }
  assert.equal(sim.powered(0),powered,'repeaters at '+t)
  assert.equal(sim.lamps(0),lamps,'lamps at '+t)
})
replay(1,22,{2:5,6:6,12:7,16:8}, t=>{
  assert.equal(sim.extended(),Number(t>=6 && t<16),'piston at '+t)
  assert.equal(sim.moved(),Number(t>=6),'pushed stone at '+t)
})
replay(2,30,{2:9,12:10}, t=>{
  let powered=0
  for (const start of [3,13]) {
    const i=Math.floor((t-start)/2)
    if (i>=0 && i<6) powered |= 1<<i
  }
  assert.equal(sim.powered(2),powered,'observers at '+t)
  assert.equal(sim.lamps(2),Number((t>=13 && t<19) || (t>=23 && t<29)),'receiver at '+t)
})
console.log('All three circuits passed. Linear memory after replay:',sim.memory.buffer.byteLength)
