#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

if [[ $# -gt 1 || ( $# -eq 1 && ${1:-} != --renders && ${1:-} != --site ) ]]; then
  echo "Usage: ./rebuild.sh [--renders|--site]" >&2
  exit 2
fi

npm ci --prefix viewer --ignore-scripts --no-audit --no-fund
mkdir -p .work
session="kern-$$"
params=$(node -p 'JSON.stringify({root:process.cwd()})')
: > .work/build.jsonl
run() {
  ba --session "$session" "$@" >> .work/build.jsonl || {
    echo "Baku failed during $1. See .work/build.jsonl for details." >&2
    tail -c 2048 .work/build.jsonl >&2
    return 1
  }
}
echo "Building the keyboard and checking all 144 animation frames…"
run session.reset --width 1600 --height 1440 --fps 24
trap 'run session.shutdown' EXIT
run script scene/kern.js --root "$PWD" --params "$params"
run script scene/check.js --root "$PWD"
run script scene/finish.js --root "$PWD" --params "$params"
run script scene/export.js --root "$PWD/.work"

if [[ ${1:-} == --renders ]]; then
  echo "Rendering two stills and the six-second loop…"
  run render.contact_sheet --preset workbench --frames '[1,36,75,108,144]' \
    --cols 5 --tile_width 320 --tile_height 288 --path "$PWD/.work/poses.png"
  run render.frame --frame 1 --width 2560 --height 1440 --path "$PWD/Kern-assembled.png"
  run render.frame --frame 75 --width 2400 --height 2160 --path "$PWD/Kern-exploded.png"
  run render.sequence --frame_start 1 --frame_end 144 --width 1200 --height 1080 \
    --fps 24 --samples 16 --out_dir "$PWD/.work/frames" --encode_mp4 "$PWD/Kern.mp4"
fi

echo "Bundling the offline viewer…"
if [[ ${1:-} == --site ]]; then
  node viewer/build.cjs --site
else
  node viewer/build.cjs
  printf 'Open %s/index.html in your browser.\n' "$PWD"
fi
