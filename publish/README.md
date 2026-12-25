# Publishing Rasm (no laptop needed)

Pushing a commit that changes `publish/request.json` (on any branch) runs the
**Publish Rasm** workflow on GitHub:

1. checks the files below agree with each other (version, signature, URLs, SHA256);
2. creates the GitHub release `vX.Y.Z` here, marked **Latest** (skipped if it exists);
3. deploys the website `rasm-site/` + `download/` to Cloudflare Pages project `rasm-pdf`
   (rasm.omarlabs.net, rasm-pdf.pages.dev);
4. checks both update feeds report the new version and the site installer's SHA256;
5. writes `publish/RESULT.md`, removes the installer from the branch, sets mode `done`,
   and copies the updated `rasm-site/` to `main`.

## Files to put in `publish/`

| file | what |
|---|---|
| `request.json` | `{"version":"1.0.9","mode":"publish","site_overlay":"site-files.zip"}` (`site_overlay` optional; `mode` `check` only compares `rasm-site/` with the live site) |
| `Rasm_X.Y.Z_x64-setup.exe` + `.sig` | installer signed with the original updater key |
| `latest.json` | update feed whose URL is the GitHub release asset |
| `site-latest.json` | same feed with URL `https://rasm-pdf.pages.dev/download/Rasm_X.Y.Z_x64-setup.exe` |
| `SHA256SUMS.txt` | optional, checked |
| site overlay zip | optional, unzipped over `rasm-site/` before deploying |

## One-time setup

Repository secret `CLOUDFLARE_API_TOKEN` (Cloudflare token with Account > Cloudflare Pages > Edit
and Account Settings > Read). Optional secret `CLOUDFLARE_ACCOUNT_ID`.
Tokens and the signing password are never committed.

## Android test builds

`request.json` = `{"version":"1.0.10","mode":"android-test","build":10037,"apk":"Rasm-1.0.10-android-10037.apk","notes":"…"}`
with the APK (and optionally `SHA256SUMS.txt`) in `publish/`. Creates the GitHub **pre-release**
`android-test-<build>` (never Latest, so Windows updates are untouched), checks the downloaded APK's
SHA256, then removes the APK from the branch and sets mode `done`.

Optional `"apk_arm64":"Rasm_arm64-1.0.10-android-10037.apk"`: a smaller APK for 64-bit phones, listed in
`SHA256SUMS.txt`. The app offers it to phones that can run it (from build 10041); all others get `apk`.
