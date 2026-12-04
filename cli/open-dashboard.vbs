' Antigravity Lite Sync - Open Local Dashboard Without Terminal Window
Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")
scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)
dashScript = fso.BuildPath(scriptDir, "dashboard.js")
shell.Run "node """ & dashScript & """", 0, False
WScript.Sleep 600
shell.Run "http://127.0.0.1:3899", 1, False
