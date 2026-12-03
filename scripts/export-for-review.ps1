<#
  Creates a source archive suitable for external code review (no secrets, no vendor/build dirs).

  Usage (from repo root):
    .\scripts\export-for-review.ps1
    .\scripts\export-for-review.ps1 -OutputPath "C:\Exports\my-review.tar.gz"
#>
param(
  [string] $OutputPath = ""
)

$ErrorActionPreference = "Stop"
$ProjectRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
$stamp = Get-Date -Format "yyyyMMdd-HHmm"
if (-not $OutputPath) {
  $OutputPath = Join-Path ([Environment]::GetFolderPath("Desktop")) "digital-signature-code-review-$stamp.tar.gz"
}

$readmeBody = @"
Digital Signature — export for external code review
Generated: $(Get-Date -Format o)

Excluded from archive: node_modules/, .next/, .env files, tsconfig.tsbuildinfo, *.log

Included: application source (app/, convex/, public/), configs, package-lock.json.

Reviewers: npm ci → configure .env.local (Convex + optional Resend) → npx convex dev → npm run dev.
Never commit API keys or .env.local.
"@

$readmePath = Join-Path $ProjectRoot "EXPORT_FOR_EXTERNAL_REVIEW.txt"
Set-Content -Path $readmePath -Value $readmeBody -Encoding UTF8

Set-Location $ProjectRoot

try {
  tar --exclude=node_modules `
      --exclude=.cursor `
      --exclude=.convex `
      --exclude=.next `
      --exclude=.env `
      --exclude=.env.local `
      --exclude=.env.*.local `
      --exclude=tsconfig.tsbuildinfo `
      --exclude=*.log `
      --exclude=digital-signature-code-review*.tar.gz `
      -acf $OutputPath `
      .
}
finally {
  Remove-Item -Force $readmePath -ErrorAction SilentlyContinue
}

if (-not (Test-Path $OutputPath)) {
  Write-Error "Archive was not created at $OutputPath"
}

$item = Get-Item $OutputPath
Write-Host ""
Write-Host "Archive ready:" -ForegroundColor Green
Write-Host "  $($item.FullName)"
Write-Host "  Size: $([math]::Round($item.Length / 1MB, 2)) MB"
Write-Host ""
