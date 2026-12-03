// What each `latm` command does in the main process. The pipe server (server.ts) authenticates the
// caller and calls `run(op, args, caller)`; UI-owned work goes to the renderer (RendererBridge).
import { stat } from 'node:fs/promises';
import { basename, posix } from 'node:path';
import { shellLabel, type AppState, type Pane, type Project, type ShellKind } from '@shared/types';
import { translateCwd } from '@shared/cwd';
import { findIcon, windowsDir } from '../projectIcon';
import type { PtyManager } from '../ptyManager';
import { listShells } from '../shells';
import type { RendererBridge } from './rendererBridge';
import {
  CliError,
  CODE,
  normCommand,
  panesOf,
  projectLabel,
  projectOfPane,
  requireProject,
  resolveTarget,
  shortIds,
  type Caller,
} from './targets';

export const PROTOCOL = 1;

/**
 * Commands allowed from outside a Lanterm pane (no LANTERM_TOKEN): nothing that types or stops.
 * Settings → "Let apps outside Lanterm control panes" (`outsideControl`) lifts this.
 */
const OUTSIDE_OK = new Set(['version', 'list', 'panes', 'read', 'new', 'show', 'focus', 'set-icon']);

const READY_MS = 20_000;
const STOP_MS = 5_000;

export interface OpsDeps {
  ptys: PtyManager;
  state(): AppState;
  renderer: RendererBridge;
  showWindow(): void;
  version: string;
}

type Args = Record<string, unknown>;

const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v : undefined);

export class CliOps {
  constructor(private d: OpsDeps) {}

  async run(op: string, args: Args, caller: Caller): Promise<unknown> {
    const outsideControl = this.d.state().settings.outsideControl;
    if (!caller.paneId && !OUTSIDE_OK.has(op) && !outsideControl) {
      throw new CliError(
        `\`latm ${op}\` types into or stops terminals, so it only works inside a Lanterm pane, or after turning on ` +
          `"Let apps outside Lanterm control panes" in Lanterm's Settings → Command line.`,
        CODE.refused,
      );
    }
    switch (op) {
      case 'version':
        return { version: this.d.version, protocol: PROTOCOL, outsideControl };
      case 'list':
        return this.list(caller);
      case 'panes':
        return this.panes(args, caller);
      case 'new':
        return this.newProject(args, caller);
      case 'show':
        return this.show(args);
      case 'rename':
        return this.rename(args);
      case 'sleep':
        return this.sleep(args);
      case 'set-icon':
        return this.setIcon(args, caller);
      case 'restart':
        return this.restart(args, caller);
      case 'run':
        return this.runCommand(args, caller);
      case 'up':
        return this.up(args, caller);
      case 'stop':
        return this.stopPane(args, caller);
      case 'send':
        return this.send(args, caller);
      case 'read':
        return this.read(args, caller);
      case 'split':
        return this.split(args, caller);
      case 'name':
        return this.name(args, caller);
      case 'focus':
        return this.focus(args, caller);
      case 'notify':
        return this.notify(args, caller);
      case 'guard':
        return this.guard(args, caller);
      default:
        throw new CliError(`Unknown command "${op}". This Lanterm may be older than latm; update it.`);
    }
  }

  // ---- projects ----

  private list(caller: Caller) {
    const state = this.d.state();
    const ids = shortIds(state.projects.map((p) => p.id));
    return state.projects.map((p) => {
      const panes = panesOf(p.root);
      const active = panes.find((x) => x.id === p.activePaneId) ?? panes[0];
      return {
        id: p.id,
        short: ids.get(p.id)!,
        name: projectLabel(p),
        quick: !!p.scratch,
        visible: state.visibleProjectId === p.id,
        awake: panes.some((x) => this.d.ptys.info(x.id).status !== 'stopped'),
        panes: panes.length,
        folder: active?.cwd ?? '',
        current: p.id === caller.projectId,
      };
    });
  }

