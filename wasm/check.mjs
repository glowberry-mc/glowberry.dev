import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const [wasmPath, jsonPath, referencePath] = process.argv.slice(2);
const { instance } = await WebAssembly.instantiate(readFileSync(wasmPath), {});
const wasm = instance.exports;
const blob = readFileSync(jsonPath);
const decoder = new TextDecoder();
let previousSeed;

for (const line of readFileSync(referencePath, 'utf8').trim().split('\n')) {
  const [seed, cx, cz, expected] = line.split(' ');
  if (seed !== previousSeed) {
    const bits = BigInt(seed);
    const ptr = wasm.alloc(blob.length);
    new Uint8Array(wasm.memory.buffer, ptr, blob.length).set(blob);
    wasm.init(ptr, blob.length, Number(BigInt.asUintN(32, bits)), Number(BigInt.asUintN(32, bits >> 32n)));
    previousSeed = seed;
  }

  const ptr = wasm.generate(Number(cx), Number(cz));
  const blocks = new Uint16Array(wasm.memory.buffer, ptr, 24 * 4096);
  let hash = 0xcbf29ce484222325n;
  for (const block of blocks) {
    hash = BigInt.asUintN(64, (hash ^ BigInt(block)) * 0x100000001b3n);
  }
  assert.equal(hash.toString(16).padStart(16, '0'), expected, line);
  const namePtr = wasm.block_name(blocks[0]);
  const name = decoder.decode(new Uint8Array(wasm.memory.buffer, namePtr, wasm.name_len()));
  assert.equal(name, 'minecraft:bedrock');
  console.log(`seed ${seed} chunk (${cx}, ${cz}) matches native ${expected}`);
}
