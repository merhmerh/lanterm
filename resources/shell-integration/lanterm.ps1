# Lanterm shell integration for PowerShell 5.1 and 7.
# Passed via -EncodedCommand after the user's profile has loaded (so it is not subject to the
# execution policy). Emits OSC 133 prompt/command marks and OSC 7 cwd, and chains the user's
# existing prompt (oh-my-posh, starship, ...).
if (-not $global:__lanterm_loaded) {
  $global:__lanterm_loaded = $true
  $global:__lanterm_origPrompt = $function:prompt
  $global:__lanterm_readLineWrapped = $false

  function global:__lanterm_wrapReadLine {
    if ($global:__lanterm_readLineWrapped) { return }
    $cmd = Get-Command PSConsoleHostReadLine -CommandType Function -ErrorAction SilentlyContinue
    if (-not $cmd) { return }
    $global:__lanterm_origReadLine = $cmd.ScriptBlock
    $global:__lanterm_readLineWrapped = $true
    # Private chord Lanterm sends to paste: PSReadLine's own Paste inserts multi-line text as one
    # editable command instead of running each line. Announce it so Lanterm knows it's available.
    try {
      Set-PSReadLineKeyHandler -Chord 'Ctrl+Shift+F12' -Function Paste -ErrorAction Stop
      [Console]::Write("$([char]27)]1337;lanterm-paste=psreadline$([char]7)")
    } catch { }
    function global:PSConsoleHostReadLine {
      $line = & $global:__lanterm_origReadLine
      # The command line (base64) so `latm restart` can run it again, then "command started".
      $cmd = if ($line -and $line.Trim()) { "$([char]27)]1337;lanterm-cmd=$([Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($line)))$([char]7)" } else { '' }
      [Console]::Write("$cmd$([char]27)]133;C$([char]7)")
      $line
    }
  }

  function global:prompt {
    $fakeCode = [int](-not $global:?)
    $e = [char]27; $b = [char]7
    $code = if ($fakeCode -eq 0) { 0 } elseif ($global:LASTEXITCODE) { $global:LASTEXITCODE } else { 1 }
    $out = "$e]133;D;$code$b"
    $loc = $ExecutionContext.SessionState.Path.CurrentLocation
    if ($loc.Provider.Name -eq 'FileSystem') {
      $out += "$e]7;file://localhost/$($loc.ProviderPath -replace '\\', '/')$b"
    }
    $out += "$e]133;A$b"
    __lanterm_wrapReadLine
    # Restore $? for the original prompt so status-aware prompts keep working.
    if ($fakeCode -ne 0) { Write-Error 'failure' -ErrorAction Ignore }
    $orig = & $global:__lanterm_origPrompt
    $out + ($orig -join '') + "$e]133;B$b"
  }
}
