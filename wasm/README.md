# Browser terrain generator

Build from the website root.

```sh
./wasm/build.sh
```

The build needs Bash, Git, tar, patch, Node.js and Rust 1.100.1 with the `wasm32-unknown-unknown` target. Install the compiler and target with rustup.

```sh
rustup toolchain install 1.100.1 --profile minimal --target wasm32-unknown-unknown
```

By default the script reads the adjacent `../patina` checkout. Set `GLOWBERRY_CHECKOUT` to an absolute path for a different checkout. It must contain commit `b0c7c9d82db24097bf0453947868ac039a0382d9` and the vanilla Minecraft 26.4 reports produced by `cargo xtask datagen` at that revision. Set `GLOWBERRY_DATA_DIR` to use an existing generated directory elsewhere.

The script extracts three crates from the pinned Git object into the ignored `wasm/stage/` directory and applies the website's terrain patch there. On WASM the patch supplies the terrain JSON from memory. On native it exposes the baked JSON for the check. Both targets use the same terrain implementation and the website's Cargo lockfile. The generated JSON and build products stay in ignored directories. After the Node.js check passes, the script writes `tests/public/demo/world.wasm`. Only the test build copies this module and its range manifest to `dist-test/demo/`.

The production build checks every output path against `scripts/check-dist.mjs`.
If you built the terrain test before this change, move the old
`public/demo/world.wasm` to `tests/public/demo/` or remove it and rebuild
the test. The check rejects stray files even when no page links to them.

## Worker ABI

The module exports its own `memory` and takes no imports.

1. Call `alloc(byteLength)` and copy the UTF-8 worldgen JSON into memory at the returned pointer. The input buffer lasts until the next `alloc` or `init`.
2. Call `init(ptr, byteLength, seedLo, seedHi)` with the low and high 32 bits of the signed 64-bit seed. The first call sets the worldgen definitions for the instance. Repeating the pair of calls rebuilds the generator with a new seed.
3. Call `generate(chunkX, chunkZ)` with signed chunk coordinates. Read `24 * 4096` little-endian block state IDs as a `Uint16Array` at the returned pointer. Index with `((y + 64) * 16 + z) * 16 + x` for local x and z from 0 to 15 and absolute y from -64 to 319. The next chunk reuses the buffer.
4. Call `block_name(state)` for the pointer to a namespaced UTF-8 block name, then `name_len()` for its byte length.

Create views from the current `memory.buffer` after each call that can allocate. The output covers overworld terrain through the surface pass. Decoration, structures and carvers are separate server generation stages.

## Native comparison

The build runs `examples/reference.rs` on the host. It bakes the terrain JSON from the local data and hashes each chunk through Glowberry's native coordinate accessor. Then `check.mjs` loads the compiled WASM, passes it the JSON and hashes every returned block in wire order. Cases cover two coordinates, a seed change on the same instance and a negative 64-bit seed with the same low bits as seed 42. The check also looks up a generated block's name through the ABI.

## Browser server generation

The demo uses `./wasm/server/build.sh`. It stages the pinned server with
the terrain generator and hot paths from Glowberry #160. The threaded
build prepares terrain and structure starts up to five requests ahead.
Only the server worker decorates, lights and installs chunks. A save
includes the partial chunks it has used, never speculative results.

To compare both builds in Chromium after building the WASM modules:

```sh
pnpm build
SERVER_RADIUS=7 node --test tests/threads.test.mjs
```

This generates 225 fresh chunks on seed 42 in each mode. The timer starts
when the region is announced, before the terrain pool starts, and stops on
delivery of the last chunk. It includes map sampling and tick breaks.
Resource preparation, rendering and saving are outside the timer. The test
compares the heights and voxel materials delivered to the map in order.

## Redstone

Run `./wasm/redstone/build.sh` before building the site. It stages the selected
Glowberry revision with the website's small Rust adapter, then replays the
three circuits against the optimised WASM. Only a passing module replaces
`public/demo/redstone.wasm`. The inputs are the same local 26.4 build data
as the server, with Rust stable, the wasm32-unknown-unknown target, Node
and Binaryen. The build pins `glowberry-block-updates` at `81d26314`.
Set `GLOWBERRY_REDSTONE_REV` to another commit or use `working` to test
local edits in the selected checkout.

Opening Redstone loads the module on demand. The simulator runs in memory
without a server process, network imports or a Minecraft download. The
diagram slows down the clock and stops it when the circuit settles. A
source-only build uses the illustrated controls. Show ticks always replays
the recorded repeater test.

## Lighting

Run `./wasm/light/build.sh` with the same tools and generated reports as
Redstone. The build checks the five sources, movement, a wall and removal
before installing `public/demo/light.wasm`. Opening Lighting loads the
module on demand. The page supplies the courtyard geometry and Glowberry's
`Relighter` computes block light in the centre of nine loaded chunks.
The colours are illustrative. Without the module, the page uses a local
flood fill and omits the WebAssembly label.

The published readings on the page refer to the separate open-air probe.
The courtyard does not run vanilla.