  private panes(args: Args, caller: Caller) {
    const state = this.d.state();
    const query = str(args['project']);
    const projects = query
      ? [requireProject(state, query)]
      : caller.projectId && !args['all']
        ? state.projects.filter((p) => p.id === caller.projectId)
        : state.projects;
    const all = state.projects.flatMap((p) => panesOf(p.root));
    const ids = shortIds(all.map((p) => p.id));
    const projectIds = shortIds(state.projects.map((p) => p.id));
    return projects.flatMap((project) =>
      panesOf(project.root).map((pane) => {
        const info = this.d.ptys.info(pane.id);
        return {
          id: pane.id,
          short: ids.get(pane.id)!,
          project: { id: project.id, short: projectIds.get(project.id)!, name: projectLabel(project) },
          name: pane.name ?? null,
          shell: shellLabel(pane.shell),
          cwd: pane.cwd,
          status: info.status,
          command: info.command,
          lastCommand: info.lastCommand,
          lastExit: info.lastExit,
          active: project.activePaneId === pane.id,
          current: pane.id === caller.paneId,
        };
      }),
    );
  }

  private async newProject(args: Args, caller: Caller) {
    const state = this.d.state();
    const fromWsl = !!caller.distro;
    const path = str(args['path']) ?? caller.cwd;
    if (!path) throw new CliError('No folder given.');
    // The folder's own convention: a Linux path when called from WSL (unless it's a Windows path).
    const pathShell: ShellKind = fromWsl && path.startsWith('/') ? { type: 'wsl', distro: caller.distro! } : { type: 'cmd' };
    const dir = windowsDir({ shell: pathShell, cwd: path });
    if (!dir || !(await isDir(dir))) throw new CliError(`No such folder: ${path}`, CODE.notFound);

    const shell = await this.pickShell(str(args['shell']), caller, state);
    let cwd = translateCwd(path, pathShell, shell);
    if (!cwd && shell.type === 'powershell') cwd = dir; // a WSL-only folder, opened over \\wsl.localhost
    if (!cwd) throw new CliError(`${shellLabel(shell)} can't open ${path}. Pick another shell with --shell.`);

    const show = args['show'] !== false;
    if (!args['force']) {
      const key = normDir(dir);
      const existing = state.projects.find(
        (p) => !p.scratch && panesOf(p.root).some((x) => normDir(windowsDir({ shell: x.shell, cwd: x.cwd }) ?? '') === key),
      );
      if (existing) {
        if (show) await this.showProject(existing);
        return { project: { id: existing.id, name: existing.name }, pane: null, existing: true };
      }
    }

    const cmd = str(args['cmd']);
    const name = str(args['name']) ?? (pathShell.type === 'wsl' ? posix.basename(path) : basename(dir)) ?? 'Project';
    const created = await this.d.renderer.call<{ projectId: string; paneId: string }>('newProject', {
      name: name || 'Project',
      shell,
      cwd,
      show,
      wake: show || !!cmd,
    });
    if (show) this.d.showWindow();
    if (cmd) {
      await this.whenReady(created.paneId);
      await this.promptDrawn(created.paneId);
      this.type(created.paneId, cmd);
    }
    return { project: { id: created.projectId, name: name || 'Project' }, pane: { id: created.paneId }, existing: false };
  }

  /** `--shell`: pwsh | powershell | cmd | wsl | wsl:<distro> | <distro>. Default: the caller's shell. */
  private async pickShell(name: string | undefined, caller: Caller, state: AppState): Promise<ShellKind> {
    const shells = await listShells();
    const distros = shells.flatMap((s) => (s.shell.type === 'wsl' ? [s.shell.distro] : []));
    if (!name) {
      if (caller.distro) return { type: 'wsl', distro: caller.distro };
      const pane = caller.paneId ? findPaneById(state, caller.paneId) : undefined;
      return pane?.shell ?? state.settings.defaultShell;
    }
    const n = name.toLowerCase();
    if (n === 'pwsh' || n === 'powershell' || n === 'ps') {
      const ps = shells.find((s) => s.shell.type === 'powershell');
      return n === 'powershell' ? { type: 'powershell', exe: 'powershell' } : (ps?.shell ?? { type: 'powershell', exe: 'pwsh' });
    }
    if (n === 'cmd') return { type: 'cmd' };
    if (n === 'wsl') {
      const distro = caller.distro ?? distros[0];
      if (!distro) throw new CliError('No WSL distro is installed.');
      return { type: 'wsl', distro };
    }
    const wanted = n.startsWith('wsl:') ? n.slice(4) : n;
    const distro = distros.find((d) => d.toLowerCase() === wanted);
    if (!distro) throw new CliError(`Unknown shell "${name}". Use pwsh, powershell, cmd, wsl or one of: ${distros.join(', ') || '(no WSL distros)'}.`);
    return { type: 'wsl', distro };
  }

