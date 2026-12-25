# WebAssembly modules

Run these from the website root. The [main README](../README.md#rebuilding-the-demo) lists the tools and data they need.

## Browser server generation

The demo uses `./wasm/server/build.sh`. It stages the pinned server with
the optimised Overworld generator. The threaded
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
and Binaryen. The build pins `glowberry-block-updates` at `12b99184`.
Set `GLOWBERRY_REDSTONE_REV` to another commit or use `working` to test
local edits in the selected checkout.

Opening Redstone loads the module on demand. The simulator runs in memory
without a server process, network imports or a Minecraft download. The
diagram slows down the clock and stops it when the circuit settles. The page
uses illustrated controls until the module loads, or if it fails. Show ticks
always replays the recorded repeater test.

## Lighting

Run `./wasm/light/build.sh` with the same tools and generated reports as
Redstone. The build checks the five sources, movement, a wall and removal
before installing `public/demo/light.wasm`. Opening Lighting loads the
module on demand. The page supplies the courtyard geometry and Glowberry's
`Relighter` computes block light in the centre of nine loaded chunks.
The colours are illustrative. Until the module loads, or if it fails, the
page uses a local flood fill and omits the WebAssembly label.

The published readings on the page refer to the separate open-air probe.
The courtyard does not run vanilla.
