#!/bin/bash
set -euo pipefail
# This was the publicly confirmed production revision when automatic deploys
# were disabled. The verification bootstrap branches from older public main.
production_floor=264a461b9c233ae02f42bcb19cfeaca99a668bcb
revision="${1:-}"
if [[ ! "$revision" =~ ^[a-f0-9]{40}$ ]] ||
   ! git cat-file -e "$production_floor^{commit}" 2>/dev/null ||
   ! git merge-base --is-ancestor "$production_floor" "$revision"; then
  printf '%s\n' 'Production is blocked: the candidate does not descend from the deployed Lusso baseline.' >&2
  exit 1
fi
