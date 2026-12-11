import { describe, expect, it } from 'vitest';
import { planGroupRename } from './home-groups-panel-rename';

describe('planGroupRename', () => {
  it('skips a blank name and closes when nothing changed', () => {
    expect(
      planGroupRename({
        draftName: '   ',
        liveName: 'Family',
        modalColor: '#2563EB',
        liveColor: '#2563EB',
      }),
    ).toEqual({ kind: 'skip' });
    expect(
      planGroupRename({
        draftName: ' Family ',
        liveName: 'Family',
        modalColor: '#2563eb',
        liveColor: '2563EB',
      }),
    ).toEqual({ kind: 'close' });
  });

  it('updates color only when the trimmed name matches', () => {
    expect(
      planGroupRename({
        draftName: 'Family',
        liveName: 'Family',
        modalColor: '#dc2626',
        liveColor: '#2563EB',
      }),
    ).toEqual({ kind: 'color', color: '#DC2626' });
  });

  it('renames without a color when only the name changed', () => {
    expect(
      planGroupRename({
        draftName: '  Work  ',
        liveName: 'Family',
        modalColor: '#2563EB',
        liveColor: '#2563EB',
      }),
    ).toEqual({ kind: 'rename', name: 'Work', color: undefined });
  });

  it('omits color when an invalid swatch normalizes to the live color', () => {
    expect(
      planGroupRename({
        draftName: 'Work',
        liveName: 'Family',
        modalColor: 'not-a-color',
        liveColor: '#2563EB',
      }),
    ).toEqual({ kind: 'rename', name: 'Work', color: undefined });
  });

  it('renames and sends the normalized color when both changed', () => {
    expect(
      planGroupRename({
        draftName: 'Work',
        liveName: 'Family',
        modalColor: '#059669',
        liveColor: '#2563EB',
      }),
    ).toEqual({ kind: 'rename', name: 'Work', color: '#059669' });
    expect(
      planGroupRename({
        draftName: 'Work',
        liveName: 'Family',
        modalColor: 'not-a-color',
        liveColor: '#DC2626',
      }),
    ).toEqual({ kind: 'rename', name: 'Work', color: '#2563EB' });
  });

  it('treats an invalid live color as the default blue', () => {
    expect(
      planGroupRename({
        draftName: 'Family',
        liveName: 'Family',
        modalColor: '#2563EB',
        liveColor: 'nope',
      }),
    ).toEqual({ kind: 'close' });
  });
});
