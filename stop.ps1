# SAF Platform - Stop Script
# Kills the frontend (Vite, port 5173) and backend (uvicorn, port 8000) and frees the ports

Write-Host "Stopping SAF Platform..." -ForegroundColor Cyan

$ports = @(8000, 5173)
$killed = 0

foreach ($port in $ports) {
    $connections = netstat -ano | Select-String ":$port\s" | Select-String "LISTENING"
    foreach ($line in $connections) {
        $parts = $line -split '\s+' | Where-Object { $_ -ne '' }
        $procId = $parts[-1]
        if ($procId -match '^\d+$' -and $procId -ne '0') {
            try {
                $proc = Get-Process -Id $procId -ErrorAction SilentlyContinue
                if ($proc) {
                    $wmiProc = Get-WmiObject Win32_Process -Filter "ProcessId=$procId" -ErrorAction SilentlyContinue
                    $cmdline = $wmiProc.CommandLine
                    
                    if ($cmdline -like "*SAF*" -or $cmdline -like "*saf*" -or $cmdline -match "uvicorn" -or $cmdline -match "vite" -or $cmdline -match "node") {
                        Write-Host "  Killing $($proc.Name) (PID $procId) on port $port" -ForegroundColor Yellow
                        Stop-Process -Id $procId -Force
                        $killed++
                    }
                    else {
                        Write-Host "  Process on port $port (PID $procId, $($proc.Name)) does not appear to belong to SAF Platform. Skipping." -ForegroundColor DarkGray
                    }
                }
            }
            catch {
                Write-Host "  Could not inspect/kill PID $procId on port $port" -ForegroundColor Red
            }
        }
    }
}

# Also kill any lingering uvicorn / node / python processes started from this project
$projectProcesses = @("uvicorn", "node")
foreach ($name in $projectProcesses) {
    $procs = Get-Process -Name $name -ErrorAction SilentlyContinue
    foreach ($p in $procs) {
        # Only kill ones whose command line contains the SAF project path
        $cmdline = (Get-WmiObject Win32_Process -Filter "ProcessId=$($p.Id)" -ErrorAction SilentlyContinue).CommandLine
        if ($cmdline -like "*SAF*" -or $cmdline -like "*saf*") {
            Write-Host "  Killing $name (PID $($p.Id))" -ForegroundColor Yellow
            Stop-Process -Id $p.Id -Force
            $killed++
        }
    }
}

if ($killed -eq 0) {
    Write-Host "  Nothing was running on ports 8000 / 5173." -ForegroundColor Green
}
else {
    Write-Host "`nStopped $killed process(es). Ports 8000 and 5173 are now free." -ForegroundColor Green
}
