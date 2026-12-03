package main

import (
	"fmt"
	"strings"
)

const helpMain = `latm — control Lanterm from the command line (also available as "lanterm").

Usage: latm <command> [arguments] [--json]

App and projects
  start [--show]          Start Lanterm if it isn't running (--show: bring it forward)
  new [folder]            Create a project with one terminal in the folder (default: here) and show it
      --name N  --shell S  --no-show  --force  [-- command to run in it]
  list                    List projects (aliases: ls, list-projects)
  show [project]          Show a project (or just bring Lanterm forward)
  rename <project> <name> Rename a project
  sleep <project>         Close a project's shells, keeping its layout (refuses if something runs)
  set-icon [project]      Use the project's favicon / app icon / logo as its icon

Panes
  panes [project] [--all] List panes: target, name, shell, status, command, folder
  up <command>            Restart the pane running (or named after) the command, or open a
      --name N  --project P  new pane and start it there. Use this for dev servers and watchers
  restart [target]        Stop the pane's command (Ctrl+C) and run it again
      --shell              restart the shell instead
  stop [target]           Stop the pane's command (Ctrl+C) and wait for the prompt
  run <target> <command>  Type a command into an idle pane and run it
  send <target> <text>    Type text into a pane as is (--enter presses Enter), e.g. answer a prompt
  read [target]           Print what the pane shows (last 50 lines; --lines N)
      --last-command       only the output of the last (or running) command
  split [target]          Open a new pane next to it, same folder
      --right|--down  --shell S  --name N  [-- command]
  name [target] <name>    Name a pane ("dev server"); --clear removes the name
  focus [target]          Show the pane's project and put the keyboard in the pane
  notify [target] <text>  Show a short message over the pane

AI agents
  setup-mcp               Prints how an AI agent connects itself to Lanterm (ask your agent to run it)
  mcp                     The MCP server the agent starts (stdio)
  hook                    Optional Claude Code hook: blocks a second copy of a command another pane runs

  help [command]          This help.  version: latm and Lanterm versions

Targets
  project:pane   e.g. web:"dev server", web:7c21aa, 3f9a1c:"pnpm dev"
  Each part is a short id (any unique prefix of 4+ characters), a name, or for panes
  the command it is running or ran last. Inside a Lanterm pane, "pane" alone looks in
  this pane's project, and no target means this pane. Outside Lanterm, "pane" alone looks in
  the project with a pane in the current folder. Run "latm list" and "latm panes".

Output and exit codes
  --json prints machine-readable output. Exit codes: 0 ok, 1 error, 2 not found or
  ambiguous, 3 Lanterm not running, 4 refused (e.g. typing into a busy pane, or a
  command that only works inside a Lanterm pane, unless Lanterm's Settings let apps
  outside Lanterm control panes).
`

var helpTopics = map[string]string{
	"new": `latm new [folder] [--name N] [--shell S] [--no-show] [--force] [-- command]

Creates a project with one terminal already in the folder (default: the current folder), named
after the folder, and shows it. If a project already uses that folder, that one is shown instead
(--force makes a second one). --shell: pwsh, powershell, cmd, wsl, or a WSL distro name; default
is the shell you call it from. Anything after "--" runs in the new terminal. Alias: project-setup.
Starts Lanterm first if it isn't running.`,
	"restart": `latm restart [target] [--shell]

Stops the command running in the pane with Ctrl+C (twice if needed, and answers cmd's "Terminate
batch job?"), waits for the prompt, then runs the same command again. If nothing is running, it
runs the pane's last command. Lanterm learns commands from its shell integration (PowerShell, bash,
zsh, fish); in cmd it only knows commands started with "latm run".
Use this instead of starting a second copy of a dev server.
--shell restarts the pane's shell instead (the command is not run again).`,
	"run": `latm run <target> <command...>

Types the command into the pane and presses Enter. Refuses (exit 4) if the pane is already running
something: use "latm restart" for that. A sleeping project is woken in the background.`,
	"up": `latm up [--name N] [--project P] <command>

For dev servers, watchers and other long-running commands. In this pane's project (or --project):
  1. a pane named N (--name), or
  2. a pane running <command>, or idle after running it last, or named after it
gets the command restarted (Ctrl+C, then run again; a pane busy with something else is refused).
Otherwise the current pane is split and <command> starts in the new pane, which is named after the
command (or N) so it is found again next time, even after Lanterm restarts.
Never matches the pane latm itself runs in.`,
	"read": `latm read [target] [--lines N] [--last-command]

Prints the pane's text as shown on screen (wrapped lines joined): the last 50 lines, or N.
--last-command prints only the output of the last command, or of the one still running
(shell integration: PowerShell, bash, zsh, fish; not cmd). Works from outside Lanterm too.
A sleeping project has nothing on screen: show or wake it first.`,
	"send": `latm send <target> [--enter] <text>

Types the text into the pane exactly as given (no Enter unless --enter), e.g.
  latm send dev --enter y        answer a y/n question
Use "latm run" to run a command and "latm stop" to interrupt one.`,
	"panes": `latm panes [project] [--all]

Lists the panes of a project (default: this pane's project; outside Lanterm the project with a pane in this folder, else all;
--all: every project). STATUS is prompt, running, starting, exited or stopped (project asleep).`,
}

func printHelp(topic string) {
	if t, ok := helpTopics[strings.TrimPrefix(topic, "latm ")]; ok {
		fmt.Println(t)
		return
	}
	fmt.Print(helpMain)
}

func init() {
	helpTopics["setup-mcp"] = `latm setup-mcp

For AI coding agents. Ask your agent (Claude Code, Codex, Gemini CLI, ...) to "run latm setup-mcp":
it prints the steps for the agent to register Lanterm's MCP server ("latm mcp") itself, plus an
Claude Code hook. Lanterm never edits agent settings on its own. Also: latm help --ai.`
	helpTopics["mcp"] = helpTopics["setup-mcp"]
}
