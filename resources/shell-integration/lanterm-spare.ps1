# Lanterm spare-shell handover (appended after lanterm.ps1 for pre-warmed PowerShell spares).
# The spare loads the profile, PSReadLine and the prompt ahead of time, then waits — without
# echoing anything — for Lanterm to send "<folder>|<pane id>|<token>" followed by Enter (the
# pane's identity for the `latm` CLI can't be in the environment of a process started before the
# pane existed). After that the normal interactive prompt appears almost immediately.
Import-Module PSReadLine -ErrorAction SilentlyContinue
try { $null = prompt } catch { }  # warm up the prompt (JIT + prompt tools in the file cache)
[Console]::Write("$([char]27)]1337;lanterm-spare-ready$([char]7)")
$__lanterm_line = ''
while ($true) {
  $__lanterm_key = [Console]::ReadKey($true)
  if ($__lanterm_key.Key -eq 'Enter') { break }
  $__lanterm_line += $__lanterm_key.KeyChar
}
$__lanterm_parts = $__lanterm_line.Split('|')
$__lanterm_dir = $__lanterm_parts[0]
if ($__lanterm_parts.Count -ge 3) {
  $env:LANTERM_PANE = $__lanterm_parts[1]
  $env:LANTERM_TOKEN = $__lanterm_parts[2]
}
if ($__lanterm_dir -and (Test-Path -LiteralPath $__lanterm_dir -PathType Container)) {
  Set-Location -LiteralPath $__lanterm_dir
  [Environment]::CurrentDirectory = (Get-Location).ProviderPath
}
Remove-Variable __lanterm_line, __lanterm_parts, __lanterm_dir, __lanterm_key -ErrorAction SilentlyContinue
