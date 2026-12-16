#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
work="${BUILD_DIR:-$PWD/.build}"
mkdir -p "$work"
get() {
  local url="$1" out="$2" hash="$3"
  if [[ ! -f "$out" ]]; then curl -fL --retry 2 "$url" -o "$out"; fi
  printf '%s  %s\n' "$hash" "$out" | sha256sum -c -
}
get https://www.python.org/ftp/python/3.13.11/python-3.13.11-embed-amd64.zip "$work/python-windows.zip" 1ec066fb61ba5e8c73e29e048cd07c26850f74585e3a116005135b31b8004890
get 'https://github.com/astral-sh/python-build-standalone/releases/download/20251209/cpython-3.13.11%2B20251209-x86_64-unknown-linux-gnu-install_only_stripped.tar.gz' "$work/python-linux.tar.gz" 315f01de8ed4d3c986c5b8efc20be8812544d11dc10cfe9769c685a21fb4b97a
get https://go.dev/dl/go1.25.5.linux-amd64.tar.gz "$work/go.tar.gz" 9e9b755d63b36acf30c12a9a3fc379243714c1c6d3dd72861da637f336ebb35b
mkdir -p "$work/go" "$work/staging"
tar -xzf "$work/go.tar.gz" -C "$work/go" --strip-components=1
for os in Windows Linux; do
 dest="$work/staging/Knowledge_Atlas_1.2.1_$os"
 mkdir -p "$dest/runtime"
 cp -a assets vendor examples atlas_store.py server.py README.md THIRD-PARTY-GO.txt "$dest/"
 if [[ "$os" = Windows ]]; then
  unzip -qo "$work/python-windows.zip" -d "$dest/runtime"
  printf 'python313.zip\n.\n..\n' > "$dest/runtime/python313._pth"
  GOOS=windows GOARCH=amd64 CGO_ENABLED=0 GOTOOLCHAIN=local "$work/go/bin/go" build -trimpath -ldflags='-s -w' -o "$dest/Knowledge_Atlas.exe" launchers/main.go
  sed 's/$/\r/' launchers/Knowledge_Atlas.cmd > "$dest/Knowledge_Atlas.cmd"
 else
  tar -xzf "$work/python-linux.tar.gz" -C "$dest/runtime" --strip-components=1
  GOOS=linux GOARCH=amd64 CGO_ENABLED=0 GOTOOLCHAIN=local "$work/go/bin/go" build -trimpath -ldflags='-s -w' -o "$dest/Knowledge_Atlas" launchers/main.go
  cp launchers/Knowledge_Atlas.sh "$dest/"
 fi
done
mkdir -p "$work/output"
(cd "$work/staging" && zip -qr "$work/output/Knowledge_Atlas_v1.2.1_Windows_x64.zip" Knowledge_Atlas_1.2.1_Windows)
tar -czf "$work/output/Knowledge_Atlas_v1.2.1_Linux_x64.tar.gz" -C "$work/staging" Knowledge_Atlas_1.2.1_Linux
