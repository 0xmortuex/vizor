# Vizor release in one command: version, changelog date, commit, build, SHA-256, tag, push, GitHub release.
# Before: write the new version's entry at the top of CHANGELOG.md and CHANGELOG.tr.md (any date; this script sets
# today). If the version is not known yet, run this once: it stops and names the version the entries must have.
# Only those two files may be uncommitted. Run in PowerShell 7 from anywhere:  pwsh -File scripts\release.ps1
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
function Invoke-Step([string]$what, [scriptblock]$cmd) {
  Write-Host "`n== $what" -ForegroundColor Cyan
  & $cmd
  if ($LASTEXITCODE) { throw "$what failed (exit $LASTEXITCODE)" }
}
$utf8 = [System.Text.UTF8Encoding]::new($false)
$logs = @('CHANGELOG.md', 'CHANGELOG.tr.md')

if ((git branch --show-current) -ne 'vizor-merge') { throw 'Switch to vizor-merge first.' }
$dirty = @(git status --porcelain | ForEach-Object { $_.Substring(3) } | Where-Object { $_ -notin $logs })
if ($dirty.Count) { throw "Only the changelogs may be uncommitted. Also changed: $($dirty -join ', ')" }

Invoke-Step 'Unawaited promises' { pnpm lint:floating } # not part of pnpm lint; a missed await let a 4.0.27 copy fail silently
Invoke-Step 'Version from points' { node scripts/version-points.mjs --write }
$v = (Get-Content package.json -Raw | ConvertFrom-Json).version
$d = Get-Date -Format 'yyyy-MM-dd'
Write-Host "Version: $v ($d)" -ForegroundColor Green

# the top entry of each changelog must be this version and name its installer; its date becomes today
foreach ($log in $logs) {
  $file = Join-Path (Get-Location) $log
  $text = [System.IO.File]::ReadAllText($file)
  $m = [regex]::Match($text, '(?m)^## (\S+) - \d{4}-\d{2}-\d{2}')
  $next = $text.IndexOf("`n## ", $m.Index + 1)
  $entry = if ($next -lt 0) { $text.Substring($m.Index) } else { $text.Substring($m.Index, $next - $m.Index) }
  if (-not $m.Success -or $m.Groups[1].Value -ne $v -or -not $entry.Contains("Vizor-Setup-$v.exe")) {
    git checkout -- package.json
    throw "Write the $v entry (with Vizor-Setup-$v.exe in it) at the top of $log, then run again."
  }
  [System.IO.File]::WriteAllText($file, $text.Remove($m.Index, $m.Length).Insert($m.Index, "## $v - $d"), $utf8)
}

Invoke-Step 'Changelog test' { pnpm vitest run tests/updates.test.ts }
Invoke-Step 'Stage' { git add package.json @logs }
Invoke-Step 'Commit' { git commit -m "Vizor $v" -m 'Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>' }
Invoke-Step 'Build (several minutes)' { pnpm build }

$out = (Resolve-Path 'dist\vizor').Path
$exe = Join-Path $out "Vizor-Setup-$v.exe"
$blockmap = "$exe.blockmap"
$yml = Join-Path $out 'latest.yml'
$sha = "$exe.sha256"
foreach ($f in @($exe, $blockmap, $yml)) { if (-not (Test-Path $f)) { throw "Missing build output: $f" } }
$hash = (Get-FileHash $exe -Algorithm SHA256).Hash
[System.IO.File]::WriteAllText($sha, "$hash  Vizor-Setup-$v.exe`n", $utf8)
Write-Host "SHA256 $hash" -ForegroundColor Green

Invoke-Step 'Tag' { git tag -a "v$v" -m "Vizor $v" }
Invoke-Step 'Move main' { git branch -f main HEAD }
Invoke-Step 'Push' { git push origin vizor-merge main "v$v" }

# release notes: the English entry without its heading, plus a pointer to the Turkish notes
$text = [System.IO.File]::ReadAllText((Join-Path (Get-Location) 'CHANGELOG.md')) -replace "`r`n", "`n"
$start = $text.IndexOf("## $v - ")
$next = $text.IndexOf("`n## ", $start + 1)
$entry = if ($next -lt 0) { $text.Substring($start) } else { $text.Substring($start, $next - $start) }
$notes = Join-Path $env:TEMP "vizor-$v-notes.md"
[System.IO.File]::WriteAllText($notes, ($entry -split "`n", 2)[1].Trim() + "`n`nTürkçe sürüm notları: CHANGELOG.tr.md`n", $utf8)
Invoke-Step 'GitHub release' { gh release create "v$v" --title "Vizor $v" --notes-file $notes --latest $exe $blockmap $yml $sha }
Write-Host "`nReleased Vizor $v" -ForegroundColor Green
