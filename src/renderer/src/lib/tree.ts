// Pure-ish operations on a project's PaneNode tree. They mutate in place (the tree lives in a
// Svelte $state proxy, so in-place mutation is what keeps unchanged panes mounted).
import type { Pane, PaneNode, Project, SplitDir } from '@shared/types';

export const newId = (): string => crypto.randomUUID();

export function leafOf(pane: Pane): PaneNode {
  return { kind: 'leaf', id: newId(), pane };
}

type Split = Extract<PaneNode, { kind: 'split' }>;

interface Found {
  node: Extract<PaneNode, { kind: 'leaf' }>;
  parent: Split | null;
  index: number;
}

export function findPane(root: PaneNode | null, paneId: string, parent: Split | null = null, index = 0): Found | null {
  if (!root) return null;
  if (root.kind === 'leaf') return root.pane.id === paneId ? { node: root, parent, index } : null;
  for (let i = 0; i < root.children.length; i++) {
    const f = findPane(root.children[i]!, paneId, root, i);
    if (f) return f;
  }
  return null;
}

export function allPanes(root: PaneNode | null, out: Pane[] = []): Pane[] {
  if (!root) return out;
  if (root.kind === 'leaf') out.push(root.pane);
  else for (const c of root.children) allPanes(c, out);
  return out;
}

function firstPane(node: PaneNode): Pane {
  return node.kind === 'leaf' ? node.pane : firstPane(node.children[0]!);
}

function findParentOf(root: PaneNode, target: PaneNode): { parent: Split; index: number } | null {
  if (root.kind === 'leaf') return null;
  for (let i = 0; i < root.children.length; i++) {
    const c = root.children[i]!;
    if (c === target || c.id === target.id) return { parent: root, index: i };
    const f = findParentOf(c, target);
    if (f) return f;
  }
  return null;
}

/** Splits `paneId` in `dir` ('row' = side by side, 'column' = stacked), inserting `pane` after it. */
export function splitPane(project: Project, paneId: string, dir: SplitDir, pane: Pane): void {
  const found = findPane(project.root, paneId);
  if (!found) return;
  const { node, parent, index } = found;
  if (parent && parent.dir === dir) {
    const half = (parent.sizes[index] ?? 1 / parent.children.length) / 2;
    parent.sizes[index] = half;
    parent.children.splice(index + 1, 0, leafOf(pane));
    parent.sizes.splice(index + 1, 0, half);
  } else {
    const split: PaneNode = { kind: 'split', id: newId(), dir, sizes: [0.5, 0.5], children: [node, leafOf(pane)] };
    if (parent) parent.children[index] = split;
    else project.root = split;
  }
  project.activePaneId = pane.id;
}

/** Removes a pane, collapsing splits left with a single child. */
export function removePane(project: Project, paneId: string): void {
  const found = findPane(project.root, paneId);
  if (!found) return;
  const { parent, index } = found;
  if (!parent) {
    project.root = null;
    project.activePaneId = null;
    return;
  }
  const removed = parent.sizes[index] ?? 0;
  parent.children.splice(index, 1);
  parent.sizes.splice(index, 1);
  const neighbor = Math.min(index, parent.children.length - 1);
  parent.sizes[neighbor] = (parent.sizes[neighbor] ?? 0) + removed;

  if (parent.children.length === 1) {
    const only = parent.children[0]!;
    const up = project.root ? findParentOf(project.root, parent) : null;
    if (up) {
      if (only.kind === 'split' && only.dir === up.parent.dir) {
        // Flatten a same-direction split into its grandparent.
        const share = up.parent.sizes[up.index] ?? 0;
        up.parent.children.splice(up.index, 1, ...only.children);
        up.parent.sizes.splice(up.index, 1, ...only.sizes.map((s) => s * share));
      } else {
        up.parent.children[up.index] = only;
      }
    } else {
      project.root = only;
    }
  }
  if (project.activePaneId === paneId) {
    const next = parent.children[neighbor];
    project.activePaneId = next ? firstPane(next).id : project.root ? firstPane(project.root).id : null;
  }
}