  private async show(args: Args) {
    const query = str(args['project']);
    if (!query) {
      this.d.showWindow();
      return null;
    }
    const project = requireProject(this.d.state(), query);
    await this.showProject(project);
    return { project: { id: project.id, name: projectLabel(project) } };
  }

  private async showProject(project: Project): Promise<void> {
    await this.d.renderer.call('show', { projectId: project.id });
    this.d.showWindow();
  }

  private async rename(args: Args) {
    const project = requireProject(this.d.state(), str(args['project']) ?? '');
    const name = str(args['name'])?.trim();
    if (!name) throw new CliError('Give the new name.');
    if (project.scratch) throw new CliError("Quick shell can't be renamed.", CODE.refused);
    await this.d.renderer.call('rename', { projectId: project.id, name });
    return { project: { id: project.id, name } };
  }

  private async sleep(args: Args) {
    const state = this.d.state();
    const project = requireProject(state, str(args['project']) ?? '');
    if (state.visibleProjectId === project.id) throw new CliError("The project on screen can't sleep. Show another project first.", CODE.refused);
    const busy = panesOf(project.root).filter((p) => this.d.ptys.busy(p.id));
    if (busy.length) {
      const what = busy.map((p) => this.d.ptys.info(p.id).command ?? p.id.slice(0, 6)).join(', ');
      throw new CliError(`${projectLabel(project)} is still running something (${what}); stop it first.`, CODE.refused);
    }
    await this.d.renderer.call('sleep', { projectId: project.id });
    return { project: { id: project.id, name: projectLabel(project) } };
  }

  private async setIcon(args: Args, caller: Caller) {
    const state = this.d.state();
    const query = str(args['project']);
    let project: Project | undefined;
    let dir: string | null = null;
    if (query) {
      project = requireProject(state, query);
      const panes = panesOf(project.root);
      const pane = panes.find((p) => p.id === caller.paneId) ?? panes.find((p) => p.id === project!.activePaneId && p.cwd) ?? panes.find((p) => p.cwd);
      dir = pane ? windowsDir({ shell: pane.shell, cwd: pane.cwd }) : null;
    } else {
      project = caller.projectId ? state.projects.find((p) => p.id === caller.projectId) : undefined;
      if (!project) throw new CliError('Name the project: `latm set-icon <project>`.', CODE.notFound);
      dir = windowsDir({ shell: caller.distro ? { type: 'wsl', distro: caller.distro } : { type: 'cmd' }, cwd: caller.cwd });
    }
    if (project.scratch) throw new CliError('Quick shell has no icon. Run it in a project.', CODE.refused);
    if (!dir) throw new CliError('Lanterm could not read this folder.');
    const result = await findIcon(dir);
    if ('error' in result) throw new CliError(result.error, CODE.notFound);
    await this.d.renderer.call('setIcon', { projectId: project.id, icon: result.icon });
    if (caller.paneId && caller.projectId === project.id) this.notice(caller.paneId, `Icon set from ${result.file}`);
    return { project: { id: project.id, name: projectLabel(project) }, file: result.file };
  }

  // ---- panes ----

