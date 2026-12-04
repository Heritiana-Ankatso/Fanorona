#!/bin/sh
# Build engine/wasm/fanorona_engine.wasm (needs: rustup target add wasm32-unknown-unknown)
set -e
cd "$(dirname "$0")/.."
cargo rustc --release --lib --target wasm32-unknown-unknown --crate-type cdylib
cp target/wasm32-unknown-unknown/release/fanorona_engine.wasm wasm/
ls -l wasm/fanorona_engine.wasm
