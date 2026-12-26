#!/usr/bin/env bash
# Each run has an independent directory. Keep completed samples on failure.
set -uo pipefail
cd "$(dirname "$0")/../.." || exit 2
lab=scripts/voice-lab
out=$(mktemp -d "${TMPDIR:-/tmp}/huginn-voice.XXXXXXXX") || exit 2
printf 'Results in %s\n' "$out"

case "${1:-quick}" in
   quick) cases=(api gateway) ;;
   network) cases=(check matrix slow duplex blocked tcp handoff outages combined constrained expiry) ;;
   bugs) cases=(replay fastmute mute sweep duplicate doublemute signal publish close camera screen cancel retry switch limit overflow) ;;
   all) cases=(api gateway replay check fastmute mute doublemute duplicate signal cancel retry switch publish close camera screen limit overflow sweep matrix slow duplex blocked tcp handoff outages combined constrained expiry) ;;
   *) cases=("$@") ;;
esac

result=0
for name in "${cases[@]}"; do
   [[ "$name" =~ ^[a-z]+$ ]] || exit 2
   case "$name" in
      api) command=(packages/huginn-api/node_modules/.bin/vitest run --config "$lab/vitest.config.ts" --reporter=json) ;;
      gateway|replay) command=(bun --no-env-file "$lab/$name.ts") ;;
      *) command=(bun --no-env-file "$lab/media.ts" "$name") ;;
   esac
   printf 'Running %s\n' "$name"
   "${command[@]}" > "$out/$name.jsonl" 2> "$out/$name.stderr"
   status=$?
   if [[ ! -s "$out/$name.jsonl" ]]; then status=2; fi
   if ((status > result)); then result=$status; fi
   printf '%s\t%s\n' "$name" "$status" | tee -a "$out/status.tsv"
done
exit "$result"
