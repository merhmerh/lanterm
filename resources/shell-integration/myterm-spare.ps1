# myterm spare-shell handover (appended after myterm.ps1 for pre-warmed PowerShell spares).
# The spare loads the profile, PSReadLine and the prompt ahead of time, then waits — without
# echoing anything — for myterm to send the pane's folder followed by Enter. After that the
# normal interactive prompt appears almost immediately.
Import-Module PSReadLine -ErrorAction SilentlyContinue
try { $null = prompt } catch { }  # warm up the prompt (JIT + prompt tools in the file cache)
[Console]::Write("$([char]27)]1337;myterm-spare-ready$([char]7)")
$__myterm_dir = ''
while ($true) {
  $__myterm_key = [Console]::ReadKey($true)
  if ($__myterm_key.Key -eq 'Enter') { break }
  $__myterm_dir += $__myterm_key.KeyChar
}
if ($__myterm_dir -and (Test-Path -LiteralPath $__myterm_dir -PathType Container)) {
  Set-Location -LiteralPath $__myterm_dir
  [Environment]::CurrentDirectory = (Get-Location).ProviderPath
}
Remove-Variable __myterm_dir, __myterm_key -ErrorAction SilentlyContinue
