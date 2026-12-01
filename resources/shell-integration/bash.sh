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
PS0="${PS0}"$'\033]133;C\007'
