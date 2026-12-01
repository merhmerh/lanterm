# Lanterm shell integration for fish (passed with -C after the user's config).
function __lanterm_prompt --on-event fish_prompt
    set -l ec $status
    printf '\e]133;D;%s\a\e]7;file://%s%s\a\e]1337;lanterm-jobs=%s\a\e]133;A\a' \
        $ec $hostname $PWD (count (jobs -p 2>/dev/null))
end
function __lanterm_preexec --on-event fish_preexec
    printf '\e]133;C\a'
end
