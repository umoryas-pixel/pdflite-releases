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

# ---- Android test build: {"version","mode":"android-test","build":N,"apk":"Rasm-V-android-N.apk"}
# A GitHub pre-release android-test-N with the APK. Pre-releases are never "Latest", so Windows
# updates are untouched; Android test installs find it through their in-app update check.
if [ "$MODE" = android-test ]; then
  B=$(jq -r .build "$REQ"); APK=$(jq -r .apk "$REQ")
  [[ "$B" =~ ^[0-9]+$ ]] || fail "build must be a number"
  [ "$APK" = "Rasm-${V}-android-${B}.apk" ] || fail "apk must be Rasm-${V}-android-${B}.apk"
  [ -f "publish/$APK" ] || fail "publish/$APK is missing"
  if [ -f publish/SHA256SUMS.txt ]; then
    want=$(grep -E "[ */]$APK\$" publish/SHA256SUMS.txt | head -1 | cut -d' ' -f1)
    [ -n "$want" ] && [ "$(sha256sum "publish/$APK" | cut -d' ' -f1)" = "$want" ] || fail "$APK sha256 differs from SHA256SUMS.txt"
  fi
  # Optional smaller APK for 64-bit phones. Its name must sort after the full one and is uploaded
  # after it: builds up to 10040 take the first .apk of the release, which must run on every phone.
  A64=$(jq -r '.apk_arm64 // ""' "$REQ")
  if [ -n "$A64" ]; then
    [ "$A64" = "Rasm_arm64-${V}-android-${B}.apk" ] || fail "apk_arm64 must be Rasm_arm64-${V}-android-${B}.apk"
    [ -f "publish/$A64" ] || fail "publish/$A64 is missing"
    (cd publish && grep -E "[ */]$A64\$" SHA256SUMS.txt | sha256sum -c -) || fail "$A64 sha256 differs from SHA256SUMS.txt"
  fi
  T="android-test-$B"
  if gh release view "$T" --repo "$REPO" >/dev/null 2>&1; then log "GitHub pre-release $T already exists, not created again"
  else
    jq -r '.notes // "Rasm for Android test build."' "$REQ" > /tmp/notes.txt
    gh release create "$T" --repo "$REPO" --prerelease --latest=false --title "Rasm Android $V (test build $B)" --notes-file /tmp/notes.txt "publish/$APK"
    log "GitHub pre-release $T created"
  fi
  if [ -n "$A64" ]; then
    gh release upload "$T" --repo "$REPO" --clobber "publish/$A64"
    h=$(curl -fsSL --retry 3 "https://github.com/$REPO/releases/download/$T/$A64" | sha256sum | cut -d' ' -f1)
    [ "$h" = "$(sha256sum "publish/$A64" | cut -d' ' -f1)" ] || fail "downloaded $A64 sha256 differs"
    log "64-bit download: https://github.com/$REPO/releases/download/$T/$A64"
  fi
  u="https://github.com/$REPO/releases/download/$T/$APK"
  h=$(curl -fsSL --retry 3 "$u" | sha256sum | cut -d' ' -f1)
  [ "$h" = "$(sha256sum "publish/$APK" | cut -d' ' -f1)" ] || fail "downloaded APK sha256 differs"
  log "download: $u"
  log "apk sha256 $h"
  log "PUBLISHED Android test build $B"
  exit 0
fi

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
CF=https://api.cloudflare.com/client/v4
cfget() { curl -sS -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" "$CF$1"; }
v=$(cfget /user/tokens/verify); log "token check: $(echo "$v" | jq -c '{success, status: .result.status, errors: [.errors[]?.code]}')"
ids=""
[ -n "${CLOUDFLARE_ACCOUNT_ID:-}" ] && ids="$CLOUDFLARE_ACCOUNT_ID"
ids="$ids $(cfget /accounts | jq -r '.result[]?.id' 2>/dev/null) $(cfget /memberships | jq -r '.result[]?.account.id' 2>/dev/null)"
found=""
for a in $ids; do
  r=$(cfget "/accounts/$a/pages/projects/$PROJECT")
  if [ "$(echo "$r" | jq -r .success)" = true ]; then found=$a; break; fi
  log "account ${a:0:6}…: project $PROJECT not readable, errors $(echo "$r" | jq -c '[.errors[]?|{code,message}]')"
done
[ -n "$ids" ] || log "this token can list no accounts (no Account Settings Read); add secret CLOUDFLARE_ACCOUNT_ID"
[ -n "$found" ] || fail "token cannot reach Pages project $PROJECT. Nothing was published"
export CLOUDFLARE_ACCOUNT_ID=$found
log "Cloudflare account ${found:0:6}… and project $PROJECT reachable"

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
