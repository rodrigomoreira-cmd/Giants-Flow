param(
  [Parameter(Mandatory = $true)]
  [string]$Mensagem,
  [switch]$ForcarDeployLocal
)

$ErrorActionPreference = 'Stop'
$repo = 'C:\Users\rodrigo.moreira_grup\Desktop\sistema-eventos'
$fr = Join-Path $repo 'frontend-react'
Set-Location $repo

$pendentes = git status --porcelain
if (-not $pendentes) {
  Write-Host 'Nenhuma alteracao local para commitar.' -ForegroundColor Yellow
} else {
  Write-Host '=== Arquivos que serao enviados ===' -ForegroundColor Cyan
  git status --short
  $conf = Read-Host 'Confirmar git add -A, commit e push para main? (S/N)'
  if ($conf -notin @('S', 's')) {
    Write-Host 'Cancelado.' -ForegroundColor Yellow
    exit 0
  }
  git add -A
  git commit -m $Mensagem
  if ($LASTEXITCODE -ne 0) { throw 'Falha no git commit.' }
}

git push origin main
if ($LASTEXITCODE -ne 0) { throw 'Falha no git push.' }

# Verifica se existem variaveis VITE_* locais antes de sobrescrever o deploy com build local
$temEnvVite = $false
foreach ($envName in @('.env', '.env.local', '.env.production', '.env.production.local')) {
  $envPath = Join-Path $fr $envName
  if (Test-Path $envPath) {
    $rawEnv = Get-Content $envPath -Raw -Encoding UTF8
    if ($rawEnv -match '(?m)^\s*VITE_SUPABASE_URL\s*=' -and $rawEnv -match '(?m)^\s*VITE_SUPABASE_ANON_KEY\s*=') {
      $temEnvVite = $true
      break
    }
  }
}

if (-not $temEnvVite -and -not $ForcarDeployLocal) {
  Write-Host "`nPush enviado para origin/main." -ForegroundColor Green
  Write-Host 'Deploy local pulado: VITE_SUPABASE_URL/VITE_SUPABASE_ANON_KEY nao estao em frontend-react\.env*.' -ForegroundColor Yellow
  Write-Host 'Acompanhe o build automatico no painel Cloudflare -> Workers & Pages -> Deployments.' -ForegroundColor Yellow
  exit 0
}

Write-Host "`n=== Build + Deploy manual no Cloudflare (wrangler) ===" -ForegroundColor Cyan
Push-Location $fr
npm run build
if ($LASTEXITCODE -ne 0) { Pop-Location; throw 'Falha no npm run build.' }
npx wrangler deploy
if ($LASTEXITCODE -ne 0) { Pop-Location; throw 'Falha no npx wrangler deploy.' }
Pop-Location

Write-Host "`nGit push + Deploy no Cloudflare concluidos!" -ForegroundColor Green
