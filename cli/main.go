// latm — the Lanterm command line. Drives the running Lanterm app over its named pipe, for people
// and for AI coding agents running in Lanterm panes. `lanterm` is the same program.
//
// Build: node scripts/build-cli.mjs (-> resources/shell-integration/bin/latm.exe + lanterm.exe).
package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"strings"
	"syscall"
	"text/tabwriter"
	"time"
)

// Set at build time (-X main.version=...).
var version = "dev"

var jsonOut bool

// Long enough for `restart` (Ctrl+C, wait for the prompt, maybe twice) and `new` (start a shell).
const callTimeout = 60 * time.Second

func main() {
	os.Exit(run(os.Args[1:]))
}

func run(argv []string) int {
	// Global flags may come anywhere before the command's own free text.
	var args []string
	for i, a := range argv {
		if a == "--json" {
			jsonOut = true
			continue
		}
		if a == "--" {
			args = append(args, argv[i:]...)
			break
		}
		args = append(args, a)
	}
	if len(args) == 0 {
		printHelp("")
		return exitOK
	}
	cmd, rest := args[0], args[1:]
	var err error
	switch cmd {
	case "help", "-h", "--help":
		topic := ""
		if len(rest) > 0 {
			topic = rest[0]
		}
		if topic == "--ai" {
			err = cmdSetupMCP(nil)
			break
		}
		printHelp(topic)
		return exitOK
	case "version", "--version", "-v":
		err = cmdVersion()
	case "start":
		err = cmdStart(rest)
	case "new", "project-setup":
		err = cmdNew(rest)
	case "list", "ls", "list-projects":
		err = cmdList(rest)
	case "show":
		err = cmdShow(rest)
	case "rename":
		err = cmdRename(rest)
	case "sleep":
		err = cmdSleep(rest)
	case "set-icon":
		err = cmdSetIcon(rest)
	case "panes":
		err = cmdPanes(rest)
	case "restart":
		err = cmdRestart(rest)
	case "run":
		err = cmdRun(rest)
	case "up":
		err = cmdUp(rest)
	case "stop":
		err = cmdStop(rest)
	case "send":
		err = cmdSend(rest)
	case "read":
		err = cmdRead(rest)
	case "split":
		err = cmdSplit(rest)
	case "name":
		err = cmdName(rest)
	case "focus":
		err = cmdFocus(rest)
	case "notify":
		err = cmdNotify(rest)
	case "mcp":
		err = cmdMCP(rest)
	case "setup-mcp":
		err = cmdSetupMCP(rest)
	case "hook":
		return cmdHook(rest)
	default:
		err = usageErr(fmt.Sprintf("unknown command %q. Run `latm help`.", cmd))
	}
	if err == nil {
		return exitOK
	}
	return fail(err)
}

type usageError struct{ msg string }

func (e *usageError) Error() string { return e.msg }
func usageErr(msg string) error     { return &usageError{msg} }

func fail(err error) int {
	code := exitError
	var ae *apiError
	switch {
	case errors.As(err, &ae):
		code = ae.code
	case errors.Is(err, errNotRunning):
		code = exitNotRunning
	}
	if jsonOut {
		b, _ := json.Marshal(map[string]any{"error": err.Error(), "code": code})
		fmt.Println(string(b))
	} else {
		fmt.Fprintln(os.Stderr, "latm: "+err.Error())
	}
	return code
}

// ---- argument parsing ----

type parsed struct {
	pos   []string
	vals  map[string]string
	bools map[string]bool
	rest  []string // after "--"
	dash  bool
}

func parse(args []string, valueFlags, boolFlags []string) (*parsed, error) {
	p := &parsed{vals: map[string]string{}, bools: map[string]bool{}}
	has := func(list []string, s string) bool {
		for _, x := range list {
			if x == s {
				return true
			}
		}
		return false
	}
	for i := 0; i < len(args); i++ {
		a := args[i]
		if a == "--" {
			p.rest, p.dash = args[i+1:], true
			break
		}
		if !strings.HasPrefix(a, "--") || a == "-" {
			p.pos = append(p.pos, a)
			continue
		}
		name, val, hasVal := strings.Cut(a[2:], "=")
		switch {
		case has(valueFlags, name):
			if !hasVal {
				if i+1 >= len(args) {
					return nil, usageErr("--" + name + " needs a value")
				}
				i++
				val = args[i]
			}
			p.vals[name] = val
		case has(boolFlags, name) && !hasVal:
			p.bools[name] = true
		default:
			return nil, usageErr("unknown option " + a)
		}
	}
	return p, nil
}

