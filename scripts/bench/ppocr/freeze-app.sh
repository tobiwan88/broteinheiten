#!/bin/sh
# Frozen copies of the app at a commit (default HEAD), so that work on src/ does not change a running
# benchmark: .cache/ppocr-app as committed, .cache/ppocr-app-ru with Cyrillic nutrient names and units.
set -e
root=$(cd "$(dirname "$0")/../../.." && pwd)
cd "$root"
for name in ppocr-app ppocr-app-ru; do
  rm -rf ".cache/$name"
  mkdir -p ".cache/$name"
  git archive "${1:-HEAD}" src package.json tsconfig.json | tar -x -C ".cache/$name"
  ln -s "$root/node_modules" ".cache/$name/node_modules"
done
python3 -I scripts/bench/ppocr/add-cyrillic-names.py .cache/ppocr-app-ru/src/lib/core/ml
