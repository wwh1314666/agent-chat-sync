@echo off
chcp 65001 >nul
start "" http://127.0.0.1:3899
node "%~dp0dashboard.js"