// joinCommand turns argv words back into one command line (quoting words with spaces).
func joinCommand(words []string) string {
	out := make([]string, len(words))
	for i, w := range words {
		if strings.ContainsAny(w, " \t") && !strings.ContainsAny(w, `"'`) {
			w = `"` + w + `"`
		}
		out[i] = w
	}
	return strings.Join(out, " ")
}

// ---- output ----

func printJSON(data json.RawMessage) {
	if len(data) == 0 {
		data = json.RawMessage("null")
	}
	fmt.Println(string(data))
}

func decode[T any](data json.RawMessage) T {
	var v T
	_ = json.Unmarshal(data, &v)
	return v
}

func short(id string) string {
	if len(id) > 6 {
		return id[:6]
	}
	return id
}

type projectRef struct {
	ID    string `json:"id"`
	Short string `json:"short"`
	Name  string `json:"name"`
}

type paneRef struct {
	ID   string  `json:"id"`
	Name *string `json:"name"`
}

// where prints a pane as "project:name" (or its short id).
func where(p projectRef, pane paneRef) string {
	if pane.Name != nil && *pane.Name != "" {
		return p.Name + ":" + *pane.Name
	}
	return p.Name + ":" + short(pane.ID)
}

// ---- commands ----

func cmdVersion() error {
	data, err := call("version", nil, 3*time.Second)
	if jsonOut {
		out := map[string]any{"latm": version, "lanterm": nil, "running": err == nil}
		if err == nil {
			out["lanterm"] = decode[map[string]any](data)["version"]
		}
		b, _ := json.Marshal(out)
		fmt.Println(string(b))
		return nil
	}
	fmt.Println("latm " + version)
	if err == nil {
		fmt.Printf("Lanterm %v (running)\n", decode[map[string]any](data)["version"])
	} else if errors.Is(err, errNotRunning) {
		fmt.Println("Lanterm is not running")
	}
	return nil
}

// lantermExe finds Lanterm.exe: LANTERM_EXE, else the install folder this exe lives in
// (<install>\resources\shell-integration\bin\latm.exe).
func lantermExe() (string, error) {
	if p := os.Getenv("LANTERM_EXE"); p != "" {
		return p, nil
	}
	self, err := os.Executable()
	if err != nil {
		return "", err
	}
	p := filepath.Join(filepath.Dir(self), "..", "..", "..", "Lanterm.exe")
	if _, err := os.Stat(p); err != nil {
		return "", errors.New("can't find Lanterm.exe next to latm (a development copy? set LANTERM_EXE or run `pnpm dev`)")
	}
	return filepath.Clean(p), nil
}

// ensureRunning starts Lanterm if needed and waits until it answers. Returns whether it started it.
func ensureRunning() (bool, error) {
	if running() {
		return false, nil
	}
	exe, err := lantermExe()
	if err != nil {
		return false, err
	}
	c := exec.Command(exe)
	c.Env = cleanEnv() // not the caller's environment: Lanterm passes its own on to every pane
	// DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP: Lanterm outlives this terminal and its Ctrl+C.
	c.SysProcAttr = &syscall.SysProcAttr{CreationFlags: 0x00000008 | 0x00000200}
	if err := c.Start(); err != nil {
		return false, fmt.Errorf("could not start Lanterm: %w", err)
	}
	_ = c.Process.Release()
	for deadline := time.Now().Add(20 * time.Second); time.Now().Before(deadline); time.Sleep(150 * time.Millisecond) {
		if running() {
			return true, nil
		}
	}
	return true, errors.New("Lanterm was started but does not answer yet")
}

func cmdStart(args []string) error {
	p, err := parse(args, nil, []string{"show"})
	if err != nil {
		return err
	}
	if len(p.pos) > 0 {
		return usageErr("usage: latm start [--show]")
	}
	started, err := ensureRunning()
	if err != nil {
		return err
	}
	if !started && p.bools["show"] {
		if _, err := call("show", nil, callTimeout); err != nil {
			return err
		}
	}
	if jsonOut {
		b, _ := json.Marshal(map[string]any{"started": started})
		fmt.Println(string(b))
	} else if started {
		fmt.Println("Lanterm started.")
	} else {
		fmt.Println("Lanterm is already running.")
	}
	return nil
}

