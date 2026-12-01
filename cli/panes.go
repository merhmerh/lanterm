package main

// M8b pane commands: up, stop, send, read, split, name, focus, notify.

import (
	"fmt"
	"strconv"
	"strings"
)

// splitFlags reads leading --flags (value flags take the next word), then returns the rest verbatim:
// for commands whose last argument is a command line or free text (`up`, `send`).
func splitFlags(args []string, valueFlags, boolFlags []string) (vals map[string]string, bools map[string]bool, rest []string, err error) {
	vals, bools = map[string]string{}, map[string]bool{}
	in := func(list []string, s string) bool {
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
			return vals, bools, args[i+1:], nil
		}
		if !strings.HasPrefix(a, "--") {
			return vals, bools, args[i:], nil
		}
		name, val, hasVal := strings.Cut(a[2:], "=")
		switch {
		case in(valueFlags, name):
			if !hasVal {
				if i+1 >= len(args) {
					return nil, nil, nil, usageErr("--" + name + " needs a value")
				}
				i++
				val = args[i]
			}
			vals[name] = val
		case in(boolFlags, name) && !hasVal:
			bools[name] = true
		default:
			return nil, nil, nil, usageErr("unknown option " + a)
		}
	}
	return vals, bools, nil, nil
}

// commandLine: one quoted argument is already a full command line; several words are joined.
func commandLine(words []string) string {
	if len(words) == 1 {
		return words[0]
	}
	return joinCommand(words)
}

func printPane(data []byte, format func(r paneResult) string) {
	if jsonOut {
		printJSON(data)
		return
	}
	fmt.Println(format(decode[paneResult](data)))
}

// latm up [--name N] [--project P] <command...>
func cmdUp(args []string) error {
	vals, _, rest, err := splitFlags(args, []string{"name", "project"}, nil)
	if err != nil {
		return err
	}
	cmd := strings.TrimSpace(commandLine(rest))
	if cmd == "" {
		return usageErr(`usage: latm up [--name N] [--project P] <command>   (e.g. latm up "pnpm dev")`)
	}
	a := map[string]any{"cmd": cmd}
	for _, k := range []string{"name", "project"} {
		if v, ok := vals[k]; ok {
			a[k] = v
		}
	}
	data, err := call("up", a, callTimeout)
	if err != nil {
		return err
	}
	if jsonOut {
		printJSON(data)
		return nil
	}
	r := decode[struct {
		paneResult
		Action string `json:"action"`
	}](data)
	switch r.Action {
	case "created":
		fmt.Printf("Started %q in a new pane %s\n", r.Command, where(r.Project, r.Pane))
	case "restarted":
		fmt.Printf("Restarted %q in %s\n", r.Command, where(r.Project, r.Pane))
	default:
		fmt.Printf("Started %q in %s\n", r.Command, where(r.Project, r.Pane))
	}
	return nil
}

func cmdStop(args []string) error {
	if len(args) > 1 {
		return usageErr("usage: latm stop [target]")
	}
	a := map[string]any{}
	if len(args) == 1 {
		a["target"] = args[0]
	}
	data, err := call("stop", a, callTimeout)
	if err != nil {
		return err
	}
	if jsonOut {
		printJSON(data)
		return nil
	}
	r := decode[struct {
		paneResult
		Stopped bool `json:"stopped"`
	}](data)
	if r.Stopped {
		fmt.Printf("Stopped the command in %s\n", where(r.Project, r.Pane))
	} else {
		fmt.Printf("Nothing was running in %s\n", where(r.Project, r.Pane))
	}
	return nil
}

// latm send <target> [--enter] <text...>
func cmdSend(args []string) error {
	if len(args) < 2 {
		return usageErr("usage: latm send <target> [--enter] <text>   (e.g. latm send dev --enter y)")
	}
	target := args[0]
	_, bools, rest, err := splitFlags(args[1:], nil, []string{"enter"})
	if err != nil {
		return err
	}
	text := strings.Join(rest, " ")
	if text == "" && !bools["enter"] {
		return usageErr("give the text to send (and/or --enter)")
	}
	data, err := call("send", map[string]any{"target": target, "text": text, "enter": bools["enter"]}, callTimeout)
	if err != nil {
		return err
	}
	printPane(data, func(r paneResult) string { return "Sent to " + where(r.Project, r.Pane) })
	return nil
}

