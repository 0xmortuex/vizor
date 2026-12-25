// Started from PowerShell 7, Vizor inherits its module path. Windows PowerShell (powershell.exe) then finds PowerShell 7's
// modules first and cannot load them (Get-AuthenticodeSignature fails); without the variable it builds its own path.
delete process.env['PSModulePath']
export {}
