import { beforeEach, describe, expect, it } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { themePresets, useThemeStore } from '@/stores/theme';

const flashlight = () => document.getElementById('cursor-flashlight');

beforeEach(() => {
  flashlight()?.remove();
  setActivePinia(createPinia());
  useThemeStore().loadSettings();
});

describe('theme undo', () => {
  it('takes a preset back, and brings it again', () => {
    const theme = useThemeStore();
    const before = theme.accentPrimary;
    const chosen = themePresets.find((p) => p.settings.accentPrimary !== before)!;

    theme.applyPreset(chosen);
    expect(theme.canUndo).toBe(true);

    theme.undo();
    expect(theme.accentPrimary).toBe(before);

    theme.redo();
    expect(theme.accentPrimary).toBe(chosen.settings.accentPrimary);
  });

  it('takes one step per change, whichever way it was made', () => {
    const theme = useThemeStore();
    const start = theme.exportTheme();

    theme.setAccentPrimary('#112233');
    theme.applyPreset(themePresets[0]!);
    theme.resetToDefaults();
    expect(theme.importTheme(start)).toBe(true);

    let steps = 0;
    while (theme.canUndo && steps < 20) {
      theme.undo();
      steps++;
    }
    // The defaults and the imported start are the same theme, so that is not a step.
    expect(steps).toBe(3);
    expect(theme.exportTheme()).toBe(start);
  });

  it('does not lose a slider that was still settling', () => {
    const theme = useThemeStore();
    theme.setAccentPrimary('#112233');
    theme.setBorderRadius(2);

    theme.undo();

    expect(theme.accentPrimary).toBe('#112233');
    expect(theme.borderRadius).not.toBe(2);
  });

  it("never leads into the previous kwami's theme", () => {
    const theme = useThemeStore();
    theme.setAccentPrimary('#112233');

    theme.applySnapshot({ accentPrimary: '#445566' });

    expect(theme.canUndo).toBe(false);
    theme.undo();
    expect(theme.accentPrimary).toBe('#445566');
  });
});

describe('cursor flashlight', () => {
  it('follows the setting however it changed', () => {
    const theme = useThemeStore();
    theme.setCursorFlashlight(true);
    expect(flashlight()).not.toBeNull();

    theme.undo();
    expect(flashlight()).toBeNull();

    theme.applySnapshot({
      flashlight: { enabled: true, size: 200, intensity: 30, color: '#ffffff' },
    });
    theme.applyTheme();
    expect(flashlight()).not.toBeNull();
  });
});
