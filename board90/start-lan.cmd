@echo off
title Board90 - shared on Wi-Fi
cd /d "%~dp0"
if not exist dist\index.html call npm run build
node server\serve.mjs --lan
pause
