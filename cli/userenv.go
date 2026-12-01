package main

// cleanEnv: the user's default environment (as Explorer would give a newly started app), for
// launching Lanterm. Lanterm hands its environment to every pane, so it must not inherit the
// environment of whatever ran `latm start` (e.g. an AI agent's NO_COLOR=1 or CLAUDECODE=1).

import (
	"os"
	"syscall"
	"unsafe"
)

var (
	userenv                     = syscall.NewLazyDLL("userenv.dll")
	procCreateEnvironmentBlock  = userenv.NewProc("CreateEnvironmentBlock")
	procDestroyEnvironmentBlock = userenv.NewProc("DestroyEnvironmentBlock")
)

// cleanEnv returns nil (= inherit) if the default environment can't be built.
func cleanEnv() []string {
	token, err := syscall.OpenCurrentProcessToken()
	if err != nil {
		return nil
	}
	defer token.Close()
	var block *uint16
	if r, _, _ := procCreateEnvironmentBlock.Call(uintptr(unsafe.Pointer(&block)), uintptr(token), 0); r == 0 || block == nil {
		return nil
	}
	defer procDestroyEnvironmentBlock.Call(uintptr(unsafe.Pointer(block)))
	var env []string
	// A block of NUL-terminated UTF-16 strings, ended by an empty one.
	for p := unsafe.Pointer(block); ; {
		var n uintptr
		for *(*uint16)(unsafe.Add(p, n*2)) != 0 {
			n++
		}
		if n == 0 {
			break
		}
		env = append(env, syscall.UTF16ToString(unsafe.Slice((*uint16)(p), n)))
		p = unsafe.Add(p, (n+1)*2)
	}
	// Keep what selects which Lanterm this is (tests, second copies).
	for _, k := range []string{"LANTERM_DATA_DIR", "LANTERM_EXE"} {
		if v, ok := os.LookupEnv(k); ok {
			env = append(env, k+"="+v)
		}
	}
	return env
}
