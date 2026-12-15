#!/usr/bin/env bash
cd "$(dirname "$0")"; source <(sed -n '/^one()/,/^}/p' matrix.sh | sed '1i export PORT=18431; PY=/home/stephen/PycharmProjects/valor/.venv/bin/python3; H=~/.config/plato-tools/heavy.sh')
mkdir -p logs
one chromium 25 helmert png 64 grow=0 tag=grow0
one chromium 25 helmert png 1
one chromium 50 helmert png 64 z=15 tag=z15
one chromium 50 tps webp 64 z=15 tag=z15
one chromium 50 tps webp 32
one chromium 50 tps webp 128
one chromium 50 helmert png 1
one chromium 50 helmert png 64 smooth=low tag=low
one chromium 50 helmert png 64 smooth=high tag=high
one chromium 50 helmert png 64 tiffLevel=1 tag=tz1
one chromium 25 helmert webp 64 src=jpg
one chromium 50 helmert webp 64 src=jpg
one chromium 100 helmert webp 64 src=jpg
one firefox 50 helmert png 64
one firefox 50 helmert webp 64
one webkit 50 helmert png 64
one webkit 50 helmert webp 64
echo MATRIX2 DONE
