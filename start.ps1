# SAF Platform - Local Startup Script
# Run this from the project root: .\start.ps1

$root = Split-Path -Parent $MyInvocation.MyCommand.Definition
$backendPath = Join-Path $root "backend"
$frontendPath = Join-Path $root "frontend"

Write-Host ""
Write-Host "========================================" -ForegroundColor Cyan
Write-Host "  SAF Platform - Starting Services...  " -ForegroundColor Cyan
Write-Host "========================================" -ForegroundColor Cyan
Write-Host ""

# ── BACKEND ──────────────────────────────────────────────────────────────────
$backendScript = @"
Set-Location '$backendPath'
Write-Host '[ BACKEND ] Setting up...' -ForegroundColor Yellow

if (-not (Test-Path '.\venv')) {
    Write-Host '[ BACKEND ] Creating virtual environment...' -ForegroundColor Yellow
    python -m venv venv
}

.\venv\Scripts\Activate.ps1

Write-Host '[ BACKEND ] Installing Python dependencies...' -ForegroundColor Yellow
pip install -r requirements.txt --quiet

Write-Host '[ BACKEND ] Creating database tables...' -ForegroundColor Yellow
python create_tables.py

Write-Host '' 
Write-Host '[ BACKEND ] Starting FastAPI on http://localhost:8000 ...' -ForegroundColor Green
Write-Host '[ BACKEND ] API Docs available at http://localhost:8000/docs' -ForegroundColor Green
Write-Host ''
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
"@

Start-Process powershell -ArgumentList "-NoExit", "-Command", $backendScript

# ── FRONTEND ─────────────────────────────────────────────────────────────────
$frontendScript = @"
Set-Location '$frontendPath'
Write-Host '[ FRONTEND ] Setting up...' -ForegroundColor Yellow

if (-not (Test-Path '.\node_modules')) {
    Write-Host '[ FRONTEND ] Installing npm dependencies...' -ForegroundColor Yellow
    npm install
}

Write-Host ''
Write-Host '[ FRONTEND ] Starting React/Vite on http://localhost:5173 ...' -ForegroundColor Green
Write-Host ''
npm run dev
"@

Start-Process powershell -ArgumentList "-NoExit", "-Command", $frontendScript

# ── SUMMARY ──────────────────────────────────────────────────────────────────
Write-Host ""
Write-Host "  Two terminal windows have been opened:" -ForegroundColor White
Write-Host "  • Backend  →  http://localhost:8000" -ForegroundColor Green
Write-Host "  • Frontend →  http://localhost:5173" -ForegroundColor Green
Write-Host "  • API Docs →  http://localhost:8000/docs" -ForegroundColor Cyan
Write-Host ""
Write-Host "  Note: First run may take a minute for installs." -ForegroundColor DarkGray
Write-Host ""
