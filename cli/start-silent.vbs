' Antigravity Lite Sync · Windows 无黑框静默后台启动器
' 双击即可在后台静默运行多客户端实时同步，不弹任何命令行窗口
Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")
scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)
syncScript = fso.BuildPath(scriptDir, "sync.js")
shell.Run "node """ & syncScript & """ --watch", 0, False
