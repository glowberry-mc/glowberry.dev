# glowberry.dev

<sub>NOT AN OFFICIAL MINECRAFT PRODUCT. NOT APPROVED BY OR ASSOCIATED WITH MOJANG OR MICROSOFT.</sub>

The website for [Glowberry](https://github.com/glowberry-mc/glowberry), a Minecraft Java Edition 26.4 server written in Rust. You can [run the server in your browser](https://glowberry.dev/demo/), generate a world and try commands from the console.

- **[Low RAM](https://glowberry.dev/performance/).** Compare memory use and startup time with vanilla on a normal world, then run the same benchmark locally.
- **[Vanilla parity](https://glowberry.dev/parity/).** Compare nine chunks block for block, move a light around a courtyard and step through a redstone circuit one tick at a time.
- **[What works](https://glowberry.dev/status/).** Look up a block, feature or mod and check the [known gaps](https://glowberry.dev/status/gaps/) before bringing a copy of your world.

To run Glowberry on your own machine, see [Get started](https://glowberry.dev/start/) or read the [docs](https://docs.glowberry.dev/).

## Quick start

The site uses Astro, Node 24 and pnpm. The WebAssembly modules are checked in, so you can work on the site without Rust, a Glowberry checkout or Minecraft data.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

To check the types, build the site and test the published pages with Playwright Chromium:

```sh
pnpm check
pnpm build
node --test tests/output.test.mjs tests/site.test.mjs
```

Run `pnpm test:site search` to check a single journey against the existing build. Rebuild after changing the site. Choose one or more of `terrainLift`, `animations`, `navigation`, `search`, `memory`, `redstone` and `lighting`, or omit the names to run them all.

The build writes the site to `dist/`. It generates `sitemap.xml`, `robots.txt` and an index for agents at `llms.txt` from the same pages. Each page has a Markdown copy alongside it, so the setup commands, benchmark results and compatibility notes stay in sync with the HTML.

## Updates page

The [updates page](https://glowberry.dev/updates/) lists the server's merged pull requests by title. `feat` goes under Added, `perf` under Changed and `fix` under Fixed. Other types stay off the page.

A [daily workflow](.github/workflows/updates.yml) saves the titles to `src/pull-requests.json`. Run `pnpm updates` to do it now. To reword a line, retitle its pull request on GitHub.

The days before 13 December 2026 came before pull requests, so their lines are written by hand in `src/updates/`.

## Browser demo

Glowberry runs locally in your browser. On first start, after you accept the [Minecraft EULA](https://aka.ms/MinecraftEULA), the browser downloads about 6 MB of the 26.4 server jar directly from Mojang and verifies it. It caches the baked game data and saves your worlds in IndexedDB.

Serve the headers in [public/_headers](public/_headers) for threaded world generation. Without them the demo uses the single-threaded server.

Never commit, serve or redistribute Mojang's jar, generated game data or assets.

## Rebuilding the demo

The build scripts read pinned commits from a Glowberry checkout at `../patina`. Set `GLOWBERRY_CHECKOUT` to an absolute path if yours lives elsewhere. Run `cargo xtask datagen` in that checkout first to generate the 26.4 data.

The server build uses Rust 1.100.1. Lighting and redstone use stable Rust. If stable is 1.100.1, one toolchain covers all three builds. Install `patch` and Binaryen, then run these from the website root:

```sh
rustup target add --toolchain stable wasm32-unknown-unknown
toolchain=1.100.1
if rustup run stable rustc --version | grep -qF "rustc 1.100.1 "; then toolchain=stable; fi
rustup target add --toolchain "$toolchain" wasm32-wasip1 wasm32-wasip1-threads
./wasm/server/build.sh
./wasm/light/build.sh
./wasm/redstone/build.sh
```

Review the two server modules, lighting and redstone in `public/demo/` for embedded game content before updating their SHA-256 digests in [scripts/check-dist.mjs](scripts/check-dist.mjs). The build rejects changed modules and unexpected output paths.

See the [module notes](wasm/README.md) for what each build checks. To run the full offline Playwright suite:

```sh
pnpm test
```

The tests read `../patina/data/server-26.4.jar` by default. Set `GLOWBERRY_SERVER_JAR` to use a different path.

## Cloudflare Workers

Cloudflare builds pull requests from the repository root with `pnpm install --frozen-lockfile && pnpm build`, then runs `npx wrangler preview`. [wrangler.jsonc](wrangler.jsonc) enables previews for `glowberry-dev` and serves the static files in `dist/`.

To check the build locally without uploading anything, run `pnpm build` followed by `npx wrangler deploy --dry-run`.
