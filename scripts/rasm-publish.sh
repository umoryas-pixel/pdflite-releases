#!/usr/bin/env bash
# Publishes a Rasm Windows release from publish/ : GitHub release (--latest) + Cloudflare Pages site.
# Runs in GitHub Actions (see .github/workflows/publish-rasm.yml). Writes publish/RESULT.md.
set -euo pipefail
REPO="${GITHUB_REPOSITORY:-umoryas-pixel/pdflite-releases}"
LIVE="https://rasm.omarlabs.net"
PROJECT="rasm-pdf"
REQ=publish/request.json
RESULT=publish/RESULT.md
log() { echo "$*"; echo "- $*" >> "$RESULT"; }
fail() { log "FAILED: $*"; exit 1; }

: > "$RESULT"
echo "# Rasm publish result ($(date -u +%Y-%m-%dT%H:%M:%SZ), run ${GITHUB_RUN_ID:-local})" >> "$RESULT"
[ -f "$REQ" ] || fail "publish/request.json is missing"
V=$(jq -r .version "$REQ"); MODE=$(jq -r '.mode // "publish"' "$REQ")
OVERLAY=$(jq -r '.site_overlay // empty' "$REQ")
EXE="Rasm_${V}_x64-setup.exe"
log "version $V, mode $MODE"
[ "$MODE" = done ] && { log "already published earlier, nothing to do"; exit 0; }

# ---- checks on the request files
if [ "$MODE" = publish ]; then
  for f in "$EXE" "$EXE.sig" latest.json site-latest.json; do [ -f "publish/$f" ] || fail "publish/$f is missing"; done
  [ "$(jq -r .version publish/latest.json)" = "$V" ] || fail "latest.json version is not $V"
  [ "$(jq -r .version publish/site-latest.json)" = "$V" ] || fail "site-latest.json version is not $V"
  sig=$(tr -d '\n\r' < "publish/$EXE.sig")
  [ "$(jq -r '.platforms["windows-x86_64"].signature' publish/latest.json)" = "$sig" ] || fail "latest.json signature differs from $EXE.sig"
  [ "$(jq -r '.platforms["windows-x86_64"].signature' publish/site-latest.json)" = "$sig" ] || fail "site-latest.json signature differs from $EXE.sig"
  case "$(jq -r '.platforms["windows-x86_64"].url' publish/latest.json)" in */releases/download/v$V/$EXE) ;; *) fail "latest.json url is not the v$V GitHub asset";; esac
  case "$(jq -r '.platforms["windows-x86_64"].url' publish/site-latest.json)" in */download/$EXE) ;; *) fail "site-latest.json url is not download/$EXE";; esac
  if [ -f publish/SHA256SUMS.txt ]; then
    want=$(grep -E "[ */]$EXE\$" publish/SHA256SUMS.txt | head -1 | cut -d' ' -f1)
    [ -z "$want" ] || [ "$(sha256sum "publish/$EXE" | cut -d' ' -f1)" = "$want" ] || fail "$EXE sha256 differs from SHA256SUMS.txt"
  fi
  size=$(stat -c %s "publish/$EXE"); [ "$size" -lt 26214400 ] || fail "$EXE is over Cloudflare's 25 MiB file limit"
  [ -n "${CLOUDFLARE_API_TOKEN:-}" ] || fail "repository secret CLOUDFLARE_API_TOKEN is not set; nothing was published"
  log "installer sha256 $(sha256sum "publish/$EXE" | cut -d' ' -f1)"
fi

# ---- site tree
if [ -n "$OVERLAY" ]; then
  [ -f "publish/$OVERLAY" ] || fail "publish/$OVERLAY is missing"
  (cd rasm-site && unzip -oq "../publish/$OVERLAY"); log "site overlay $OVERLAY applied"
fi
DIST=$(mktemp -d); cp -a rasm-site/. "$DIST/"; mkdir -p "$DIST/download"
while read -r n; do
  case "$n" in ''|'#'*) continue;; esac
  if curl -fsSL --retry 3 -o "$DIST/download/$n" "$LIVE/download/$n"; then :
  else
    tag=$(echo "$n" | sed -E 's/^Rasm_(.*)_x64-setup\.exe$/v\1/')
    curl -fsSL --retry 3 -o "$DIST/download/$n" "https://github.com/$REPO/releases/download/$tag/$n" || { rm -f "$DIST/download/$n"; log "kept installer $n not found anywhere, left out"; }
  fi
