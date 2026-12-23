#!/usr/bin/env bash
#
# One detector for the recurring C2 loader, shared by every place that has to say no.
# This copy lives at .github/scan-c2.sh so that repos whose deploy workflow carries
# `paths-ignore: .github/**` (kolbo-map) can receive guard updates without triggering a
# production deploy. kolbo-api keeps its copy at scripts/security/scan-c2.sh because its
# deploy gate already references that path.
#
# Callers:
#   - .github/workflows/malware-scan.yml   (every push / PR)
#   - ~/.git-hooks-global/pre-commit       (staged content, before it becomes a commit)
#
# It used to live in three places with three different rule sets, and that is exactly how
# the 2026-08-16 infection reached master: the local hook matched only LEADING padding
# (^[ ]{100,}) while the payload pads mid-line, so the hook passed and CI failed. One file,
# one rule set, no drift.
#
# Usage:
#   scan-c2.sh                # scan tracked source (git ls-files)
#   scan-c2.sh FILE [FILE...] # scan the given files (the hook passes staged blobs)
#
# Exit 0 = clean, 1 = something matched, or something could not be checked. Deliberately
# variant-agnostic: it matches on STRUCTURE and IOCs, not on one payload, because every
# cleanup so far has been followed by a new variant that the previous signature missed.

set +e   # every exit code is handled explicitly; `bash -e` would abort on a false test
FAIL=0

# NOTHING IS SKIPPED IN SILENCE. A name with a space used to be cut into two names, a Hebrew
# name came from git in quotes and escapes, and neither was a file, so the loops below passed
# over both and the scan said "clean". Hence: names are split at line ends only and never
# expanded, git gives them as they are (-z), and a name that is no readable file is a failure.
IFS=$'\n'
set -f
# One name per line. A line end inside a name becomes "?", so that file is reported as
# unreadable. A name that starts with "-" would be read by grep as an option.
names() { tr '\n\0' '?\n' | tr -d '\r' | sed 's|^-|./-|'; }
# In some other locales grep -P refuses to run at all.
export LC_ALL=C.UTF-8
# What the tools below complain about: a check that did not run is not a clean result.
ERRORS=$(mktemp) || { echo "scan-c2: no temporary file, nothing was checked"; exit 1; }
trap 'rm -f "$ERRORS"' EXIT

if [ "$#" -gt 0 ]; then
  ASSETS=$(printf '%s\0' "$@" | names)
  FILES=$ASSETS
else
  ASSETS=$(git ls-files -z | names)
  FILES=$(printf '%s\n' "$ASSETS" | grep -E '\.(js|mjs|cjs|ts)$' \
    | grep -vE '(^|/)(node_modules|dist|build)/|\.min\.(js|ts)$')
fi
if [ -z "$ASSETS" ]; then
  echo "scan-c2: no list of files (is this a git checkout?), nothing was checked"
  exit 1
fi

# NO EARLY EXIT ON AN EMPTY SOURCE LIST.
# This used to `exit 0` when a repo had no *.js/*.ts, which skipped section 5 — the
# dropper-kit checks — entirely. kolbo-skills and kolbo-claude-plugin are asset/markdown
# repos with zero JS, so they reported "clean" on 2026-09-11 while a fake
# public/fonts/fa-solid-500.woff2 sat in the default branch. An early return keyed on one
# file class must never decide whether a different file class gets checked.
if [ -z "$FILES" ]; then
  echo "scan-c2: no *.js/*.ts source; running asset checks only"
fi

report() {
  # $1 = file, $2 = message. GitHub renders ::error, a terminal just sees the text.
  if [ -n "$GITHUB_ACTIONS" ]; then
    echo "::error file=$1::$2"
  else
    echo "  x $1: $2"
  fi
  FAIL=1
}

for f in $ASSETS; do
  [ -f "$f" ] && [ -r "$f" ] || report "$f" "could not be read, so it was not checked"
done

# Batched on purpose: one grep over the whole list, not one grep per file. The per-file
# loop this replaced took over five minutes on a dev checkout (a process spawn per file,
# three times over) — slow enough that someone would be tempted to skip it.
scan_list() { printf '%s\n' "$FILES" | xargs -d '\n' -r "$@" 2>>"$ERRORS"; }

# 1. Injection padding: a long run of spaces followed by code, ANYWHERE in the line.
#    Every variant to date hides the payload behind padding after a real statement
#    (`module.exports = router;` + 200 spaces + code). 100 is calibrated: catches the
#    real payload, zero false positives repo-wide.
if [ -n "$FILES" ]; then

# TABS COUNT. The kolbo-code postcss.config.mjs payload found live on 2026-09-11 padded
# with 273 TAB characters, not spaces: this check scored 0 on it and only the IOC list
# below caught the file. Every previous variant dropped its IOC strings eventually, so a
# space-only padding check is one rename away from missing the whole family.
for f in $(scan_list grep -lP '[ 	]{100,}\S'); do
  report "$f" "injection padding (100+ spaces/tabs mid-line followed by code)"
done

