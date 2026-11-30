// Windows Job Objects via koffi FFI.
// Each pane's shell is put in its own job with KILL_ON_JOB_CLOSE, so closing the pane (or the app
// crashing) kills the shell's whole process tree. The job also tells us how many processes the
// pane is running, which the idle monitor uses to detect child processes.
import { createRequire } from 'node:module';

const JobObjectBasicAccountingInformation = 1;
const JobObjectExtendedLimitInformation = 9;
const JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE = 0x2000;
const PROCESS_SET_QUOTA = 0x0100;
const PROCESS_TERMINATE = 0x0001;

// x64 layouts.
const EXTENDED_LIMIT_SIZE = 144; // JOBOBJECT_EXTENDED_LIMIT_INFORMATION
const LIMIT_FLAGS_OFFSET = 16; // BasicLimitInformation.LimitFlags
const ACCOUNTING_SIZE = 48; // JOBOBJECT_BASIC_ACCOUNTING_INFORMATION
const ACTIVE_PROCESSES_OFFSET = 40;

interface Kernel32 {
  CreateJobObjectW(attrs: null, name: null): unknown;
  SetInformationJobObject(job: unknown, cls: number, info: Buffer, len: number): boolean;
  QueryInformationJobObject(job: unknown, cls: number, info: Buffer, len: number, ret: null): boolean;
  AssignProcessToJobObject(job: unknown, proc: unknown): boolean;
  OpenProcess(access: number, inherit: boolean, pid: number): unknown;
  TerminateJobObject(job: unknown, code: number): boolean;
  CloseHandle(h: unknown): boolean;
}

let k32: Kernel32 | null | undefined;

function kernel32(): Kernel32 | null {
  if (k32 !== undefined) return k32;
  if (process.platform !== 'win32') return (k32 = null);
  try {
    // Loaded lazily so a missing/broken FFI module can never block app startup.
    const koffi = createRequire(__filename)('koffi') as typeof import('koffi');
    const lib = koffi.load('kernel32.dll');
    k32 = {
      CreateJobObjectW: lib.func('void* __stdcall CreateJobObjectW(void*, void*)'),
      SetInformationJobObject: lib.func('bool __stdcall SetInformationJobObject(void*, int, void*, uint32)'),
      QueryInformationJobObject: lib.func('bool __stdcall QueryInformationJobObject(void*, int, void*, uint32, void*)'),
      AssignProcessToJobObject: lib.func('bool __stdcall AssignProcessToJobObject(void*, void*)'),
      OpenProcess: lib.func('void* __stdcall OpenProcess(uint32, bool, uint32)'),
      TerminateJobObject: lib.func('bool __stdcall TerminateJobObject(void*, uint32)'),
      CloseHandle: lib.func('bool __stdcall CloseHandle(void*)'),
    } as unknown as Kernel32;
  } catch (err) {
    console.error('[winJob] koffi unavailable, falling back to plain kill', err);
    k32 = null;
  }
  return k32;
}

export class WinJob {
  private constructor(private handle: unknown) {}

  /** Creates a kill-on-close job and assigns `pid` to it. Returns null if unsupported or failed. */
  static forProcess(pid: number): WinJob | null {
    const k = kernel32();
    if (!k) return null;
    const job = k.CreateJobObjectW(null, null);
    if (!job) return null;
    const info = Buffer.alloc(EXTENDED_LIMIT_SIZE);
    info.writeUInt32LE(JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE, LIMIT_FLAGS_OFFSET);
    const proc = k.OpenProcess(PROCESS_SET_QUOTA | PROCESS_TERMINATE, false, pid);
    const ok =
      !!proc &&
      k.SetInformationJobObject(job, JobObjectExtendedLimitInformation, info, EXTENDED_LIMIT_SIZE) &&
      k.AssignProcessToJobObject(job, proc);
    if (proc) k.CloseHandle(proc);
    if (!ok) {
      k.CloseHandle(job);
      return null;
    }
    return new WinJob(job);
  }

  /** Number of live processes in the job (the shell itself counts as 1). */
  activeProcesses(): number {
    const k = kernel32();
    if (!k || !this.handle) return 0;
    const buf = Buffer.alloc(ACCOUNTING_SIZE);
    if (!k.QueryInformationJobObject(this.handle, JobObjectBasicAccountingInformation, buf, ACCOUNTING_SIZE, null)) return 0;
    return buf.readUInt32LE(ACTIVE_PROCESSES_OFFSET);
  }

  /** Kills every process in the job and releases it. */
  close(): void {
    const k = kernel32();
    if (!k || !this.handle) return;
    k.TerminateJobObject(this.handle, 1);
    k.CloseHandle(this.handle);
    this.handle = null;
  }
}