done < rasm-site-downloads.txt

if [ "$MODE" = check ]; then
  # compare the repo's site with what is live now
  diffs=0
  while IFS= read -r p; do
    p=${p#./}; u="$LIVE/$p"
    if ! curl -fsSL --retry 2 -o /tmp/live.bin "$u"; then log "missing on live: $p"; diffs=$((diffs+1)); continue; fi
    cmp -s /tmp/live.bin "rasm-site/$p" || { log "differs from live: $p"; diffs=$((diffs+1)); }
  done < <(cd rasm-site && find . -type f ! -name _headers | sort)
  log "live latest.json: $(curl -fsSL "$LIVE/download/latest.json?x=$RANDOM" | jq -r .version)"
  log "check done: $diffs difference(s) between rasm-site/ and $LIVE"
  exit 0
fi

# ---- 0) Cloudflare account (before anything is published)
if [ -z "${CLOUDFLARE_ACCOUNT_ID:-}" ]; then
  CLOUDFLARE_ACCOUNT_ID=$(curl -fsS -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" https://api.cloudflare.com/client/v4/accounts | jq -r '.result[0].id // empty' || true)
fi
if [ -z "${CLOUDFLARE_ACCOUNT_ID:-}" ]; then
  CLOUDFLARE_ACCOUNT_ID=$(curl -fsS -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" https://api.cloudflare.com/client/v4/memberships | jq -r '.result[0].account.id // empty' || true)
fi
[ -n "${CLOUDFLARE_ACCOUNT_ID:-}" ] || fail "cannot find the Cloudflare account id with this token; add secret CLOUDFLARE_ACCOUNT_ID. Nothing was published"
export CLOUDFLARE_ACCOUNT_ID
curl -fsS -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" "https://api.cloudflare.com/client/v4/accounts/$CLOUDFLARE_ACCOUNT_ID/pages/projects/$PROJECT" | jq -e .success >/dev/null || fail "token cannot read Pages project $PROJECT. Nothing was published"
log "Cloudflare account and project $PROJECT reachable"

# ---- 1) Cloudflare Pages
cp "publish/$EXE" "$DIST/download/$EXE"; cp "publish/$EXE" "$DIST/download/Rasm_x64-setup.exe"
cp publish/site-latest.json "$DIST/download/latest.json"
npx --yes wrangler@4 pages deploy "$DIST" --project-name "$PROJECT" --branch main --commit-dirty=true
log "Cloudflare Pages $PROJECT deployed"

# ---- 2) GitHub release
if gh release view "v$V" --repo "$REPO" >/dev/null 2>&1; then
  log "GitHub release v$V already exists, not created again"
else
  jq -r .notes publish/latest.json > /tmp/notes.txt
  gh release create "v$V" --repo "$REPO" --latest --title "Rasm $V" --notes-file /tmp/notes.txt \
    "publish/$EXE" "publish/$EXE.sig" publish/latest.json
  log "GitHub release v$V created (latest)"
fi

# ---- 3) verify what users get
ok=0
for i in $(seq 1 20); do
  a=$(curl -fsSL "https://github.com/$REPO/releases/latest/download/latest.json" | jq -r .version || true)
  b=$(curl -fsSL -H 'Cache-Control: no-cache' "$LIVE/download/latest.json?x=$RANDOM" | jq -r .version || true)
  if [ "$a" = "$V" ] && [ "$b" = "$V" ]; then ok=1; break; fi
  sleep 15
done
log "GitHub feed: $a, site feed: $b"
h=$(curl -fsSL "$LIVE/download/Rasm_x64-setup.exe" | sha256sum | cut -d' ' -f1)
log "site installer sha256 $h"
[ "$ok" = 1 ] && [ "$h" = "$(sha256sum "publish/$EXE" | cut -d' ' -f1)" ] || fail "verification did not match $V"
grep -qx "$EXE" rasm-site-downloads.txt || echo "$EXE" >> rasm-site-downloads.txt
log "PUBLISHED Rasm $V"