  private async restart(args: Args, caller: Caller) {
    const state = this.d.state();
    const { project, pane } = resolveTarget(state, str(args['target']), caller, (id) => this.d.ptys.info(id));
    if (pane.id === caller.paneId) throw new CliError("latm can't restart the pane it is running in. Name another pane.", CODE.refused);
    const from = this.fromLabel(caller, project);
    if (args['shell']) {
      await this.d.renderer.call('restartShell', { paneId: pane.id });
      await this.whenReady(pane.id);
      this.notice(pane.id, `Shell restarted by latm${from}`);
      return { project: { id: project.id, name: projectLabel(project) }, pane: { id: pane.id }, shell: true };
    }
    await this.wake(project, pane);
    const r = await this.rerun(pane.id);
    this.notice(pane.id, `${r.interrupted ? 'Restarted' : 'Ran'} “${clip(r.command)}” (latm${from})`);
    return { project: { id: project.id, name: projectLabel(project) }, pane: { id: pane.id }, ...r };
  }

  private async runCommand(args: Args, caller: Caller) {
    const cmd = str(args['cmd']);
    if (!cmd) throw new CliError('Give the command to run.');
    const state = this.d.state();
    const { project, pane } = resolveTarget(state, str(args['target']), caller, (id) => this.d.ptys.info(id));
    if (pane.id === caller.paneId) throw new CliError('latm is running in that pane. Name another pane (see `latm panes`).', CODE.refused);
    await this.wake(project, pane);
    if (this.d.ptys.commandRunning(pane.id)) {
      const running = this.d.ptys.info(pane.id).command;
      throw new CliError(
        `That pane is busy${running ? ` running “${running}”` : ''}. Use \`latm restart\` to restart it, or pick an idle pane.`,
        CODE.refused,
      );
    }
    await this.promptDrawn(pane.id);
    this.type(pane.id, cmd);
    this.notice(pane.id, `Ran “${clip(cmd)}” (latm${this.fromLabel(caller, project)})`);
    return { project: { id: project.id, name: projectLabel(project) }, pane: { id: pane.id }, command: cmd };
  }

  private target(args: Args, caller: Caller) {
    return resolveTarget(this.d.state(), str(args['target']), caller, (id) => this.d.ptys.info(id));
  }

  private ref(project: Project, pane: Pane) {
    return { project: { id: project.id, name: projectLabel(project) }, pane: { id: pane.id, name: pane.name ?? null } };
  }

  /**
   * `latm up <cmd>`: the one dev-server command for agents. Restarts the pane (other than the
   * caller's) that runs `<cmd>` — or ran it last and is idle, or is named `--name` — else splits the
   * caller's pane and starts it there. Never touches a pane busy with a different command.
   */
  private async up(args: Args, caller: Caller) {
    const cmd = str(args['cmd'])?.trim();
    if (!cmd) throw new CliError('Give the command, e.g. `latm up "pnpm dev"`.');
    const name = str(args['name'])?.trim();
    const state = this.d.state();
    const query = str(args['project']);
    const project = query ? requireProject(state, query) : state.projects.find((p) => p.id === caller.projectId);
    if (!project) throw new CliError('Name the project with --project.', CODE.notFound);
    const info = (id: string) => this.d.ptys.info(id);
    const wanted = normCommand(cmd);
    const others = panesOf(project.root).filter((p) => p.id !== caller.paneId);
    const describe = (p: Pane) => `${p.id.slice(0, 6)}${p.name ? ` "${p.name}"` : ''}`;
    const one = (list: Pane[]) => {
      if (list.length > 1) throw new CliError(`Several panes match: ${list.map(describe).join(', ')}. Pick one with --name.`, CODE.notFound);
      return list[0];
    };
    // A pane `up` created is named after its command (unless --name), so it is found again after
    // Lanterm restarts (command history is not saved, names are).
    const pane =
      (name ? one(others.filter((p) => p.name?.toLowerCase() === name.toLowerCase())) : undefined) ??
      one(others.filter((p) => normCommand(info(p.id).command) === wanted)) ??
      one(
        others.filter(
          (p) => info(p.id).status !== 'running' && normCommand(info(p.id).command ?? info(p.id).lastCommand) === wanted,
        ),
      ) ??
      (name ? undefined : one(others.filter((p) => normCommand(p.name) === wanted)));
    const from = this.fromLabel(caller, project);

    if (pane) {
      await this.wake(project, pane);
      const running = this.d.ptys.info(pane.id);
      if (running.status === 'running' && running.command !== null && normCommand(running.command) !== wanted) {
        throw new CliError(`Pane ${describe(pane)} is busy running “${running.command}”. Stop it first or use another --name.`, CODE.refused);
      }
      const interrupted = await this.stop(pane.id);
      await this.promptDrawn(pane.id);
      this.type(pane.id, cmd);
      if (name && pane.name !== name) await this.d.renderer.call('setPaneName', { paneId: pane.id, name });
      this.notice(pane.id, `${interrupted ? 'Restarted' : 'Started'} “${clip(cmd)}” (latm${from})`);
      return { ...this.ref(project, { ...pane, ...(name ? { name } : {}) }), command: cmd, action: interrupted ? 'restarted' : 'started' };
    }

    const panes = panesOf(project.root);
    const source = panes.find((p) => p.id === caller.paneId) ?? panes.find((p) => p.id === project.activePaneId) ?? panes[0];
    if (!source) throw new CliError(`Project "${projectLabel(project)}" has no panes.`, CODE.notFound);
    const paneName = name ?? cmd.slice(0, 60);
    const { paneId } = await this.d.renderer.call<{ paneId: string }>('split', { paneId: source.id, dir: 'row', name: paneName });
    await this.whenReady(paneId);
    await this.promptDrawn(paneId);
    this.type(paneId, cmd);
    this.notice(paneId, `Started “${clip(cmd)}” (latm${from})`);
    return {
      project: { id: project.id, name: projectLabel(project) },
      pane: { id: paneId, name: paneName },
      command: cmd,
      action: 'created',
    };
  }

