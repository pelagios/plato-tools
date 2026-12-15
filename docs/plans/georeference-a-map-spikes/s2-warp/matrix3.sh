#!/usr/bin/env bash
cd "$(dirname "$0")"; source <(sed -n '/^one()/,/^}/p' matrix.sh | sed '1i export PORT=18431; PY=/home/stephen/PycharmProjects/valor/.venv/bin/python3; H=~/.config/plato-tools/heavy.sh')
mkdir -p logs
one webkit 50 helmert png 1
one webkit 50 helmert webp 1
one chromium 50 tps webp 16
one chromium 50 tps webp 8
one chromium 150 helmert webp 64
one chromium 200 helmert webp 64
one chromium 100 helmert webp 64 z=16 tag=z16
HEAVY_HIGH=8G HEAVY_MAX=10G ~/.config/plato-tools/heavy.sh python3 driver.py chromium 100 tps webp 64 cancel_after=12 nosave=1 tag=cancel 2>&1 | tail -1 | cut -c1-400
echo MATRIX3 DONE
