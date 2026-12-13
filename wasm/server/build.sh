#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
checkout=$(cd "${GLOWBERRY_CHECKOUT:-../../../patina}" && pwd)
revision=f06757a236dd44dc0b3281e29773e7b78c306d85
worldgen=9f97a008c6cb4eddad78cc363955d0b47cd30a5f
entity_fixes=d4d689507ebcb1d1796975b662781958ab9ec5b1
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
if ! command -v wasm-opt >/dev/null; then
    echo "Install Binaryen or run with nix shell nixpkgs#binaryen." >&2
    exit 1
fi
export CARGO_PROFILE_RELEASE_LTO=thin
export CARGO_PROFILE_RELEASE_CODEGEN_UNITS=1
export BINARYEN_CORES="${BINARYEN_CORES:-3}"
mkdir -p ../target
stage=$(mktemp -d "$PWD/../target/server.XXXXXXXX")
trap 'rm -rf "$stage"' EXIT
git -C "$checkout" archive "$revision" LICENSE Cargo.toml crates xtask examples/rtp | tar -x -C "$stage"
# Use the optimised Overworld generator. The browser
# owns its chunk queue, so leave native IO and worker scheduling out.
git -C "$checkout" archive "$worldgen" crates/glowberry-terrain | tar -x -C "$stage"
git -C "$checkout" diff --no-renames 6fc3c92d7ad62c1727c028518d38b298fe394ccd "$worldgen" -- \
    crates/glowberry-features crates/glowberry-data/src/lib.rs crates/glowberry-server/src/world/{chunk,palette}.rs |
    patch -s -F0 -p1 -d "$stage"
# Bring the merged slime and kill selector changes into the pinned host until the embedded API lands.
# server.patch wires the names module into the pre-Fabric command registry.
git -C "$checkout" diff --no-renames "$entity_fixes~4" "$entity_fixes" -- crates ':(exclude)crates/glowberry-server/src/commands/mod.rs' |
    patch -s -F0 -p1 -d "$stage"
patch -s -p1 -d "$stage" < server.patch
cp Cargo.lock "$stage/"
cp -R src/. "$stage/crates/glowberry-server/src/"
export CARGO_TARGET_DIR="$PWD/../target/server"
export CARGO_BUILD_JOBS="${CARGO_BUILD_JOBS:-3}"
export RUSTFLAGS="-C link-arg=-zstack-size=8388608 --remap-path-prefix=$stage=/demo --remap-path-prefix=$CARGO_TARGET_DIR=/target --remap-path-prefix=${CARGO_HOME:-$HOME/.cargo}=/cargo"
mkdir -p ../../public/demo
build() {
    local target=$1 name=$2
    (cd "$stage" && cargo build --locked --release --target "$target" -p glowberry-server --no-default-features --lib)
    local features=(--enable-bulk-memory --enable-sign-ext --enable-nontrapping-float-to-int
        --enable-multivalue --enable-reference-types --enable-mutable-globals)
    if [[ $target == wasm32-wasip1-threads ]]; then features+=(--enable-threads); fi
    wasm-opt -O3 "${features[@]}" "$CARGO_TARGET_DIR/$target/release/glowberry_server.wasm" -o "$stage/$name"
    mv -f "$stage/$name" "../../public/demo/$name"
}
export RUSTFLAGS="$RUSTFLAGS --check-cfg=cfg(browser_threads)"
if [[ ${1:-both} != single ]]; then
    RUSTFLAGS="$RUSTFLAGS --cfg browser_threads -C link-arg=--export-memory -C link-arg=--max-memory=1073741824" build wasm32-wasip1-threads server-threaded.wasm
fi
if [[ ${1:-both} != threaded ]]; then
    build wasm32-wasip1 server.wasm
fi
