# Copies every published Rasm release (and the current website) from GitHub to this computer.
# Installed as a scheduled task "Rasm sync" (at logon + every hour). Safe to run any time.
# Files: D:\claude\Rasm-Releases\<tag>\..., D:\claude\Rasm-Releases\site-current\, sync.log
param([string]$Dest = 'D:\claude\Rasm-Releases', [string]$Repo = 'umoryas-pixel/pdflite-releases')
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
New-Item -ItemType Directory -Force -Path $Dest | Out-Null
$log = Join-Path $Dest 'sync.log'
function Log($m) { $line = "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') $m"; Add-Content -Path $log -Value $line; Write-Host $line }
$h = @{ 'User-Agent' = 'rasm-sync'; 'Accept' = 'application/vnd.github+json' }
try {
  $rels = Invoke-RestMethod -Headers $h -Uri "https://api.github.com/repos/$Repo/releases?per_page=30"
} catch { Log "offline or GitHub unreachable: $($_.Exception.Message)"; exit 0 }
$new = 0
foreach ($r in $rels) {
  if ($r.draft -or $r.prerelease -or -not $r.tag_name.StartsWith('v')) { continue }
  $dir = Join-Path $Dest $r.tag_name
  New-Item -ItemType Directory -Force -Path $dir | Out-Null
  foreach ($a in $r.assets) {
    $f = Join-Path $dir $a.name
    if ((Test-Path $f) -and ((Get-Item $f).Length -eq $a.size)) { continue }
    $tmp = "$f.part"
    Invoke-WebRequest -UseBasicParsing -Headers @{ 'User-Agent' = 'rasm-sync' } -Uri $a.browser_download_url -OutFile $tmp
    if ((Get-Item $tmp).Length -ne $a.size) { Remove-Item $tmp -Force; Log "size mismatch, will retry: $($a.name)"; continue }
    Move-Item -Force $tmp $f; $new++; Log "copied $($r.tag_name)\$($a.name)"
  }
  if ($r.body) { Set-Content -Path (Join-Path $dir 'NOTES.txt') -Value $r.body -Encoding UTF8 }
}
# website as last published (rasm-site/ on main)
try {
  $sha = (Invoke-RestMethod -Headers $h -Uri "https://api.github.com/repos/$Repo/commits/main").sha
  $mark = Join-Path $Dest 'site-current.sha'
  if (-not (Test-Path $mark) -or (Get-Content $mark -Raw).Trim() -ne $sha) {
    $zip = Join-Path $env:TEMP 'rasm-site-main.zip'; $x = Join-Path $env:TEMP 'rasm-site-main'
    Invoke-WebRequest -UseBasicParsing -Headers @{ 'User-Agent' = 'rasm-sync' } -Uri "https://codeload.github.com/$Repo/zip/$sha" -OutFile $zip
    if (Test-Path $x) { Remove-Item $x -Recurse -Force }
    Expand-Archive -Path $zip -DestinationPath $x -Force
    $src = Get-ChildItem $x -Directory | Select-Object -First 1
    $site = Join-Path $src.FullName 'rasm-site'
    if (Test-Path $site) {
      $out = Join-Path $Dest 'site-current'
      if (Test-Path $out) { Remove-Item $out -Recurse -Force }
      Copy-Item $site $out -Recurse
      Set-Content -Path $mark -Value $sha; Log "website copy updated ($($sha.Substring(0,7)))"
    }
    Remove-Item $zip, $x -Recurse -Force -ErrorAction SilentlyContinue
  }
} catch { Log "website copy skipped: $($_.Exception.Message)" }
Log "sync done, $new new file(s)"
