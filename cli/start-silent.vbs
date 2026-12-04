' Antigravity Lite Sync - Windows Windowless Silent Background Launcher
Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")
scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)
syncScript = fso.BuildPath(scriptDir, "sync.js")
shell.Run "node """ & syncScript & """ --watch", 0, False
