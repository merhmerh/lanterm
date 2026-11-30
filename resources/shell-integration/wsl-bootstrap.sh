# myterm WSL bootstrap. Run as:
#   wsl.exe -d <distro> --cd ~ --exec sh -c '. "$MYTERM_SI/wsl-bootstrap.sh"'
# MYTERM_SI is translated to a Linux path through WSLENV; MYTERM_CWD is the pane's saved folder. Starts the user's login shell with
# myterm's shell integration (OSC 7 cwd, OSC 133 marks, OSC 1337 job count) loaded after the
# user's own config. Nothing in the user's dotfiles is modified.
__myterm_si="$MYTERM_SI"
if [ -n "$MYTERM_CWD" ]; then cd "$MYTERM_CWD" 2>/dev/null || cd "$HOME"; fi
unset MYTERM_CWD
__myterm_shell=$(getent passwd "$(id -un)" 2>/dev/null | cut -d: -f7)
if [ -z "$__myterm_shell" ] || [ ! -x "$__myterm_shell" ]; then __myterm_shell="${SHELL:-/bin/sh}"; fi
[ -x "$__myterm_shell" ] || __myterm_shell=/bin/sh

case "${__myterm_shell##*/}" in
  bash)
    exec "$__myterm_shell" --rcfile "$__myterm_si/bash.sh" -i
    ;;
  zsh)
    __myterm_zdir="${TMPDIR:-/tmp}/myterm-$(id -u)/zsh"
    mkdir -p "$__myterm_zdir"
    for f in zshenv zprofile zshrc; do cp "$__myterm_si/zsh/$f" "$__myterm_zdir/.$f" 2>/dev/null; done
    export MYTERM_USER_ZDOTDIR="${ZDOTDIR:-$HOME}"
    export ZDOTDIR="$__myterm_zdir"
    exec "$__myterm_shell" -l -i
    ;;
  fish)
    exec "$__myterm_shell" -l -i -C 'source "$MYTERM_SI/fish.fish"'
    ;;
  *)
    exec "$__myterm_shell" -l
    ;;
esac
