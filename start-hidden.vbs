' Starts the site without a window. Windows runs this at sign-in from a shortcut in the Startup folder.
Set sh = CreateObject("WScript.Shell")
sh.CurrentDirectory = CreateObject("Scripting.FileSystemObject").GetParentFolderName(WScript.ScriptFullName)
sh.Environment("PROCESS")("SITE_BACKGROUND") = "1"
sh.Run "node scripts\run-site.js", 0, False
