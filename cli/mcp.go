package main

// `latm mcp`: an MCP server over stdio (JSON-RPC 2.0, one message per line) for AI coding agents.
// Started from inside a Lanterm pane, it inherits that pane's LANTERM_TOKEN and every tool acts as
// that pane, exactly like the CLI (same pipe ops, same rules and refusals). Started anywhere else
// (an agent in another app), it offers the read-only tools, or all of them when the user turned on
// "Let apps outside Lanterm control panes"; its working folder then picks the project.
// Set up by the agent itself: see `latm setup-mcp`.

import (
	"bufio"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"strings"
	"sync"
	"time"
)

// aiRules: what an agent must know. Sent as the MCP server's instructions and printed by setup-mcp.
// inside: the agent runs in a Lanterm pane; else it runs in another app and may control panes.
func aiRules(inside bool) string {
	intro := "You are running in a Lanterm pane. Lanterm is the terminal app the user works in: projects in a sidebar,\n" +
		"each with split panes (PowerShell, cmd or WSL shells). The user can see every pane."
	newPane := "opens a new pane next to yours"
	paneAlone := `inside a pane "pane" alone means
  this project`
	if !inside {
		intro = "Lanterm is the terminal app the user works in (a Windows app): projects in a sidebar, each with split\n" +
			"panes (PowerShell, cmd or WSL shells). The user can see every pane. You are not in a Lanterm pane, but the\n" +
			"user lets you control them. Your working folder picks the project: the one with a pane in this folder\n" +
			"(\"panes\" shows it; if none matches, name the project)."
		newPane = "opens a new pane in the project"
		paneAlone = `"pane" alone means the project of
  your working folder`
	}
	return intro + `

Rules:
- Never start a dev server, watcher or other long-running command yourself (no "pnpm dev", "npm run dev",
  "docker compose up", ... in your own shell or in the background). Use the "up" tool (or ` + "`latm up \"<command>\"`" + `):
  it restarts the pane that already runs that command, or ` + newPane + ` and starts it
  there, where the user can see it. "Restart the dev server" means up/restart, never a second copy.
- To see a server's output or errors, use "read" with last_command=true (or ` + "`latm read <pane> --last-command`" + `).
- Use "panes" to see what runs where. Panes are addressed "project:pane"; ` + paneAlone + `. A pane is a short id, a name ("dev server"), or the command it runs ("pnpm dev").
- Don't type into or stop panes the user is working in unless asked. "run" refuses busy panes; "send" types
  raw text (e.g. answering a y/n question).
Every tool also exists as a command: run ` + "`latm help`" + ` in your shell.`
}

type rpcMsg struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id,omitempty"`
	Method  string          `json:"method"`
	Params  json.RawMessage `json:"params,omitempty"`
}

type tool struct {
	Name        string         `json:"name"`
	Description string         `json:"description"`
	InputSchema map[string]any `json:"inputSchema"`
	outside     bool           // works outside a Lanterm pane too
	run         func(a map[string]any) (string, error)
}

func obj(props map[string]any, required ...string) map[string]any {
	s := map[string]any{"type": "object", "properties": props, "additionalProperties": false}
	if len(required) > 0 {
		s["required"] = required
	}
	return s
}

func strP(desc string) map[string]any  { return map[string]any{"type": "string", "description": desc} }
func boolP(desc string) map[string]any { return map[string]any{"type": "boolean", "description": desc} }

func targetDescFor(inside bool) string {
	const parts = `Each part is a short id, a name, or for panes the command it runs or ran last (e.g. "pnpm dev").`
	if inside {
		return `Pane: "project:pane" or, in this project, just "pane". ` + parts + ` Leave out for this pane.`
	}
	return `Pane: "project:pane", or just "pane" in the project of your working folder. ` + parts
}

// pick copies MCP argument names to pipe-op argument names (only those given).
func pick(a map[string]any, names map[string]string) map[string]any {
	out := map[string]any{}
	for from, to := range names {
		if v, ok := a[from]; ok && v != nil && v != "" {
			out[to] = v
		}
	}
	return out
}

// opTool calls a pipe op and returns its data as indented JSON.
func opTool(op string, names map[string]string) func(map[string]any) (string, error) {
	return func(a map[string]any) (string, error) {
		data, err := call(op, pick(a, names), callTimeout)
		if err != nil {
			return "", err
		}
		var v any
		_ = json.Unmarshal(data, &v)
		b, _ := json.MarshalIndent(v, "", "  ")
		return string(b), nil
	}
}

