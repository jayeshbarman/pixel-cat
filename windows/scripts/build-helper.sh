#!/bin/sh
# Builds windows/helper into windows/bin/pixel-cat-helper.exe.
#
# From Linux it needs Rust's Windows target and a mingw-w64 linker:
#   rustup target add x86_64-pc-windows-gnu
#   sudo apt install gcc-mingw-w64-x86-64-win32
# Set MINGW_GCC if the linker isn't on the PATH.
set -eu
cd "$(dirname "$0")/.."

target=x86_64-pc-windows-gnu
gcc=${MINGW_GCC:-$(command -v x86_64-w64-mingw32-gcc || command -v x86_64-w64-mingw32-gcc-win32 || true)}
if [ -z "$gcc" ]; then
  echo "No mingw-w64 linker found; see the top of $0" >&2
  exit 1
fi

PATH="$(dirname "$gcc"):$PATH" CARGO_TARGET_X86_64_PC_WINDOWS_GNU_LINKER="$gcc" \
  cargo build --release --locked --target "$target" --manifest-path helper/Cargo.toml
mkdir -p bin
cp "helper/target/$target/release/pixel-cat-helper.exe" bin/
echo "Built windows/bin/pixel-cat-helper.exe"
