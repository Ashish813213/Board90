@echo off
:: Allows other devices on your home Wi-Fi (local subnet only) to open Board90 on port 4173.
:: Right-click this file -> "Run as administrator". Run once.
net session >nul 2>&1
if errorlevel 1 (
  echo Please right-click this file and choose "Run as administrator".
  pause
  exit /b 1
)
powershell -NoProfile -Command "if (-not (Get-NetFirewallRule -DisplayName 'Board90 LAN (TCP 4173)' -ErrorAction SilentlyContinue)) { New-NetFirewallRule -DisplayName 'Board90 LAN (TCP 4173)' -Direction Inbound -Protocol TCP -LocalPort 4173 -RemoteAddress LocalSubnet -Action Allow -Profile Any | Out-Null }; Write-Host 'Done: Board90 can now be opened from other devices on this Wi-Fi.'"
pause