# 2. Known IOCs across every observed variant (A8-1955, A9-1672, EtherHiding). The 2026-08
#    variant carries NO hardcoded IP — it resolves the C2 from chain state — so
#    eth_getBlockByNumber and the ESM require-shim are the load-bearing entries here.
IOC="eth_getBlockByNumber|blockscout\.com/api|166\.88\.[0-9]+\.[0-9]+|136\.0\.9\.8|global\['_V'\]|global\['!'\]"
# A scanner necessarily contains the strings it hunts for. This exclusion is deliberately
# NARROW and applies to this check alone — the padding, unicode-density, font-magic and
# binary-JS checks still run on these files, so naming a payload security-scan.mjs buys
# an attacker nothing.
GUARD_FILES='(^|/)(security-scan(\.test)?|source-guard)\.mjs$|(^|/)scan-c2\.sh$|(^|/)malware-scan\.ya?ml$|(^|/)INCIDENT-.*\.md$'
for f in $(scan_list grep -lE "$IOC"); do
  printf '%s
' "$f" | grep -qE "$GUARD_FILES" && continue
  report "$f" "known C2 loader IOC present"
done

# 2b. The ESM require-shim, but ONLY in a CommonJS file. `createRequire(import.meta.url)`
#     is how a real .mjs script reaches a CJS dependency (scripts/model-icons/*.mjs does
#     exactly that, legitimately). In a .js/.cjs file it means someone appended ESM syntax
#     to a CommonJS module — which is precisely what the 2026-08 payload does, and what
#     crashed the production boot check.
for f in $(scan_list grep -lF 'createRequire(import.meta'); do
  case "$f" in
    *.mjs) continue ;;
  esac
  report "$f" "ESM require-shim inside a CommonJS file — injected loader signature"
done

# 3. Unicode-escape obfuscation density. The loader encodes nearly every string as \uXXXX
#    to defeat plain grep; legitimate source never does this at volume in one file. Narrow
#    with a fixed-string pass first, then count only the handful that contain any at all.
for f in $(scan_list grep -lF '\u00'); do
  n=$(grep -oP '\\u00[0-9a-fA-F]{2}' "$f" 2>>"$ERRORS" | wc -l)
  if [ "${n:-0}" -gt 100 ]; then
    report "$f" "$n unicode escapes — obfuscated payload signature"
  fi
done

fi   # end of the source-text checks; ASSET checks below ALWAYS run

# 5. The DROPPER KIT — the carrier, not the payload. Checks 1-4 only ever looked at
#    *.js/*.mjs/*.cjs/*.ts, so the three files that actually gave the loader execution on
#    2026-08-16 were invisible to this scanner by construction:
#      .vscode/settings.json  task.allowAutomaticTasks:true — overrides the user-level
#                             "off", and carries its own inline runOn:folderOpen task
#      .vscode/tasks.json     runOn:folderOpen, hide:true -> node ./public/fonts/*.woff2
#      public/fonts/*.woff2   not a font: magic bytes 20202020 (spaces), JS inside
#    Removing 2 of the 3 is what failed five cleanups in a row. Never narrow this back to
#    a source-file extension list.

# 5a. A font must start with a real font signature: wOF2 / wOFF / OTTO / 00010000 / true / ttcf.
for f in $(printf '%s\n' "$ASSETS" | grep -iE '\.(woff2?|ttf|otf|ttc)$'); do
  [ -f "$f" ] || continue
  magic=$(head -c 4 "$f" 2>/dev/null | od -An -v -tx1 | tr -d ' \n')
  case "$magic" in
    774f4632|774f4646|4f54544f|00010000|74727565|74746366) ;;
    *) report "$f" "not a font — magic bytes '$magic', expected wOF2/wOFF/OTTO/00010000" ;;
  esac
done

# 5b. No binary asset may contain executable JavaScript.
for f in $(printf '%s\n' "$ASSETS" | grep -iE '\.(woff2?|ttf|otf|ttc|eot|png|jpe?g|gif|webp|ico|mp4|mp3|wav|zip|7z|exe|dll|pdf)$'); do
  [ -f "$f" ] || continue
  if grep -qaE "require\(|module\.exports|child_process|createRequire|process\.(env|argv)|eval\(" "$f" 2>>"$ERRORS"; then
    report "$f" "JavaScript inside a binary asset — dropper disguised as media"
  fi
done

# 5c. The editor auto-execution vector, in both files that can arm it.
for f in $(printf '%s\n' "$ASSETS" | grep -E '(^|/)\.vscode/(settings|tasks)\.json$'); do
  [ -f "$f" ] || continue
  case "$f" in
    */tasks.json)
      grep -q 'folderOpen' "$f" 2>>"$ERRORS" \
        && report "$f" "runs on folderOpen — editor auto-execution vector" ;;
    */settings.json)
      grep -qE '"task\.allowAutomaticTasks" *: *"?(on|true)"?' "$f" 2>>"$ERRORS" \
        && report "$f" "task.allowAutomaticTasks overrides the user-level off — auto-execution vector"
      grep -q '"runOn" *: *"folderOpen"' "$f" 2>>"$ERRORS" \
        && report "$f" "inline runOn:folderOpen task in workspace settings" ;;
  esac
done

# A warning means the check did run; anything else means it did not.
if grep -v ': warning: ' "$ERRORS"; then
  report ".github/scan-c2.sh" "a check could not run (see the lines above), so this is not a clean result"
fi

if [ "$FAIL" -ne 0 ]; then
  echo ""
  echo "Malware guard FAILED. Do not merge or deploy."
  echo "Runbook: memory project_recurring_c2_malware"
  exit 1
fi

echo "scan-c2: clean"
exit 0
