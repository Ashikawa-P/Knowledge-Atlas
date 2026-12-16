#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")"
export PYTHONDONTWRITEBYTECODE=1
if [ -x ./runtime/bin/python3 ]; then exec ./runtime/bin/python3 -B ./server.py "$@"; fi
exec python3 -B ./server.py "$@"