func tools(inside bool) []tool {
	targetDesc := targetDescFor(inside)
	return []tool{
		{
			Name: "up",
			Description: "Start or restart a dev server, watcher or other long-running command in its own pane where the user can see it. " +
				"Restarts the pane (in this project) that runs the command, ran it last, or is named after it; otherwise opens a new pane in the project and starts it there. " +
				"ALWAYS use this instead of running such commands yourself.",
			InputSchema: obj(map[string]any{
				"command": strP(`The command, e.g. "pnpm dev".`),
				"name":    strP(`Optional pane name to use or give the new pane (e.g. "api").`),
				"project": strP("Optional other project (short id or name)."),
			}, "command"),
			run: opTool("up", map[string]string{"command": "cmd", "name": "name", "project": "project"}),
		},
		{
			Name:        "restart",
			Description: "Restart a pane's command: Ctrl+C, wait for the prompt, run it again (or run its last command if idle). shell=true restarts the pane's shell instead.",
			InputSchema: obj(map[string]any{"target": strP(targetDesc), "shell": boolP("Restart the shell instead of the command.")}, "target"),
			run:         opTool("restart", map[string]string{"target": "target", "shell": "shell"}),
		},
		{
			Name:        "stop",
			Description: "Stop the command running in a pane (Ctrl+C) and wait for its prompt.",
			InputSchema: obj(map[string]any{"target": strP(targetDesc)}, "target"),
			run:         opTool("stop", map[string]string{"target": "target"}),
		},
		{
			Name:        "read",
			Description: "Read what a pane shows (text). last_command=true returns only the output of the last or still running command, e.g. a dev server's errors.",
			InputSchema: obj(map[string]any{
				"target":       strP(targetDesc),
				"lines":        map[string]any{"type": "integer", "minimum": 1, "description": "How many lines from the end (default 50)."},
				"last_command": boolP("Only the output of the last (or running) command."),
			}),
			outside: true,
			run: func(a map[string]any) (string, error) {
				data, err := call("read", pick(a, map[string]string{"target": "target", "lines": "lines", "last_command": "lastCommand"}), callTimeout)
				if err != nil {
					return "", err
				}
				r := decode[struct {
					Project projectRef `json:"project"`
					Pane    paneRef    `json:"pane"`
					Status  string     `json:"status"`
					Command *string    `json:"command"`
					Text    string     `json:"text"`
				}](data)
				head := fmt.Sprintf("[%s, %s", where(r.Project, r.Pane), r.Status)
				if r.Command != nil {
					head += ": " + *r.Command
				}
				return head + "]\n" + r.Text, nil
			},
		},
		{
			Name:        "panes",
			Description: "List panes with status (prompt / running / starting / exited / stopped), running or last command, name and folder. Default: this project.",
			InputSchema: obj(map[string]any{"project": strP("Project (short id or name)."), "all": boolP("Every project.")}),
			outside:     true,
			run:         opTool("panes", map[string]string{"project": "project", "all": "all"}),
		},
		{
			Name:        "list",
			Description: "List Lanterm projects.",
			InputSchema: obj(map[string]any{}),
			outside:     true,
			run:         opTool("list", nil),
		},
		{
			Name:        "run",
			Description: "Type a command into an idle pane and run it. Refuses if the pane is busy (use restart). For long-running commands use up.",
			InputSchema: obj(map[string]any{"target": strP(targetDesc), "command": strP("The command line.")}, "target", "command"),
			run:         opTool("run", map[string]string{"target": "target", "command": "cmd"}),
		},
		{
			Name:        "send",
			Description: "Type raw text into a pane, e.g. to answer a prompt. enter=true presses Enter after it.",
			InputSchema: obj(map[string]any{"target": strP(targetDesc), "text": strP("Text to type."), "enter": boolP("Press Enter after the text.")}, "target"),
			run:         opTool("send", map[string]string{"target": "target", "text": "text", "enter": "enter"}),
		},
		{
			Name:        "split",
			Description: "Open a new pane next to a pane, in the same folder, optionally running a command. Doesn't take the user's keyboard.",
			InputSchema: obj(map[string]any{
				"target":    strP(targetDesc),
				"direction": map[string]any{"type": "string", "enum": []string{"right", "down"}},
				"shell":     strP("pwsh, powershell, cmd, wsl or a WSL distro name. Default: same as the pane."),
				"name":      strP("Name for the new pane."),
				"command":   strP("Command to run in it."),
			}),
			run: opTool("split", map[string]string{"target": "target", "direction": "dir", "shell": "shell", "name": "name", "command": "cmd"}),
		},
		{
			Name:        "name_pane",
			Description: `Name a pane (e.g. "dev server") so it can be found by name; clear=true removes the name.`,
			InputSchema: obj(map[string]any{"target": strP(targetDesc), "name": strP("The name."), "clear": boolP("Remove the name.")}),
			run:         opTool("name", map[string]string{"target": "target", "name": "name", "clear": "clear"}),
		},
		{
			Name:        "notify",
			Description: "Show the user a short message over a pane.",
			InputSchema: obj(map[string]any{"target": strP(targetDesc), "text": strP("The message.")}, "text"),
			run:         opTool("notify", map[string]string{"target": "target", "text": "text"}),
		},
	}
}