func cmdNew(args []string) error {
	p, err := parse(args, []string{"name", "shell", "cmd"}, []string{"no-show", "force"})
	if err != nil {
		return err
	}
	if len(p.pos) > 1 {
		return usageErr("usage: latm new [folder] [--name N] [--shell S] [--no-show] [--force] [-- command]")
	}
	folder := ""
	if len(p.pos) == 1 {
		folder = p.pos[0]
	}
	// An absolute folder in the caller's convention (Linux path from WSL).
	cwd, distro := callerContext()
	if distro != "" {
		if folder == "" {
			folder = cwd
		} else if !strings.HasPrefix(folder, "/") && !filepath.IsAbs(folder) {
			folder = path.Join(cwd, folder)
		}
	} else {
		if folder == "" {
			folder = "."
		}
		if abs, err := filepath.Abs(folder); err == nil {
			folder = abs
		}
	}
	a := map[string]any{"path": folder, "show": !p.bools["no-show"], "force": p.bools["force"]}
	if v, ok := p.vals["name"]; ok {
		a["name"] = v
	}
	if v, ok := p.vals["shell"]; ok {
		a["shell"] = v
	}
	if cmd := p.vals["cmd"]; cmd != "" {
		a["cmd"] = cmd
	} else if len(p.rest) > 0 {
		a["cmd"] = commandLine(p.rest)
	}
	if _, err := ensureRunning(); err != nil {
		return err
	}
	data, err := call("new", a, callTimeout)
	if err != nil {
		return err
	}
	if jsonOut {
		printJSON(data)
		return nil
	}
	r := decode[struct {
		Project  projectRef `json:"project"`
		Existing bool       `json:"existing"`
	}](data)
	if r.Existing {
		fmt.Printf("Project %s (%s) already uses this folder. Use --force for another one.\n", r.Project.Name, short(r.Project.ID))
	} else {
		fmt.Printf("Created project %s (%s) in %s\n", r.Project.Name, short(r.Project.ID), folder)
	}
	return nil
}

func cmdList(args []string) error {
	if len(args) > 0 {
		return usageErr("usage: latm list")
	}
	data, err := call("list", nil, callTimeout)
	if err != nil {
		return err
	}
	if jsonOut {
		printJSON(data)
		return nil
	}
	rows := decode[[]struct {
		Short   string `json:"short"`
		Name    string `json:"name"`
		Visible bool   `json:"visible"`
		Awake   bool   `json:"awake"`
		Panes   int    `json:"panes"`
		Folder  string `json:"folder"`
		Current bool   `json:"current"`
	}](data)
	w := tabwriter.NewWriter(os.Stdout, 0, 0, 2, ' ', 0)
	fmt.Fprintln(w, "  ID\tPROJECT\tPANES\tSTATE\tFOLDER")
	for _, r := range rows {
		mark := " "
		if r.Visible {
			mark = "*"
		}
		state := "asleep"
		if r.Awake {
			state = "awake"
		}
		name := r.Name
		if r.Current {
			name += " (this)"
		}
		fmt.Fprintf(w, "%s %s\t%s\t%d\t%s\t%s\n", mark, r.Short, name, r.Panes, state, r.Folder)
	}
	w.Flush()
	return nil
}

func oneProjectCmd(op string, args []string, usage string, ok func(projectRef) string) error {
	if len(args) != 1 || strings.HasPrefix(args[0], "--") {
		return usageErr("usage: " + usage)
	}
	data, err := call(op, map[string]any{"project": args[0]}, callTimeout)
	if err != nil {
		return err
	}
	if jsonOut {
		printJSON(data)
	} else {
		fmt.Println(ok(decode[struct {
			Project projectRef `json:"project"`
		}](data).Project))
	}
	return nil
}

func cmdShow(args []string) error {
	if len(args) == 0 {
		if _, err := call("show", nil, callTimeout); err != nil {
			return err
		}
		if jsonOut {
			fmt.Println("null")
		}
		return nil
	}
	return oneProjectCmd("show", args, "latm show [project]", func(p projectRef) string { return "Showing " + p.Name + "." })
}

func cmdSleep(args []string) error {
	return oneProjectCmd("sleep", args, "latm sleep <project>", func(p projectRef) string { return p.Name + " is asleep (its shells are closed)." })
}

func cmdRename(args []string) error {
	if len(args) < 2 {
		return usageErr("usage: latm rename <project> <new name>")
	}
	data, err := call("rename", map[string]any{"project": args[0], "name": strings.Join(args[1:], " ")}, callTimeout)
	if err != nil {
		return err
	}
	if jsonOut {
		printJSON(data)
	} else {
		fmt.Println("Renamed to " + decode[struct {
			Project projectRef `json:"project"`
		}](data).Project.Name + ".")
	}
	return nil
}

