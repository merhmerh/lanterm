# Lanterm shell integration for bash (used as --rcfile). Emulates a login shell's startup files,
# then adds OSC 7 / OSC 133 / job-count reporting.
[ -f /etc/profile ] && . /etc/profile
if [ -f ~/.bash_profile ]; then . ~/.bash_profile
elif [ -f ~/.bash_login ]; then . ~/.bash_login
elif [ -f ~/.profile ]; then . ~/.profile
fi

__lanterm_prompt() {
  local ec=$?
  printf '\033]133;D;%s\007\033]7;file://%s%s\007\033]1337;lanterm-jobs=%s\007\033]133;A\007' \
    "$ec" "${HOSTNAME:-localhost}" "$PWD" "$(jobs -p | wc -l | tr -d ' ')"
  return $ec
}
if [[ "$(declare -p PROMPT_COMMAND 2>/dev/null)" == "declare -a"* ]]; then
  PROMPT_COMMAND=(__lanterm_prompt "${PROMPT_COMMAND[@]}")
else
  PROMPT_COMMAND="__lanterm_prompt${PROMPT_COMMAND:+;$PROMPT_COMMAND}"
fi
# The command line about to run (base64, from history) so `latm restart` can run it again.
# PS0 is expanded in a subshell just before each command; empty lines don't expand it.
__lanterm_cmd() {
  local h
  h=$(HISTTIMEFORMAT= builtin history 1) || return
  [[ $h =~ ^[[:space:]]*[0-9]+[*]?[[:space:]]+(.*)$ ]] || return
  printf '\033]1337;lanterm-cmd=%s\007' "$(printf '%s' "${BASH_REMATCH[1]}" | base64 | tr -d '\n')"
}
PS0="${PS0}"'$(__lanterm_cmd)'$'\033]133;C\007'
