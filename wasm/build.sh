#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
checkout=$(cd "${GLOWBERRY_CHECKOUT:-../../patina}" && pwd)
revision=b0c7c9d82db24097bf0453947868ac039a0382d9
GLOWBERRY_DATA_DIR=$(realpath -m "${GLOWBERRY_DATA_DIR:-$checkout/data/generated}")
export GLOWBERRY_DATA_DIR
if [[ ! -f "$GLOWBERRY_DATA_DIR/glowberry/server_jar.json" ]]; then
    echo "Generate Minecraft 26.4 data in the pinned Glowberry checkout with cargo xtask datagen." >&2
    exit 1
fi
node --input-type=module - "$GLOWBERRY_DATA_DIR" <<'JS'
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const read = path => JSON.parse(readFileSync(process.argv[2] + '/' + path));
assert.equal(read('version.json').id, '26.4');
assert.equal(read('glowberry/server_jar.json').sha1, '61082a6d523bb729ae1e775a0c3c74bdee576c27');
JS

export RUSTUP_TOOLCHAIN=1.100.1
if [[ $(rustup run stable rustc --version 2>/dev/null | cut -d' ' -f2) == 1.100.1 ]]; then
    export RUSTUP_TOOLCHAIN=stable
fi
mkdir -p stage
git -C "$checkout" archive "$revision" LICENSE Cargo.lock Cargo.toml crates/glowberry-{bake,data,terrain} | tar -x -C stage
(cd stage && patch -s -p1 < ../terrain.patch)
export CARGO_TARGET_DIR="$PWD/target"
export RUSTFLAGS="--remap-path-prefix=$PWD=/demo --remap-path-prefix=${CARGO_HOME:-$HOME/.cargo}=/cargo"
cargo build --locked --release --target wasm32-unknown-unknown --lib
module="$CARGO_TARGET_DIR/wasm32-unknown-unknown/release/glowberry_web.wasm"
cargo run --locked --release --example reference -- "$CARGO_TARGET_DIR/worldgen.json" > "$CARGO_TARGET_DIR/reference.txt"
node check.mjs "$module" "$CARGO_TARGET_DIR/worldgen.json" "$CARGO_TARGET_DIR/reference.txt"
mkdir -p ../tests/public/demo
install -m 644 "$module" stage/world.wasm
mv -f stage/world.wasm ../tests/public/demo/world.wasm
