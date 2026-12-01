package main

// Transport to the running Lanterm: its named pipe (served by src/main/cli/server.ts). One JSON line
// out, one JSON line back. From WSL this exe runs through interop, so the pipe is still a Windows
// pipe; the sh shim passes the Linux folder and distro in LATM_CWD / LATM_DISTRO.

import (
	"bufio"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"os"
	"os/user"
	"strings"
	"syscall"
	"time"
)

const protocol = 1

// Exit codes (also in `latm help`).
const (
	exitOK         = 0
	exitError      = 1
	exitNotFound   = 2
	exitNotRunning = 3
	exitRefused    = 4
)

var errNotRunning = errors.New("Lanterm is not running. Start it with `latm start`.")

// apiError is an error answered by Lanterm (with its exit code).
type apiError struct {
	msg  string
	code int
}

func (e *apiError) Error() string { return e.msg }

type request struct {
	V      int            `json:"v"`
	Op     string         `json:"op"`
	Args   map[string]any `json:"args,omitempty"`
	Token  string         `json:"token,omitempty"`
	Cwd    string         `json:"cwd,omitempty"`
	Distro string         `json:"distro,omitempty"`
}

type reply struct {
	Ok    bool            `json:"ok"`
	Data  json.RawMessage `json:"data"`
	Error string          `json:"error"`
	Code  int             `json:"code"`
}

// pipeName must match src/main/cli/pipeName.ts. Inside a Lanterm pane LANTERM_PIPE says it.
func pipeName() string {
	if p := os.Getenv("LANTERM_PIPE"); p != "" {
		return p
	}
	name := os.Getenv("USERNAME")
	if u, err := user.Current(); err == nil {
		name = u.Username
		if i := strings.LastIndex(name, `\`); i >= 0 {
			name = name[i+1:]
		}
	}
	var b strings.Builder
	for _, r := range strings.ToLower(name) {
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') || r == '.' || r == '_' || r == '-' {
			b.WriteRune(r)
		} else {
			b.WriteRune('_')
		}
	}
	suffix := ""
	if d := os.Getenv("LANTERM_DATA_DIR"); d != "" {
		h := sha256.Sum256([]byte(d))
		suffix = "-" + hex.EncodeToString(h[:])[:8]
	}
	return `\\.\pipe\lanterm-` + b.String() + suffix
}

// callerContext: where latm runs. From WSL (via the sh shim) the folder is a Linux path.
func callerContext() (cwd, distro string) {
	if d := os.Getenv("LATM_DISTRO"); d != "" {
		return os.Getenv("LATM_CWD"), d
	}
	wd, _ := os.Getwd()
	return wd, ""
}

const (
	errFileNotFound = syscall.Errno(2)
	errPipeBusy     = syscall.Errno(231)
)

func openPipe() (*os.File, error) {
	name := pipeName()
	for i := 0; ; i++ {
		f, err := os.OpenFile(name, os.O_RDWR, 0)
		if err == nil {
			return f, nil
		}
		if errors.Is(err, errFileNotFound) {
			return nil, errNotRunning
		}
		if errors.Is(err, errPipeBusy) && i < 100 {
			time.Sleep(20 * time.Millisecond)
			continue
		}
		return nil, err
	}
}

// call sends one request and returns the reply's data. Lanterm-side failures are *apiError.
func call(op string, args map[string]any, timeout time.Duration) (json.RawMessage, error) {
	f, err := openPipe()
	if err != nil {
		return nil, err
	}
	defer f.Close()
	cwd, distro := callerContext()
	req := request{V: protocol, Op: op, Args: args, Token: os.Getenv("LANTERM_TOKEN"), Cwd: cwd, Distro: distro}
	line, err := json.Marshal(req)
	if err != nil {
		return nil, err
	}
	type result struct {
		r   reply
		err error
	}
	done := make(chan result, 1)
	go func() {
		if _, err := f.Write(append(line, '\n')); err != nil {
			done <- result{err: err}
			return
		}
		raw, err := bufio.NewReader(f).ReadBytes('\n')
		if err != nil && len(raw) == 0 {
			done <- result{err: errors.New("Lanterm closed the connection without answering")}
			return
		}
		var r reply
		if err := json.Unmarshal(raw, &r); err != nil {
			done <- result{err: errors.New("unreadable answer from Lanterm")}
			return
		}
		done <- result{r: r}
	}()
	select {
	case res := <-done:
		if res.err != nil {
			return nil, res.err
		}
		if !res.r.Ok {
			code := res.r.Code
			if code == 0 {
				code = exitError
			}
			return nil, &apiError{msg: res.r.Error, code: code}
		}
		return res.r.Data, nil
	case <-time.After(timeout):
		return nil, errors.New("Lanterm did not answer in time")
	}
}

func running() bool {
	_, err := call("version", nil, 3*time.Second)
	return err == nil
}
