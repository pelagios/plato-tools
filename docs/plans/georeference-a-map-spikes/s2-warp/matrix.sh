#!/usr/bin/env bash
cd "$(dirname "$0")"; export PORT=18431
PY=/home/stephen/PycharmProjects/valor/.venv/bin/python3
H=~/.config/plato-tools/heavy.sh
one() {  # browser size fit fmt mesh extras...
  local src=png tag=; for a in "${@:6}"; do case $a in src=*) src=${a#src=};; tag=*) tag=-${a#tag=};; esac; done
  local lab="$1-$2-$3-$4-m$5-$src$tag"
  HEAVY_HIGH=8G HEAVY_MAX=10G $H python3 driver.py "$@" 2>&1 | tail -1 | cut -c1-600
  [ -f out/$lab.pmtiles ] && HEAVY_HIGH=8G HEAVY_MAX=10G $H $PY verify.py $lab > logs/verify-$lab.txt 2>&1
  true
}
mkdir -p logs
for s in 25 50 100; do for f in helmert tps; do for fm in png webp; do one chromium $s $f $fm 64; done; done; done
echo MATRIX1 DONE