func cmdRead(args []string) error {
	p, err := parse(args, []string{"lines"}, []string{"last-command"})
	if err != nil {
		return err
	}
	if len(p.pos) > 1 {
		return usageErr("usage: latm read [target] [--lines N] [--last-command]")
	}
	a := map[string]any{"lastCommand": p.bools["last-command"]}
	if len(p.pos) == 1 {
		a["target"] = p.pos[0]
	}
	if v, ok := p.vals["lines"]; ok {
		n, err := strconv.Atoi(v)
		if err != nil || n < 1 {
			return usageErr("--lines needs a positive number")
		}
		a["lines"] = n
	}
	data, err := call("read", a, callTimeout)
	if err != nil {
		return err
	}
	if jsonOut {
		printJSON(data)
		return nil
	}
	fmt.Println(decode[struct {
		Text string `json:"text"`
	}](data).Text)
	return nil
}

// latm split [target] [--right|--down] [--shell S] [--name N] [-- command]
func cmdSplit(args []string) error {
	p, err := parse(args, []string{"shell", "name"}, []string{"right", "down"})
	if err != nil {
		return err
	}
	if len(p.pos) > 1 || (p.bools["right"] && p.bools["down"]) {
		return usageErr("usage: latm split [target] [--right|--down] [--shell S] [--name N] [-- command]")
	}
	a := map[string]any{"dir": "right"}
	if p.bools["down"] {
		a["dir"] = "down"
	}
	if len(p.pos) == 1 {
		a["target"] = p.pos[0]
	}
	for _, k := range []string{"shell", "name"} {
		if v, ok := p.vals[k]; ok {
			a[k] = v
		}
	}
	if len(p.rest) > 0 {
		a["cmd"] = commandLine(p.rest)
	}
	data, err := call("split", a, callTimeout)
	if err != nil {
		return err
	}
	printPane(data, func(r paneResult) string { return "New pane " + where(r.Project, r.Pane) })
	return nil
}

// latm name [target] <name> | latm name [target] --clear
func cmdName(args []string) error {
	p, err := parse(args, nil, []string{"clear"})
	if err != nil {
		return err
	}
	a := map[string]any{"clear": p.bools["clear"]}
	switch {
	case p.bools["clear"] && len(p.pos) <= 1:
		if len(p.pos) == 1 {
			a["target"] = p.pos[0]
		}
	case !p.bools["clear"] && len(p.pos) == 1:
		a["name"] = p.pos[0]
	case !p.bools["clear"] && len(p.pos) == 2:
		a["target"], a["name"] = p.pos[0], p.pos[1]
	default:
		return usageErr(`usage: latm name [target] <name> | latm name [target] --clear   (quote names with spaces: "dev server")`)
	}
	data, err := call("name", a, callTimeout)
	if err != nil {
		return err
	}
	printPane(data, func(r paneResult) string {
		if p.bools["clear"] {
			return "Removed the name of " + where(r.Project, r.Pane)
		}
		return "Named " + where(r.Project, r.Pane)
	})
	return nil
}

func cmdFocus(args []string) error {
	if len(args) > 1 {
		return usageErr("usage: latm focus [target]")
	}
	a := map[string]any{}
	if len(args) == 1 {
		a["target"] = args[0]
	}
	data, err := call("focus", a, callTimeout)
	if err != nil {
		return err
	}
	printPane(data, func(r paneResult) string { return "Focused " + where(r.Project, r.Pane) })
	return nil
}

// latm notify [target] <text>: with one argument, the text goes over this pane.
func cmdNotify(args []string) error {
	a := map[string]any{}
	switch len(args) {
	case 0:
		return usageErr(`usage: latm notify [target] <text>`)
	case 1:
		a["text"] = args[0]
	default:
		a["target"], a["text"] = args[0], strings.Join(args[1:], " ")
	}
	data, err := call("notify", a, callTimeout)
	if err != nil {
		return err
	}
	printPane(data, func(r paneResult) string { return "Shown over " + where(r.Project, r.Pane) })
	return nil
}
