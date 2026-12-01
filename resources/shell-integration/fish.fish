# Lanterm shell integration for fish (passed with -C after the user's config).
function __lanterm_prompt --on-event fish_prompt
    set -l ec $status
    printf '\e]133;D;%s\a\e]7;file://%s%s\a\e]1337;lanterm-jobs=%s\a\e]133;A\a' \
        $ec $hostname $PWD (count (jobs -p 2>/dev/null))
end
function __lanterm_preexec --on-event fish_preexec
    # The command line (base64) so `latm restart` can run it again, then "command started".
    printf '\e]1337;lanterm-cmd=%s\a\e]133;C\a' (printf '%s' "$argv" | base64 | tr -d '\n')
end
