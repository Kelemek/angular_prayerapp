import { normalizePrayerGroupColor } from '../app/lib/prayer-group-color';

export type GroupRenamePlan =
  | { kind: 'skip' }
  | { kind: 'close' }
  | { kind: 'color'; color: string }
  | { kind: 'rename'; name: string; color: string | undefined };

export function planGroupRename(input: {
  draftName: string;
  liveName: string;
  modalColor: string;
  liveColor: string;
}): GroupRenamePlan {
  const name = input.draftName.trim();
  if (!name) return { kind: 'skip' };
  const modalColor = normalizePrayerGroupColor(input.modalColor);
  const liveColor = normalizePrayerGroupColor(input.liveColor);
  const nameUnchanged = name === input.liveName;
  const colorChanged = modalColor !== liveColor;
  if (nameUnchanged && !colorChanged) return { kind: 'close' };
  if (nameUnchanged && colorChanged) return { kind: 'color', color: modalColor };
  return {
    kind: 'rename',
    name,
    color: colorChanged ? modalColor : undefined,
  };
}
