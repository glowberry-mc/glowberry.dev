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

## Building the demo

This repository does not ship the `/demo/` WebAssembly modules. Building the private demo needs Rust 1.100.1, `patch`, Binaryen and a Glowberry checkout at `../patina`, or `GLOWBERRY_CHECKOUT`, with the pinned commits and 26.4 data from `cargo xtask datagen`:

```sh
rustup target add wasm32-wasip1 wasm32-wasip1-threads wasm32-unknown-unknown
./wasm/server/build.sh
./wasm/light/build.sh     # Optional, enables live courtyard lighting
./wasm/redstone/build.sh  # Optional, requires glowberry-block-updates in the selected revision
./wasm/build.sh
pnpm test
```

`./wasm/build.sh` builds the [terrain reference](wasm/README.md) for the parity check. `pnpm test` runs the full Playwright suite offline against `../patina/data/server-26.4.jar`, or `GLOWBERRY_SERVER_JAR`. Serve [public/_headers](public/_headers) for threaded generation, or the demo falls back to the single-threaded build.

## Minecraft EULA

Starting `/demo/` requires accepting the [Minecraft EULA](https://aka.ms/MinecraftEULA). After consent, the browser downloads and verifies Mojang's pinned 26.4 server jar directly and caches baked data and local worlds in IndexedDB. Never commit, redistribute or serve Mojang's jar, generated data or assets.
