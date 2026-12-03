$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')
npm ci --ignore-scripts --omit=dev
if ($LASTEXITCODE -ne 0) { throw 'npm ci failed' }
$runtime = 'src-tauri/runtime'
if (Test-Path $runtime) { Remove-Item $runtime -Recurse -Force }
New-Item $runtime -ItemType Directory | Out-Null
Copy-Item (Get-Command node.exe).Source "$runtime/node.exe"
foreach ($item in @('src','public','icons.json','vibe-shader.html','scripts')) { Copy-Item $item $runtime -Recurse }
# Rust desktop does not use Liquid Glass or Electron; no node_modules are shipped.
# Generate a small original application icon, no extra runtime dependency.
python scripts/tauri-icon.py
if ($LASTEXITCODE -ne 0) { throw 'icon generation failed' }
