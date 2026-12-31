#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
build="$(mktemp -d)"
trap 'rm -rf "$build"' EXIT
swiftc -module-cache-path "${SWIFT_MODULE_CACHE_PATH:-$build/modules}" -parse-as-library \
  Cubby/Growth.swift Cubby/Family.swift Tests/Checks.swift -o "$build/checks"
"$build/checks"
