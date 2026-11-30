# myterm shell integration for PowerShell 5.1 and 7.
# Passed via -EncodedCommand after the user's profile has loaded (so it is not subject to the
# execution policy). Emits OSC 133 prompt/command marks and OSC 7 cwd, and chains the user's
# existing prompt (oh-my-posh, starship, ...).
if (-not $global:__myterm_loaded) {
  $global:__myterm_loaded = $true
  $global:__myterm_origPrompt = $function:prompt
  $global:__myterm_readLineWrapped = $false

  function global:__myterm_wrapReadLine {
    if ($global:__myterm_readLineWrapped) { return }
    $cmd = Get-Command PSConsoleHostReadLine -CommandType Function -ErrorAction SilentlyContinue
    if (-not $cmd) { return }
    $global:__myterm_origReadLine = $cmd.ScriptBlock
    $global:__myterm_readLineWrapped = $true
    # Private chord myterm sends to paste: PSReadLine's own Paste inserts multi-line text as one
    # editable command instead of running each line. Announce it so myterm knows it's available.
    try {
      Set-PSReadLineKeyHandler -Chord 'Ctrl+Shift+F12' -Function Paste -ErrorAction Stop
      [Console]::Write("$([char]27)]1337;myterm-paste=psreadline$([char]7)")
    } catch { }
    function global:PSConsoleHostReadLine {
      $line = & $global:__myterm_origReadLine
      [Console]::Write("$([char]27)]133;C$([char]7)")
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
    __myterm_wrapReadLine
    # Restore $? for the original prompt so status-aware prompts keep working.
    if ($fakeCode -ne 0) { Write-Error 'failure' -ErrorAction Ignore }
    $orig = & $global:__myterm_origPrompt
    $out + ($orig -join '') + "$e]133;B$b"
  }
}
