import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const module = new WebAssembly.Module(readFileSync(process.argv[2]))
assert.deepEqual(WebAssembly.Module.imports(module), [])
const {place, level, wall} = new WebAssembly.Instance(module).exports
for (const [kind, emission] of [0,14,10,7,1,15].entries()) {
  for (const [x,z] of [[5,5],[14,10]]) {
    place(kind,x,z)
    for (let i=0;i<15;i++) for (let j=0;j<11;j++) {
      assert.equal(level(i,1,j), Math.max(0,emission-Math.abs(i-x)-Math.abs(j-z)))
    }
  }
}
for (let z=0;z<=5;z++) wall(7,z,2)
place(1,5,5)
assert.equal(level(9,1,5),8)
place(0,5,5)
assert.equal(level(9,1,5),0)
console.log('All five light sources, movement, wall and removal passed.')