  /**
   * For `latm hook` (an agent's PreToolUse hook): is any of these commands running in, the last command
   * of, or the name of another pane in the caller's project? Then the agent should `latm up` it instead.
   */
  private guard(args: Args, caller: Caller) {
    const cmds = Array.isArray(args['cmds']) ? args['cmds'].filter((c): c is string => typeof c === 'string') : [];
    const project = this.d.state().projects.find((p) => p.id === caller.projectId);
    if (!project) return { match: null };
    const others = panesOf(project.root).filter((p) => p.id !== caller.paneId);
    for (const c of cmds) {
      const wanted = normCommand(c);
      if (!wanted) continue;
      const pane = others.find((p) => {
        const i = this.d.ptys.info(p.id);
        return normCommand(i.command ?? i.lastCommand) === wanted || normCommand(p.name) === wanted;
      });
      if (pane) {
        const i = this.d.ptys.info(pane.id);
        return { match: { ...this.ref(project, pane), command: c.trim(), running: i.status === 'running' } };
      }
    }
    return { match: null };
  }

  private async stopPane(args: Args, caller: Caller) {
    const { project, pane } = this.target(args, caller);
    if (pane.id === caller.paneId) throw new CliError("latm can't stop the pane it is running in. Name another pane.", CODE.refused);
    const stopped = this.d.ptys.isRunning(pane.id) ? await this.stop(pane.id) : false;
    if (stopped) this.notice(pane.id, `Stopped by latm${this.fromLabel(caller, project)}`);
    return { ...this.ref(project, pane), stopped };
  }

  private async send(args: Args, caller: Caller) {
    const text = typeof args['text'] === 'string' ? args['text'] : '';
    const enter = !!args['enter'];
    if (!text && !enter) throw new CliError('Give the text to send (and/or --enter).');
    const { project, pane } = this.target(args, caller);
    if (pane.id === caller.paneId) throw new CliError('latm is running in that pane. Name another pane.', CODE.refused);
    await this.wake(project, pane);
    this.d.ptys.write(pane.id, text + (enter ? '\r' : ''));
    this.notice(pane.id, `Input from latm${this.fromLabel(caller, project)}`);
    return this.ref(project, pane);
  }

  private async read(args: Args, caller: Caller) {
    const { project, pane } = this.target(args, caller);
    const lastCommand = !!args['lastCommand'];
    const lines = Number(args['lines']) || (lastCommand ? 10_000 : 50);
    const { text } = await this.d.renderer.call<{ text: string }>('read', { paneId: pane.id, lines, lastCommand });
    const info = this.d.ptys.info(pane.id);
    return { ...this.ref(project, pane), status: info.status, command: info.command ?? info.lastCommand, text };
  }

