import { beforeEach, describe, expect, it } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { useSceneStore } from '@/stores/scene';

beforeEach(() => setActivePinia(createPinia()));

describe('choosing a background', () => {
  it.each(['setImageUrl', 'setVideoUrl', 'setHdriUrl'] as const)(
    '%s takes away the overlay that would hide it',
    (choose) => {
      const scene = useSceneStore();
      expect(scene.background.gradient.enabled).toBe(true);

      scene[choose]('https://example.com/media');

      expect(scene.background.gradient.enabled).toBe(false);
    },
  );

  it('leaves an overlay the media shows through', () => {
    const scene = useSceneStore();
    const { gradient } = scene.background;

    gradient.opacity = 0.4;
    scene.setImageUrl('https://example.com/a.jpg');
    expect(gradient.enabled).toBe(true);

    gradient.opacity = 1;
    gradient.stops[0]!.opacity = 0.2;
    scene.setImageUrl('https://example.com/b.jpg');
    expect(gradient.enabled).toBe(true);

    gradient.stops[0]!.opacity = 1;
    gradient.blendMode = 'screen';
    scene.setImageUrl('https://example.com/c.jpg');
    expect(gradient.enabled).toBe(true);
  });

  it('keeps a saved scene as it was saved', () => {
    const scene = useSceneStore();
    const saved = scene.getSnapshot();
    saved.media.type = 'image';
    saved.media.image.url = 'https://example.com/a.jpg';

    scene.applySnapshot(saved);

    expect(scene.background.gradient.enabled).toBe(true);
  });
});