func inPane() bool { return os.Getenv("LANTERM_TOKEN") != "" }

// outsideControl: the user turned on "Let apps outside Lanterm control panes" (false when Lanterm
// isn't running or is older).
func outsideControl() bool {
	data, err := call("version", nil, 3*time.Second)
	if err != nil {
		return false
	}
	return decode[struct {
		OutsideControl bool `json:"outsideControl"`
	}](data).OutsideControl
}

func cmdMCP(args []string) error {
	if len(args) > 0 {
		return usageErr("usage: latm mcp   (an MCP server on stdin/stdout, started by an AI agent; see `latm setup-mcp`)")
	}
	inside := inPane()
	control := inside || outsideControl()
	var avail []tool
	for _, t := range tools(inside) {
		if t.outside || control {
			avail = append(avail, t)
		}
	}
	byName := map[string]tool{}
	for _, t := range avail {
		byName[t.Name] = t
	}
	instructions := aiRules(inside)
	if !control {
		instructions = "This agent is not running inside a Lanterm pane, so only list, panes and read are available. " +
			"To restart dev servers and control panes, the user can turn on \"Let apps outside Lanterm control panes\" in " +
			"Lanterm's Settings (Command line), then restart this agent; or start the agent in a Lanterm pane."
	}

	var mu sync.Mutex
	out := bufio.NewWriter(os.Stdout)
	send := func(id json.RawMessage, result any, rpcErr map[string]any) {
		msg := map[string]any{"jsonrpc": "2.0", "id": id}
		if rpcErr != nil {
			msg["error"] = rpcErr
		} else {
			msg["result"] = result
		}
		b, _ := json.Marshal(msg)
		mu.Lock()
		defer mu.Unlock()
		out.Write(append(b, '\n'))
		out.Flush()
	}

	in := bufio.NewReaderSize(os.Stdin, 1<<16)
	var wg sync.WaitGroup
	for {
		line, err := in.ReadBytes('\n')
		if s := strings.TrimSpace(string(line)); s != "" {
			var m rpcMsg
			if jerr := json.Unmarshal([]byte(s), &m); jerr != nil {
				send(json.RawMessage("null"), nil, map[string]any{"code": -32700, "message": "parse error"})
			} else if len(m.ID) > 0 { // notifications (no id) need no answer
				wg.Add(1)
				go func(m rpcMsg) {
					defer wg.Done()
					result, rpcErr := handleRPC(m, avail, byName, instructions)
					send(m.ID, result, rpcErr)
				}(m)
			}
		}
		if err != nil {
			break
		}
	}
	wg.Wait()
	return nil
}

func handleRPC(m rpcMsg, avail []tool, byName map[string]tool, instructions string) (any, map[string]any) {
	switch m.Method {
	case "initialize":
		var p struct {
			ProtocolVersion string `json:"protocolVersion"`
		}
		_ = json.Unmarshal(m.Params, &p)
		pv := p.ProtocolVersion
		if pv == "" {
			pv = "2025-06-18"
		}
		return map[string]any{
			"protocolVersion": pv,
			"capabilities":    map[string]any{"tools": map[string]any{"listChanged": false}},
			"serverInfo":      map[string]any{"name": "lanterm", "title": "Lanterm", "version": version},
			"instructions":    instructions,
		}, nil
	case "ping":
		return map[string]any{}, nil
	case "tools/list":
		return map[string]any{"tools": avail}, nil
	case "tools/call":
		var p struct {
			Name      string         `json:"name"`
			Arguments map[string]any `json:"arguments"`
		}
		if err := json.Unmarshal(m.Params, &p); err != nil {
			return nil, map[string]any{"code": -32602, "message": "invalid params"}
		}
		t, ok := byName[p.Name]
		if !ok {
			return nil, map[string]any{"code": -32602, "message": "unknown tool " + p.Name}
		}
		if p.Arguments == nil {
			p.Arguments = map[string]any{}
		}
		text, err := t.run(p.Arguments)
		if err != nil {
			msg := err.Error()
			if errors.Is(err, errNotRunning) {
				msg = "Lanterm is not running."
			}
			return map[string]any{"content": []any{map[string]any{"type": "text", "text": msg}}, "isError": true}, nil
		}
		return map[string]any{"content": []any{map[string]any{"type": "text", "text": text}}}, nil
	case "resources/list":
		return map[string]any{"resources": []any{}}, nil
	case "prompts/list":
		return map[string]any{"prompts": []any{}}, nil
	}
	return nil, map[string]any{"code": -32601, "message": "method not found: " + m.Method}
}
