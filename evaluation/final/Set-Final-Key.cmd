@echo off
setlocal
cd /d "%~dp0..\.."
powershell.exe -NoProfile -Command "$ErrorActionPreference='Stop'; Import-Module (Join-Path $PSHOME 'Modules\Microsoft.PowerShell.Security\Microsoft.PowerShell.Security.psd1') -ErrorAction Stop; $key=Read-Host 'Paste the course API key for test-new-api.hkchat.app and press Enter (hidden)' -AsSecureString; if($key.Length -lt 8){throw 'Empty or incomplete key'}; $key | ConvertFrom-SecureString | Set-Content -Encoding Ascii -LiteralPath '.cache\final-exam\course-key.dpapi'; Write-Host 'Saved for your Windows account. You can close this window.'"
pause
