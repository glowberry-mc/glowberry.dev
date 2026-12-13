#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/$1"
module=$1
package=$2
revision=$3
checkout=$(cd "${GLOWBERRY_CHECKOUT:-../../../patina}" && pwd)
GLOWBERRY_DATA_DIR=$(realpath -m "${GLOWBERRY_DATA_DIR:-$checkout/data/generated}")
export GLOWBERRY_DATA_DIR
if [[ ! -f "$GLOWBERRY_DATA_DIR/glowberry/server_jar.json" ]]; then
    echo "Run cargo xtask datagen in your Glowberry checkout first." >&2
    exit 1
fi
export RUSTUP_TOOLCHAIN=stable
export CARGO_BUILD_JOBS=${CARGO_BUILD_JOBS:-2}
export CARGO_TARGET_DIR="$(realpath -m ../target/$module)"
mkdir -p ../target ../../public/demo
stage=$(mktemp -d "$PWD/../target/$module.XXXXXXXX")
trap 'rm -rf "$stage"' EXIT
inputs=(Cargo.toml Cargo.lock crates xtask examples/rtp LICENSE rust-toolchain.toml .cargo/config.toml)
if [[ "$revision" == working ]]; then
    tar -C "$checkout" -cf - "${inputs[@]}" | tar -x -C "$stage"
else
    git -C "$checkout" archive "$revision" "${inputs[@]}" | tar -x -C "$stage"
fi
if [[ "$module" == redstone && ! -f "$stage/crates/glowberry-block-updates/Cargo.toml" ]]; then
    echo "Use a Glowberry revision containing glowberry-block-updates (GLOWBERRY_REDSTONE_REV)." >&2
    exit 1
fi
mkdir "$stage/crates/$package"
cp -R Cargo.toml src "$stage/crates/$package/"
export CARGO_PROFILE_RELEASE_LTO=thin CARGO_PROFILE_RELEASE_CODEGEN_UNITS=1 CARGO_PROFILE_RELEASE_STRIP=true
export RUSTFLAGS="-C link-arg=-zstack-size=4194304 --remap-path-prefix=$(realpath ../target)=/$module --remap-path-prefix=${CARGO_HOME:-$HOME/.cargo}=/cargo"
(cd "$stage" && cargo build --release --target wasm32-unknown-unknown -p $package)
BINARYEN_CORES=2 wasm-opt -Oz --enable-bulk-memory --enable-sign-ext --enable-nontrapping-float-to-int \
    --enable-multivalue --enable-reference-types --enable-mutable-globals \
    "$CARGO_TARGET_DIR/wasm32-unknown-unknown/release/${package//-/_}.wasm" -o "$stage/$module.wasm"
node check.mjs "$stage/$module.wasm"
mv "$stage/$module.wasm" ../../public/demo/$module.wasm
