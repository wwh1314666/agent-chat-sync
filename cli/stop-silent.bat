@echo off
chcp 65001 >nul
echo 正在停止后台 Antigravity Lite Sync 静默同步进程...
powershell -NoProfile -Command "Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Where-Object { $_.CommandLine -like '*antigravity-lite-sync*sync.js*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force; Write-Host ('已停止 PID: ' + $_.ProcessId) }"
echo 完成！
pause
