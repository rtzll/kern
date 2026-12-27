#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

# Workers Builds runs on Linux without a system installation of Baku.
# Pin the complete headless Blender distribution and verify before unpacking.
if ! command -v ba >/dev/null && [[ "$(uname -sm)" == "Linux x86_64" ]]; then
  tools="$(mktemp -d)"
  trap 'rm -rf "$tools"' EXIT
  archive=baku-0.7.5-linux-x64.tar.zst
  checksum=6fb277ebde27c2454645a63e68ce93a7a7e7de82766e4c98cf35bc5a19a32ac5
  curl -fsSL --retry 3 "https://github.com/anomalyco/baku/releases/download/v0.7.5/$archive" -o "$tools/$archive"
  printf '%s  %s\n' "$checksum" "$tools/$archive" | sha256sum -c -
  tar --zstd -xf "$tools/$archive" -C "$tools"
  export PATH="$tools/baku-0.7.5-linux-x64/bin:$PATH"

  # Blender links X11 and GL even without a display. On minimal Ubuntu
  # images unpack the client libraries locally, without installing as root.
  if ldd "$(command -v ba-daemon)" | grep 'not found'; then
    (
      cd "$tools"
      mkdir -p lists/partial
      apt=(apt-get -o "Dir::State::lists=$tools/lists" -o Acquire::Languages=none)
      "${apt[@]}" update -qq
      "${apt[@]}" download libx11-6 libxext6 libsm6 libice6 libgl1 libglx0 libglvnd0 \
        libxcb1 libxau6 libxdmcp6 libbsd0 libmd0
      for package in *.deb; do dpkg-deb -x "$package" libs; done
    )
    export LD_LIBRARY_PATH="$tools/libs/usr/lib/x86_64-linux-gnu${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
  fi
fi

./rebuild.sh --site
npm run typecheck
npm test
