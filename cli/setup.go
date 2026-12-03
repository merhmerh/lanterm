package main

// `latm setup-mcp`: tells an AI agent how to connect itself to Lanterm (the user asks the agent to run
// it; Lanterm never edits agent configs on its own). `latm hook`: the Claude Code PreToolUse
// hook that stops an agent from starting a second copy of a command another pane already runs.

import (
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// selfPath is the path an agent should start: the WSL shim from WSL, else latm.exe.
func selfPath() string {
	if p := os.Getenv("LATM_SELF"); p != "" && os.Getenv("LATM_DISTRO") != "" {
		return p
	}
	exe, err := os.Executable()
	if err != nil {
		return "latm"
	}
	if strings.EqualFold(filepath.Base(exe), "lanterm.exe") {
		if alt := filepath.Join(filepath.Dir(exe), "latm.exe"); fileExists(alt) {
			exe = alt
		}
	}
	return exe
}

func fileExists(p string) bool {
	_, err := os.Stat(p)
	return err == nil
}

func cmdSetupMCP(args []string) error {
	if len(args) > 0 {
		return usageErr("usage: latm setup-mcp")
	}
	self := selfPath()
	q := `"` + self + `"`
	serverJSON, _ := json.Marshal(map[string]any{"mcpServers": map[string]any{"lanterm": map[string]any{"command": self, "args": []string{"mcp"}}}})
	hookJSON, _ := json.MarshalIndent(map[string]any{"hooks": map[string]any{"PreToolUse": []any{map[string]any{
		"matcher": "Bash|PowerShell",
		"hooks":   []any{map[string]any{"type": "command", "command": q + " hook"}},
	}}}}, "    ", "  ")

	if jsonOut {
		b, _ := json.Marshal(map[string]any{
			"server":   map[string]any{"name": "lanterm", "command": self, "args": []string{"mcp"}},
			"inPane":   inPane(),
			"rules":    aiRules(inPane()),
			"hookJSON": json.RawMessage(hookJSON),
		})
		fmt.Println(string(b))
		return nil
	}

	where := "You are running inside a Lanterm pane."
	if !inPane() {
		where = "Note: this shell is NOT inside a Lanterm pane. Here the server offers only list/panes/read, unless the user\n" +
			"turns on \"Let apps outside Lanterm control panes\" in Lanterm's Settings (Command line); then it offers all\n" +
			"its tools and your working folder picks the Lanterm project. Tell the user about that switch."
	}
	fmt.Printf(`LANTERM MCP SETUP — instructions for the AI agent that ran this command.

%s
Lanterm's MCP server lets you restart dev servers in their own pane, read other panes' output and more.
It is: %s mcp
Connect yourself to it:

STEP 1. Register the server with the agent you are. Run the ONE line for your agent, as is:
  Claude Code:  claude mcp add --scope user lanterm -- %s mcp
  Codex CLI:    codex mcp add lanterm -- %s mcp
  Gemini CLI:   gemini mcp add --scope user lanterm %s mcp
  Other agents: add this server to your MCP configuration (user/global scope):
    %s
  If a server named "lanterm" already exists, remove it first (e.g. "claude mcp remove --scope user lanterm"),
  since its path may be outdated. It is safe at user scope: outside Lanterm it only offers read-only tools
  unless the user allowed more in Lanterm's Settings.

STEP 2 (Claude Code only; do it, no need to ask). Add the hook that blocks you from starting a second copy of
  a command another pane of this project already runs (e.g. "pnpm dev") and points you to "latm up" instead.
  Outside Lanterm panes it only acts when the user lets apps outside Lanterm control panes. Merge into the "hooks" of ~/.claude/settings.json (keep existing
  hooks; replace an existing hook that runs latm ... hook):
    %s
  Claude Code's auto mode blocks agents from editing their own hooks. If that happens, don't work around it:
  ask the user to turn auto mode off (Shift+Tab), then make the edit so they can approve it.

STEP 3. You can't load the new tools into this session yourself. Tell the user, in your reply:
  "Lanterm is connected. Restart me to load its tools." and how to keep this conversation:
    Claude Code: quit, then run  claude --continue
    Codex CLI:   quit, then run  codex resume --last
    Other agents: restart the agent (resume the conversation if it can).
  Until then, use the same commands from your shell ("latm up", "latm read", ...; "latm help").

What the server will also tell you every session:
%s
`, where, self, q, q, q, serverJSON, hookJSON, indent(aiRules(inPane()), "  "))
	return nil
}

func indent(s, pre string) string {
	return pre + strings.ReplaceAll(s, "\n", "\n"+pre)
}

// hookInput is what Claude Code sends a PreToolUse hook on stdin.
type hookInput struct {
	ToolName  string `json:"tool_name"`
	ToolInput struct {
		Command string `json:"command"`
	} `json:"tool_input"`
}

// cmdHook never fails the agent's command on its own errors: anything unexpected allows it (exit 0).
// Exit 2 with a message on stderr blocks the command and shows the message to the agent.
func cmdHook(args []string) int {
	raw, err := io.ReadAll(io.LimitReader(os.Stdin, 1<<20))
	// Outside a pane Lanterm refuses the guard op unless the user lets apps outside Lanterm control
	// panes; then the project is the one with a pane in this folder.
	if err != nil {
		return exitOK
	}
	var in hookInput
	if json.Unmarshal(raw, &in) != nil || strings.TrimSpace(in.ToolInput.Command) == "" {
		return exitOK
	}
	cmds := commandParts(in.ToolInput.Command)
	if len(cmds) == 0 {
		return exitOK
	}
	data, err := call("guard", map[string]any{"cmds": cmds}, 3*time.Second)
	if err != nil {
		return exitOK
	}
	r := decode[struct {
		Match *struct {
			Project projectRef `json:"project"`
			Pane    paneRef    `json:"pane"`
			Command string     `json:"command"`
			Running bool       `json:"running"`
		} `json:"match"`
	}](data)
	if r.Match == nil {
		return exitOK
	}
	m := r.Match
	state := "is already running in"
	if !m.Running {
		state = "was last run in"
	}
	target := short(m.Pane.ID)
	if m.Pane.Name != nil && *m.Pane.Name != "" {
		target = *m.Pane.Name
	}
	fmt.Fprintf(os.Stderr, "Blocked by Lanterm: %q %s pane %s of this project, where the user can see it. "+
		"Don't start a second copy. To (re)start it there use the lanterm \"up\" tool or `latm up %q`; "+
		"to see its output use \"read\" or `latm read %q --last-command`.\n", m.Command, state, where(m.Project, m.Pane), m.Command, target)
	return 2
}

// commandParts splits a shell command line into the simple commands it runs, without redirections,
// a trailing "&" or a leading "nohup", so "cd web && pnpm dev > log 2>&1 &" yields "cd web", "pnpm dev".
func commandParts(line string) []string {
	r := strings.NewReplacer("&&", "\n", "||", "\n", ";", "\n", "|", "\n")
	var out []string
	for _, seg := range strings.Split(r.Replace(line), "\n") {
		var words []string
		f := strings.Fields(seg)
		for i := 0; i < len(f); i++ {
			w := f[i]
			if w == "&" {
				continue
			}
			if strings.HasPrefix(w, ">") || strings.HasPrefix(w, "1>") || strings.HasPrefix(w, "2>") || strings.HasPrefix(w, "&>") || strings.HasPrefix(w, "<") {
				if strings.TrimLeft(w, "12&<>") == "" && i+1 < len(f) {
					i++ // the target is the next word
				}
				continue
			}
			words = append(words, strings.TrimSuffix(w, "&"))
		}
		if len(words) > 0 && words[0] == "nohup" {
			words = words[1:]
		}
		if s := strings.Join(words, " "); s != "" {
			out = append(out, s)
		}
	}
	return out
}
