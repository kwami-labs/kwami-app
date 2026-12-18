import { beforeEach, describe, expect, it } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { useThemeStore } from '@/stores/theme';
import { useUIStore } from '@/stores/ui';

beforeEach(() => setActivePinia(createPinia()));

describe('custom panel resize', () => {
  it('comes back when compact mode ends', () => {
    const ui = useUIStore();
    const theme = useThemeStore();

    theme.setCompactMode(true);
    expect(ui.canCustomResize).toBe(false);

    theme.setCompactMode(false);
    expect(ui.canCustomResize).toBe(true);
  });
});
