#!/usr/bin/env bash
# Four independent stills of the same layout. Never save the working scenes.
set -euo pipefail
cd "$(dirname "$0")/.."
params=$(node -p 'JSON.stringify({root:process.cwd(), original:true})')
mkdir -p .work
render() (
  local name=$1 variant=$2 session="kern-study-$$-$1"
  run() { ba --session "$session" "$@"; }
  run session.reset --width 1600 --height 1440 --fps 24
  trap 'run session.shutdown' EXIT
  run script scene/kern.js --root "$PWD" --params "$params"
  run script concepts/studies.js --root "$PWD" --params "{\"variant\":$variant}"
  run render.frame --preset workbench --frame 1 --width 800 --height 450 \
    --path "$PWD/.work/$name-preview.png"
  run render.frame --frame 1 --path "$PWD/concepts/$name.png"
)
names=(00-original 01-chalk 02-graphite 03-aluminium)
pids=()
for i in "${!names[@]}"; do
  name=${names[$i]}
  render "$name" "$((i-1))" >".work/$name.jsonl" 2>&1 &
  pids+=("$!")
done
failed=0
for i in "${!pids[@]}"; do
  if ! wait "${pids[$i]}"; then
    echo "Render failed: see .work/${names[$i]}.jsonl" >&2
    failed=1
  fi
done
if ((failed)); then exit 1; fi
if command -v magick >/dev/null; then
  magick -font scene/IBMPlexSans-SemiBold.ttf -pointsize 23 -gravity NorthWest \
    -fill '#202426' -background '#eeeeea' \
    \( concepts/00-original.png -resize 1000x -annotate +32+26 '00   Original' \) \
    \( concepts/01-chalk.png -resize 1000x -annotate +32+26 '01   Chalk' \) +append \
    \( \( concepts/02-graphite.png -resize 1000x -annotate +32+26 '02   Graphite' \) \
       \( concepts/03-aluminium.png -resize 1000x -annotate +32+26 '03   Aluminium' \) +append \) \
    -append -gravity center -splice 3x3 concepts/comparison.png
fi
