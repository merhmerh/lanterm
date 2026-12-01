# Lanterm WSL bootstrap. Run as:
#   wsl.exe -d <distro> --cd ~ --exec sh -c '. "$LANTERM_SI/wsl-bootstrap.sh"'
# LANTERM_SI is translated to a Linux path through WSLENV; LANTERM_CWD is the pane's saved folder. Starts the user's login shell with
# Lanterm's shell integration (OSC 7 cwd, OSC 133 marks, OSC 1337 job count) loaded after the
# user's own config. Nothing in the user's dotfiles is modified.
__lanterm_si="$LANTERM_SI"
if [ -n "$LANTERM_CWD" ]; then cd "$LANTERM_CWD" 2>/dev/null || cd "$HOME"; fi
unset LANTERM_CWD
# The `latm` / `lanterm` CLI, also when the distro doesn't append the Windows PATH.
case ":$PATH:" in *":$__lanterm_si/bin:"*) ;; *) export PATH="$PATH:$__lanterm_si/bin" ;; esac
__lanterm_shell=$(getent passwd "$(id -un)" 2>/dev/null | cut -d: -f7)
if [ -z "$__lanterm_shell" ] || [ ! -x "$__lanterm_shell" ]; then __lanterm_shell="${SHELL:-/bin/sh}"; fi
[ -x "$__lanterm_shell" ] || __lanterm_shell=/bin/sh

case "${__lanterm_shell##*/}" in
  bash)
    exec "$__lanterm_shell" --rcfile "$__lanterm_si/bash.sh" -i
    ;;
  zsh)
    __lanterm_zdir="${TMPDIR:-/tmp}/lanterm-$(id -u)/zsh"
    mkdir -p "$__lanterm_zdir"
    for f in zshenv zprofile zshrc; do cp "$__lanterm_si/zsh/$f" "$__lanterm_zdir/.$f" 2>/dev/null; done
    export LANTERM_USER_ZDOTDIR="${ZDOTDIR:-$HOME}"
    export ZDOTDIR="$__lanterm_zdir"
    exec "$__lanterm_shell" -l -i
    ;;
  fish)
    exec "$__lanterm_shell" -l -i -C 'source "$LANTERM_SI/fish.fish"'
    ;;
  *)
    exec "$__lanterm_shell" -l
    ;;
esac
