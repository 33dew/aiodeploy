#!/usr/bin/env bash
set -euo pipefail

VERSION="${1:?usage: package-release.sh <version> <amd64|arm64>}"
ARCH="${2:?usage: package-release.sh <version> <amd64|arm64>}"
VERSION="${VERSION#v}"
TAG="v$VERSION"

case "$ARCH" in
  amd64) NODE_ARCH=x64 ;;
  arm64) NODE_ARCH=arm64 ;;
  *) echo "Unsupported architecture: $ARCH" >&2; exit 1 ;;
esac

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT_ROOT="$ROOT/release"
NAME="aiodeploy-$TAG-linux-$ARCH"
OUT="$OUT_ROOT/$NAME"
NODE_VERSION="${NODE_VERSION:-$(node -p 'process.versions.node')}"

rm -rf "$OUT" "$OUT_ROOT/deploy-$ARCH" "$OUT_ROOT/$NAME.tar.gz"
mkdir -p "$OUT/server" "$OUT/bin" "$OUT/systemd" "$OUT_ROOT/cache"

cd "$ROOT"
AIO_BUILD_VERSION="$VERSION" pnpm build
pnpm --filter @aiodeploy/server deploy --prod "$OUT_ROOT/deploy-$ARCH"

cp -R apps/server/dist/. "$OUT/server/"
find "$OUT/server" -name '*.map' -delete
cp -R "$OUT_ROOT/deploy-$ARCH/node_modules" "$OUT/server/node_modules"
printf '{\n  "name": "aiodeploy",\n  "version": "%s",\n  "private": true,\n  "type": "module"\n}\n' "$VERSION" >"$OUT/server/package.json"

NODE_DIST="node-v$NODE_VERSION-linux-$NODE_ARCH"
NODE_ARCHIVE="$OUT_ROOT/cache/$NODE_DIST.tar.xz"
if [ ! -f "$NODE_ARCHIVE" ]; then
  curl -fsSL "https://nodejs.org/dist/v$NODE_VERSION/$NODE_DIST.tar.xz" -o "$NODE_ARCHIVE"
fi
curl -fsSL "https://nodejs.org/dist/v$NODE_VERSION/SHASUMS256.txt" -o "$OUT_ROOT/cache/SHASUMS256-$NODE_VERSION.txt"
EXPECTED="$(awk -v file="$NODE_DIST.tar.xz" '$2 == file { print $1 }' "$OUT_ROOT/cache/SHASUMS256-$NODE_VERSION.txt")"
ACTUAL="$( (sha256sum "$NODE_ARCHIVE" 2>/dev/null || shasum -a 256 "$NODE_ARCHIVE") | awk '{ print $1 }')"
if [ -z "$EXPECTED" ] || [ "$EXPECTED" != "$ACTUAL" ]; then
  echo "Node.js checksum mismatch" >&2
  exit 1
fi
mkdir -p "$OUT/node"
tar -xJf "$NODE_ARCHIVE" -C "$OUT/node" --strip-components=1 \
  "$NODE_DIST/bin/node" "$NODE_DIST/LICENSE"

install -m 0755 installer/aio "$OUT/bin/aio"
install -m 0644 installer/aiodeploy.service "$OUT/systemd/aiodeploy.service"
install -m 0755 installer/install.sh "$OUT/install.sh"
printf '%s\n' "$VERSION" >"$OUT/VERSION"

tar -C "$OUT_ROOT" -czf "$OUT_ROOT/$NAME.tar.gz" "$NAME"
rm -rf "$OUT_ROOT/deploy-$ARCH"
echo "$OUT_ROOT/$NAME.tar.gz"
