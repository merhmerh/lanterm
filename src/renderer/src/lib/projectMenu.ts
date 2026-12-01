// The project "…" / right-click menu, shared by the sidebar and the collapsed rail.
import type { Project } from '@shared/types';
import type { MenuItem } from '../components/Menu.svelte';
import { moveProject, pickProjectIcon, requestDeleteProject, setProjectColor, setProjectIcon, sleepProject, store, userProjects } from './store.svelte';

export const PROJECT_COLORS: { name: string; value: string | undefined }[] = [
  { name: 'No color', value: undefined },
  { name: 'Blue', value: '#3b8eea' },
  { name: 'Green', value: '#23d18b' },
  { name: 'Yellow', value: '#e5c07b' },
  { name: 'Orange', value: '#d19a66' },
  { name: 'Red', value: '#f14c4c' },
  { name: 'Purple', value: '#c678dd' },
];

export function projectMenuItems(p: Project, hooks: { rename: () => void; deleteStart?: () => void; deleteEnd?: () => void }): MenuItem[] {
  const list = userProjects();
  const index = list.findIndex((x) => x.id === p.id);
  const visible = store.ui?.visibleProjectId === p.id;
  return [
    { label: 'Rename', action: hooks.rename },
    { label: 'Move up', disabled: index <= 0, action: () => moveProject(p.id, index - 1) },
    { label: 'Move down', disabled: index === list.length - 1, action: () => moveProject(p.id, index + 1) },
    {
      label: 'Sleep now',
      hint: 'closes shells',
      disabled: !store.awake[p.id] || !p.root || visible,
      action: () => sleepProject(p.id),
    },
    { separator: true },
    { header: 'Color' },
    {
      label: 'Color',
      swatches: PROJECT_COLORS.map((c) => ({ name: c.name, value: c.value, selected: p.color === c.value, action: () => setProjectColor(p.id, c.value) })),
    },
    { separator: true },
    { header: 'Icon' },
    { label: 'Set icon…', action: () => void pickProjectIcon(p) },
    ...(p.icon ? [{ label: 'Remove icon', action: () => setProjectIcon(p.id, undefined) }] : []),
    { separator: true },
    {
      label: 'Delete project',
      danger: true,
      action: () => {
        hooks.deleteStart?.();
        void requestDeleteProject(p, hooks.deleteEnd);
      },
    },
  ];
}
