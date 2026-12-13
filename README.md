# glowberry.dev

The Astro website for [Glowberry](https://github.com/Glowberry-MC/glowberry), a Minecraft Java Edition 26.4 server in Rust, plus the browser console at `/demo/`.

## Running the site

The site runs on Node 24 and pnpm without building WebAssembly or cloning Glowberry:

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Check types, build and run the site test:

```sh
pnpm check
pnpm build
node --test tests/site.test.mjs
```

## Cloudflare Pages

Use the v3 build image, the repository root and the `main` branch. Set
`NODE_VERSION=24.22.3`, `PNPM_VERSION=11.27.0` and `SKIP_DEPENDENCY_INSTALL=1`.
Run `pnpm install --frozen-lockfile && pnpm build` and publish only `dist`.
The build needs no credentials, Glowberry checkout or Minecraft data.

The two server modules, lighting and redstone are committed in `public/demo/`.
The build checks their SHA-256 digests and rejects unexpected output paths.
Review new modules for embedded content before changing the digests in
`scripts/check-dist.mjs`. Keep the terrain test module and manifest in
`tests/public/demo/`. The separate test build writes to `dist-test`.

## Rebuilding the demo

Rebuilding the modules needs Rust 1.100.1, `patch`, Binaryen and a Glowberry checkout at `../patina`, or `GLOWBERRY_CHECKOUT`, with the pinned commits and 26.4 data from `cargo xtask datagen`:

```sh
rustup target add wasm32-wasip1 wasm32-wasip1-threads wasm32-unknown-unknown
./wasm/server/build.sh
./wasm/light/build.sh
./wasm/redstone/build.sh
./wasm/build.sh
pnpm test
```

`./wasm/build.sh` builds the [terrain reference](wasm/README.md) for the parity check. `pnpm test` runs the full Playwright suite offline against `../patina/data/server-26.4.jar`, or `GLOWBERRY_SERVER_JAR`. Serve [public/_headers](public/_headers) for threaded generation, or the demo falls back to the single-threaded build.

## Minecraft EULA

Starting `/demo/` requires accepting the [Minecraft EULA](https://aka.ms/MinecraftEULA). After consent, the browser downloads and verifies Mojang's pinned 26.4 server jar directly and caches baked data and local worlds in IndexedDB. Never commit, redistribute or serve Mojang's jar, generated data or assets.