  private async split(args: Args, caller: Caller) {
    const state = this.d.state();
    const { project, pane: source } = this.target(args, caller);
    const shellName = str(args['shell']);
    const shell = shellName ? await this.pickShell(shellName, caller, state) : undefined;
    const name = str(args['name'])?.trim();
    const { paneId } = await this.d.renderer.call<{ paneId: string }>('split', {
      paneId: source.id,
      dir: args['dir'] === 'down' ? 'column' : 'row',
      ...(shell ? { shell } : {}),
      ...(name ? { name } : {}),
    });
    const cmd = str(args['cmd']);
    if (cmd) {
      await this.whenReady(paneId);
      await this.promptDrawn(paneId);
      this.type(paneId, cmd);
    }
    return { project: { id: project.id, name: projectLabel(project) }, pane: { id: paneId, name: name ?? null }, command: cmd ?? null };
  }

  private async name(args: Args, caller: Caller) {
    const { project, pane } = this.target(args, caller);
    const name = args['clear'] ? '' : (str(args['name'])?.trim() ?? '');
    if (!name && !args['clear']) throw new CliError('Give the name (or --clear).');
    await this.d.renderer.call('setPaneName', { paneId: pane.id, name });
    return this.ref(project, { ...pane, name });
  }

  private async focus(args: Args, caller: Caller) {
    const { project, pane } = this.target(args, caller);
    await this.d.renderer.call('focus', { paneId: pane.id });
    this.d.showWindow();
    return this.ref(project, pane);
  }

  private notify(args: Args, caller: Caller) {
    const text = str(args['text'])?.trim();
    if (!text) throw new CliError('Give the text to show.');
    const { project, pane } = this.target(args, caller);
    this.notice(pane.id, text.slice(0, 200));
    return this.ref(project, pane);
  }

  /**
   * Stops the pane's command if it is running (Ctrl+C), then runs it again. Also the pane menu's
   * "Restart <command>". Throws when there is no known command or it won't stop.
   */
  async rerun(paneId: string): Promise<{ command: string; interrupted: boolean }> {
    const info = this.d.ptys.info(paneId);
    const command = info.command ?? info.lastCommand;
    if (!command) {
      throw new CliError('Lanterm has not seen a command in that pane yet (cmd only knows commands started with `latm run`).', CODE.notFound);
    }
    const interrupted = await this.stop(paneId);
    await this.promptDrawn(paneId);
    this.type(paneId, command);
    return { command, interrupted };
  }

  /**
   * PowerShell and cmd mark the end of their prompt (OSC 133 B); typing before it lands while the
   * prompt (e.g. oh-my-posh) is still drawing and garbles the screen. bash/zsh/fish only send A.
   */
  private async promptDrawn(paneId: string): Promise<void> {
    const ptys = this.d.ptys;
    const shell = ptys.runtime(paneId)?.shell;
    if (!shell || shell.type === 'wsl') return;
    await ptys.waitFor(paneId, (s) => !s || s.mark === 'B', 1500);
  }

