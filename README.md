# glowberry.dev

The Astro site serves the homepage at `/`, setup instructions at `/start/`, native benchmarks at `/performance/`, vanilla comparisons at `/parity/`, known gaps at `/status/gaps/`, dated changes at `/updates/`, official examples at `/extensions/`, supported features at `/status/` and the browser console at `/demo/`. Run `pnpm dev` for local development. The homepage artwork and interactions live in `src/site/`.

## Browser console

Open `/demo/` in Astro. A Web Worker hosts an in-memory Glowberry Overworld and runs the server's game tick at a target of 20 TPS. Three.js draws a rotatable map with amber markers for passive mobs and coral markers for monsters. The offline grid marks chunk (0, 0). Terrain appears as the worker generates each chunk. The first launch requires explicit Minecraft EULA acceptance. Start demo records that choice in local storage. Returning visitors still press Start demo and can untick the box to forget acceptance. When the terms change, bump `eulaRevision` in `src/demo/console.ts` to prompt again.

After consent, the browser caches the verified inner server JAR and a separate package of four baked images and English feedback strings in IndexedDB. The package carries the source digest and its own checksum. Rust checks each image’s format, build key and checksum before use. Incompatible packages rebuild from the local JAR. Only a missing or invalid JAR on that path requires another download. These caches stay in the browser and contain no world saves.

Every command goes to Glowberry as the local operator Demo. Try `help`, `say hello`, `time set night`, `summon pig` and `time query daytime`. The console renders feedback from the player's chat packets. Commands that depend on native host services may be unavailable.

Hover or tap to inspect a mob. Click to follow, then press Escape or click empty space to release. Caves shows a horizontal layer and the outer walls. Enter a Y value from -64 to 319 or use the step buttons. Markers in a cutaway show mobs in the 12 blocks below the cut. The heap figures cover requested Rust allocation sizes. Each worker tracks changes locally and publishes them at terrain job boundaries. The peak is approximate when jobs overlap.

Open the server.properties tab beside Console to edit the [default file](public/demo/server.properties). Save file validates the text with Glowberry and stores a browser-local copy. Start or restart to apply it. Discard restores the last saved text. Change `level-name` to create a separate world. The server uses `level-seed` and `level-type` only for a new world. Set `level-type=minecraft\:flat` for classic superflat. Custom layers in `generator-settings` are unsupported. Older saves retain normal generation. The demo supports a `view-distance` of 2 to 7. Network settings have no effect here.

The default 225 chunks surround chunk (0, 0), which may differ from vanilla spawn. Simulation starts with 25 chunks. On isolated pages with at least three logical processors, two to four temporary workers share WASM memory to generate and carve terrain. The server worker applies structures and features, runs ticks and owns saves. Flat worlds and fully restored views skip the pool. Radius 2 to 7 controls the requested view. A smaller radius keeps existing chunks resident for later expansion. The game targets 20 TPS and can fall behind during generation, saves or browser throttling.

## Local worlds

In the Worlds tab, Delete immediately removes a stopped world from this browser. Each active worker holds a browser lock for its level name so another tab cannot delete or overwrite it. Deleting the default world disables automatic import of older seed saves.

IndexedDB holds one compressed snapshot per level name. On first load, `world` can import an older snapshot matching the configured seed. The format includes Anvil chunk records, neighbouring generation stages, entities, player, scheduled ticks, weather and clocks. Restore rebuilds transient AI paths and starts a new random stream. Demo snapshots are private to this build and distinct from native world directories. A version check and checksum guard loading.

Stop and Restart request a final checkpoint. Autosave also runs after generation, every 30 seconds and when the tab is hidden. A forced close or refresh can lose changes since the last completed checkpoint. Use one tab per world. Save map downloads a PNG. Clearing site data removes worlds and cached resources. Browser storage limits apply.

The demo runs locally without multiplayer connections, dimension travel or plugin loading.

## Build and check

Use Node 24, pnpm, patch, Binaryen (tested with version 129) and Rust 1.100.1. The build reads a local Glowberry checkout containing commit `fadc752884db93a3d3a2b778d7841b135feaff4a` plus the four merged slime and entity selector commits ending at `e807d131249e3d3bac100742df6b211e6b1c58a2` and generated 26.4 data. Set `GLOWBERRY_CHECKOUT` if the checkout is outside `../patina`. The browser test uses the local pinned server distribution at `../patina/data/server-26.4.jar` or `GLOWBERRY_SERVER_JAR`.

```sh
pnpm install --frozen-lockfile
rustup target add wasm32-wasip1 wasm32-wasip1-threads wasm32-unknown-unknown
./wasm/server/build.sh
pnpm check
pnpm build
# Build the separate terrain reference for the parity test.
./wasm/build.sh
pnpm test
```

Use the system Playwright browsers where available. Set radius 7 to exercise the full demo.

```sh
PLAYWRIGHT_BROWSERS_PATH=/etc/playwright-browsers PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=true SERVER_RADIUS=7 pnpm test
```

Playwright intercepts Minecraft downloads using local fixtures. The server test checks consent, live ticks, command feedback, day rollover, named saves, restart, map export and shutdown. The [terrain reference](wasm/README.md) checks native generation independently.

## Browser build

[The build script](wasm/server/build.sh) extracts the pinned source into a temporary directory, applies the website's patch and embedded modules, then builds a WASI library with thin LTO and one codegen unit per crate. Binaryen runs `wasm-opt -O3` on each module before installation. It leaves the upstream checkout untouched. The patch adapts file and network dependencies, registers content images in memory, and lets the host step the existing game loop.

After consent the browser checks its verified IndexedDB cache first. On a miss it requests a 23,832,059 byte range from Mojang's pinned server JAR, checks its SHA-256 digest and inflates the inner archive. Glowberry bakes the data, terrain, features and structures images in memory. Never commit or serve Mojang's JAR, generated data or assets. The worker exposes clocks, randomness and diagnostics to WASI. The renderer builds exposed faces from blocks from loaded chunks. Underground mobs count towards the console total.

The server build produces both WASM variants. Pass `single` or `threaded` to rebuild one. Serve the demo over HTTPS or localhost with the policies in `public/_headers`, including the embedder policy on worker scripts. Astro applies these locally. Without cross-origin isolation the demo loads the serial build. The console reports the generation path when new terrain is needed.
