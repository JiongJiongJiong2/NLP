@echo off
setlocal
cd /d "%~dp0..\.."
set "FINAL_SELECTION=%~1"
if not defined FINAL_SELECTION set "FINAL_SELECTION=all"
:collect
shift
if "%~1"=="" goto run
set "FINAL_SELECTION=%FINAL_SELECTION%,%~1"
goto collect
:run
powershell.exe -NoProfile -Command "$ErrorActionPreference='Stop'; Import-Module (Join-Path $PSHOME 'Modules\Microsoft.PowerShell.Security\Microsoft.PowerShell.Security.psd1') -ErrorAction Stop; $path='.cache\final-exam\course-key.dpapi'; if (!(Test-Path -LiteralPath $path)) { throw 'Run Set-Final-Key.cmd first.' }; $secret=Get-Content -LiteralPath $path | ConvertTo-SecureString; $env:UST_API_KEY=[System.Net.NetworkCredential]::new('', $secret).Password.Trim(); $secret.Dispose(); if (!$env:UST_API_KEY -or $env:UST_API_KEY -match 'YOUR_API_KEY|^Bearer |\s') { throw 'Enter only the assigned key without quotes, spaces or Bearer.' }; node evaluation/final/run.mjs school $env:FINAL_SELECTION; exit $LASTEXITCODE"
exit /b %errorlevel%