  /** Ctrl+C until the running command is gone. False when nothing was running. */
  private async stop(paneId: string): Promise<boolean> {
    const ptys = this.d.ptys;
    if (!ptys.commandRunning(paneId)) return false;
    // npm/pnpm .cmd shims: cmd asks before ending the batch file. ConPTY may split the question
    // across chunks and put escape sequences in it, so look at the recent plain text.
    let tail = '';
    let answered = false;
    const stopped = (_s: unknown, chunk: string) => {
      if (chunk && !answered) {
        tail = (tail + chunk).slice(-2000);
        const plain = tail.replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b[@-_]|[\r\n]/g, '');
        if (/Terminate batch job \(Y\/N\)\?\s*$/i.test(plain)) {
          answered = true;
          ptys.write(paneId, 'Y\r');
        }
      }
      return !ptys.isRunning(paneId) || ptys.atPrompt(paneId);
    };
    for (const wait of [STOP_MS, 3000]) {
      ptys.write(paneId, '\x03');
      if (await ptys.waitFor(paneId, stopped, wait)) break;
    }
    if (!ptys.isRunning(paneId)) throw new CliError('The shell exited while stopping the command.');
    if (!ptys.atPrompt(paneId)) {
      throw new CliError('The command is still running after Ctrl+C twice. Try `latm restart --shell`.', CODE.refused);
    }
    return true;
  }

  /** Makes sure the pane's shell runs (waking its project quietly, or restarting an exited shell). */
  private async wake(project: Project, pane: Pane): Promise<void> {
    const ptys = this.d.ptys;
    if (ptys.isRunning(pane.id)) return this.whenReady(pane.id);
    if (ptys.info(pane.id).status === 'exited') await this.d.renderer.call('restartShell', { paneId: pane.id });
    else await this.d.renderer.call('wake', { projectId: project.id });
    await this.whenReady(pane.id);
  }

  /**
   * Waits until the shell has started: it showed its first prompt or is running a command.
   * Shells without integration never say so; then this just waits for the process to exist.
   */
  private async whenReady(paneId: string): Promise<void> {
    const ptys = this.d.ptys;
    await ptys.waitFor(paneId, () => ptys.isRunning(paneId) && ptys.info(paneId).status !== 'starting', READY_MS);
    if (!ptys.isRunning(paneId)) throw new CliError('The shell in that pane did not start.');
  }

  private type(paneId: string, command: string): void {
    this.d.ptys.write(paneId, command + '\r');
    this.d.ptys.noteCommand(paneId, command);
  }

  private notice(paneId: string, text: string): void {
    void this.d.renderer.call('notice', { paneId, text }).catch(() => {});
  }

  /** " from <project>" when the caller is in another project, " from outside Lanterm" for an outside app. */
  private fromLabel(caller: Caller, target: Project): string {
    if (!caller.paneId) return ' from outside Lanterm';
    if (caller.projectId === target.id) return '';
    const p = caller.projectId ? this.d.state().projects.find((x) => x.id === caller.projectId) : undefined;
    return p ? ` from ${projectLabel(p)}` : '';
  }
}

export function callerFor(state: AppState, paneId: string | null, cwd: string, distro: string | null): Caller {
  const projectId = paneId ? (projectOfPane(state, paneId)?.id ?? null) : projectForFolder(state, cwd, distro);
  return { paneId, projectId, cwd, distro };
}

/**
 * A caller outside Lanterm (e.g. an agent in another app) belongs to the project with a pane in its
 * folder: the pane's folder is the caller's folder or contains it (closest wins), else lies inside it.
 */
function projectForFolder(state: AppState, cwd: string, distro: string | null): string | null {
  const dir = windowsDir({ shell: distro ? { type: 'wsl', distro } : { type: 'cmd' }, cwd });
  if (!dir) return null;
  const key = normDir(dir);
  let best: { id: string; score: number } | null = null;
  for (const p of state.projects) {
    if (p.scratch) continue;
    for (const pane of panesOf(p.root)) {
      const d = normDir(windowsDir({ shell: pane.shell, cwd: pane.cwd }) ?? '');
      if (!d) continue;
      // Containing folders score by length (closer = longer); folders inside the caller's score lower.
      const score = key === d || key.startsWith(d + '\\') ? 10_000 + d.length : d.startsWith(key + '\\') ? 5_000 - d.length : 0;
      if (score > (best?.score ?? 0)) best = { id: p.id, score };
    }
  }
  return best?.id ?? null;
}

function findPaneById(state: AppState, paneId: string): Pane | undefined {
  for (const p of state.projects) {
    const pane = panesOf(p.root).find((x) => x.id === paneId);
    if (pane) return pane;
  }
  return undefined;
}

async function isDir(dir: string): Promise<boolean> {
  try {
    return (await stat(dir)).isDirectory();
  } catch {
    return false;
  }
}

function normDir(dir: string): string {
  return dir.replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase();
}

function clip(s: string, n = 40): string {
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
}
