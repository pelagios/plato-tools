#!/usr/bin/env bash
# rsvg-convert (librsvg) and the fonts Wikimedia Commons draws a map's labels in (DejaVu Sans, Noto Sans), on a GitHub
# runner, for the test that renders a map made in Chora as Commons would (test/chora-export-rsvg.test.js): absent, it fails.
#
# Each attempt has a limit, and those after the first leave out the mirror the runner asks first: Azure's once sent 50 MB
# in eighteen minutes, failing nothing, so that neither apt's own retries nor another attempt at it would have helped
# (22 December 2026). The Microsoft repository in the runner's image, which nothing here is installed from, once answered
# 403 and failed "apt-get update": it is left out from the start.
set -uo pipefail
sudo rm -f /etc/apt/sources.list.d/microsoft-prod.*
OPTIONS=(-q -o Acquire::Retries=2 -o Acquire::http::Timeout=15 -o DPkg::Lock::Timeout=60)
install() {
  sudo timeout -k 10 90 apt-get "${OPTIONS[@]}" update &&
    sudo timeout -k 10 120 apt-get "${OPTIONS[@]}" install -y --no-install-recommends librsvg2-bin fontconfig fonts-dejavu-core fonts-noto-core
}
for attempt in 1 2 3; do
  if install; then rsvg-convert --version; exit; fi
  echo "::warning::apt: attempt $attempt failed, or passed its limit"
  sudo sed -i '/azure/d' /etc/apt/apt-mirrors.txt 2>/dev/null
  sudo dpkg --configure -a
  sleep "${CI_APT_WAIT:-10}"
done
echo "::error::rsvg-convert and its fonts could not be installed in three attempts"
exit 1