func cmdSetIcon(args []string) error {
	if len(args) > 1 {
		return usageErr("usage: latm set-icon [project]")
	}
	a := map[string]any{}
	if len(args) == 1 {
		a["project"] = args[0]
	}
	data, err := call("set-icon", a, callTimeout)
	if err != nil {
		return err
	}
	if jsonOut {
		printJSON(data)
	} else {
		r := decode[struct {
			Project projectRef `json:"project"`
			File    string     `json:"file"`
		}](data)
		fmt.Printf("Icon of %s set from %s\n", r.Project.Name, r.File)
	}
	return nil
}

func cmdPanes(args []string) error {
	p, err := parse(args, nil, []string{"all"})
	if err != nil {
		return err
	}
	if len(p.pos) > 1 {
		return usageErr("usage: latm panes [project] [--all]")
	}
	a := map[string]any{"all": p.bools["all"]}
	if len(p.pos) == 1 {
		a["project"] = p.pos[0]
	}
	data, err := call("panes", a, callTimeout)
	if err != nil {
		return err
	}
	if jsonOut {
		printJSON(data)
		return nil
	}
	rows := decode[[]struct {
		Short       string     `json:"short"`
		Project     projectRef `json:"project"`
		Shell       string     `json:"shell"`
		Cwd         string     `json:"cwd"`
		Status      string     `json:"status"`
		Command     *string    `json:"command"`
		LastCommand *string    `json:"lastCommand"`
		LastExit    *int       `json:"lastExit"`
		Current     bool       `json:"current"`
		Name        *string    `json:"name"`
	}](data)
	w := tabwriter.NewWriter(os.Stdout, 0, 0, 2, ' ', 0)
	fmt.Fprintln(w, "TARGET\tNAME\tSHELL\tSTATUS\tCOMMAND\tFOLDER")
	for _, r := range rows {
		cmd := ""
		switch {
		case r.Command != nil:
			cmd = *r.Command
		case r.LastCommand != nil:
			cmd = "last: " + *r.LastCommand
			if r.LastExit != nil {
				cmd += fmt.Sprintf(" (exit %d)", *r.LastExit)
			}
		}
		target := r.Project.Short + ":" + r.Short
		if r.Current {
			target += " (this)"
		}
		name := ""
		if r.Name != nil {
			name = *r.Name
		}
		fmt.Fprintf(w, "%s\t%s\t%s\t%s\t%s\t%s\n", target, name, r.Shell, r.Status, cmd, r.Cwd)
	}
	w.Flush()
	return nil
}

type paneResult struct {
	Project     projectRef `json:"project"`
	Pane        paneRef    `json:"pane"`
	Command     string     `json:"command"`
	Interrupted bool       `json:"interrupted"`
	Shell       bool       `json:"shell"`
}

func cmdRestart(args []string) error {
	p, err := parse(args, nil, []string{"shell"})
	if err != nil {
		return err
	}
	if len(p.pos) > 1 || p.dash {
		return usageErr("usage: latm restart [target] [--shell]")
	}
	a := map[string]any{"shell": p.bools["shell"]}
	if len(p.pos) == 1 {
		a["target"] = p.pos[0]
	}
	data, err := call("restart", a, callTimeout)
	if err != nil {
		return err
	}
	if jsonOut {
		printJSON(data)
		return nil
	}
	r := decode[paneResult](data)
	loc := where(r.Project, r.Pane)
	switch {
	case r.Shell:
		fmt.Printf("Restarted the shell in %s\n", loc)
	case r.Interrupted:
		fmt.Printf("Restarted %q in %s\n", r.Command, loc)
	default:
		fmt.Printf("Ran %q in %s (it was not running)\n", r.Command, loc)
	}
	return nil
}

// latm run <target> [--] <command...>: everything after the target is the command, flags included.
func cmdRun(args []string) error {
	if len(args) < 2 || strings.HasPrefix(args[0], "--") {
		return usageErr("usage: latm run <target> <command...>   (e.g. latm run web:api pnpm dev)")
	}
	target, words := args[0], args[1:]
	if words[0] == "--" {
		words = words[1:]
	}
	cmd := joinCommand(words)
	if len(words) == 1 {
		cmd = words[0] // one quoted argument: already a full command line
	}
	if strings.TrimSpace(cmd) == "" {
		return usageErr("give the command to run")
	}
	data, err := call("run", map[string]any{"target": target, "cmd": cmd}, callTimeout)
	if err != nil {
		return err
	}
	if jsonOut {
		printJSON(data)
		return nil
	}
	r := decode[paneResult](data)
	fmt.Printf("Ran %q in %s\n", r.Command, where(r.Project, r.Pane))
	return nil
}
