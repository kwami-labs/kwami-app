import type { Page, Route } from '@playwright/test';
import { test, expect, gotoApp, reloadApp, seedUi, TEST_USER, WELCOME_MS } from './fixtures';

/**
 * The avatar, audio, scene and theme panels, end to end: what is chosen shows, and is still
 * there after the panel closes, the page reloads and another kwami has been on.
 */

const READY = { timeout: WELCOME_MS + 10_000 };
// Jarvis uploads its 2D canvases every frame: about one frame a second in software.
test.describe.configure({ timeout: 90_000 });

const FIRST = '00000000-0000-4000-8000-0000000000a1';
const SECOND = '00000000-0000-4000-8000-0000000000a2';

/** 8x8, all #ff0000. */
const RED_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEklEQVR4nGP4z8CAFWEXHbQSACj/P8Fu7N9hAAAAAElFTkSuQmCC',
  'base64',
);

/** Two kwamis in a table that keeps what is written to it. */
async function stubKwamis(page: Page) {
  const rows = [FIRST, SECOND].map((id, i) => ({
    id,
    user_id: TEST_USER.id,
    name: ['First', 'Second'][i]!,
    emoji: '',
    colors: { x: '#00d9ff', y: '#a855f7', z: '#22c55e' },
    config: {} as Record<string, unknown>,
  }));
  await page.route('**/rest/v1/user_kwamis**', (route: Route) => {
    const request = route.request();
    if (request.method() !== 'PATCH') return route.fulfill({ status: 200, json: rows });
    const id = new URL(request.url()).searchParams.get('id')?.replace('eq.', '');
    Object.assign(rows.find((r) => r.id === id) ?? {}, request.postDataJSON());
    return route.fulfill({ status: 204, body: '' });
  });
  return rows;
}

async function switchTo(page: Page, name: string) {
  const tray = page.locator('.kwami-tray');
  if (!(await tray.evaluate((el) => el.classList.contains('visible')))) {
    await page.locator('.kwami-active-btn').click();
  }
  await page.locator('.kwami-item', { hasText: name }).locator('.kwami-item-preview').click();
  await expect(page.locator('.kwami-item.active')).toContainText(name);
  // Opening the list of kwamis closes the panel.
  await page.locator('body').press('p');
  await expect(page.locator('.sidebar')).not.toHaveClass(/collapsed/);
}

async function saveKwami(page: Page) {
  await page.locator('.save-btn').first().click();
  await page.locator('.save-action.primary').click();
  await expect(page.locator('.save-wrap')).toHaveCount(0);
}

async function avatarReady(page: Page) {
  await expect(page.locator('.control-bar-container')).toBeVisible(READY);
  await expect.poll(() => page.evaluate(() => Boolean(window.kwami)), READY).toBe(true);
}

const stored = (page: Page, key: string) =>
  page.evaluate((k) => JSON.parse(window.localStorage.getItem(k) ?? '{}'), key);

const slider = (page: Page, label: string) =>
  page
    .locator('.slider-control', { has: page.getByText(label, { exact: true }) })
    .locator('input[type="range"]');

/** Closes the panel and opens it again, which mounts it anew. */
async function reopenPanel(page: Page) {
  // A focused slider keeps the bare keys to itself.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.locator('body').press('p');
  await expect(page.locator('.sidebar')).toHaveClass(/collapsed/);
  await page.locator('body').press('p');
  await expect(page.locator('.sidebar')).not.toHaveClass(/collapsed/);
}

/** The middle of the picture behind the avatar, as [r, g, b], or null without one. */
const backdrop = (page: Page) =>
  page.evaluate(() => {
    const image = window.kwami?.avatar.getScene()?.scene.background as unknown as {
      image?: HTMLCanvasElement;
    } | null;
    const canvas = image?.image;
    if (!(canvas instanceof HTMLCanvasElement)) return null;
    const middle = canvas.getContext('2d')!.getImageData(canvas.width / 2, canvas.height / 2, 1, 1);
    return [...middle.data.slice(0, 3)];
  });

test.describe('avatar panel', () => {
  for (const [renderer, preset] of [
    ['jarvis', 'jarvis'],
    ['eleven', 'eleven'],
    ['black-hole', 'blackHole'],
  ] as const) {
    test(`a ${renderer} preset outlives its panel and the page`, async ({ app: page }) => {
      await seedUi(page, { panel: 'avatar' });
      await gotoApp(page);
      await avatarReady(page);
      const look = async () => JSON.stringify((await stored(page, 'kwami-avatar'))[preset]);
      const onScreen = () => page.evaluate(() => window.kwami?.avatar.getRendererType());

      await page.locator(`.renderer-option:has(input[value="${renderer}"])`).click();
      await expect.poll(onScreen).toBe(renderer);
      const before = await look();
      // Dispatched: a real click waits for frames, which Jarvis is short of here.
      await page.locator('.preset-btn').nth(2).dispatchEvent('click');
      await expect.poll(look).not.toBe(before);
      const chosen = await look();

      await reopenPanel(page);
      await expect(page.locator('.preset-btn').first()).toBeVisible();
      expect(await look()).toBe(chosen);

      await reloadApp(page);
      await expect.poll(onScreen, READY).toBe(renderer);
      expect(await look()).toBe(chosen);
    });
  }

  test('size and zoom hold across a reload and stay with their own kwami', async ({
    app: page,
  }) => {
    await stubKwamis(page);
    await seedUi(page, { panel: 'avatar' });
    await gotoApp(page);
    await avatarReady(page);
    const size = () => page.evaluate(() => window.kwami?.avatar.getBlob()?.getScale());
    const zoom = () =>
      page.evaluate(
        () => (window.kwami?.avatar.getScene()?.camera as { zoom: number } | undefined)?.zoom,
      );

    await slider(page, 'Scale').fill('4.6');
    await expect.poll(size).toBe(4.6);
    await reopenPanel(page);
    await expect(slider(page, 'Scale')).toHaveValue('4.6');
    await saveKwami(page);

    await switchTo(page, 'Second');
    await page.locator('.renderer-option:has(input[value="black-hole"])').click();
    await slider(page, 'Camera Zoom').fill('1.8');
    await expect.poll(zoom).toBe(1.8);
    await saveKwami(page);

    await reloadApp(page);
    await expect.poll(size, READY).toBe(4.6);
    await switchTo(page, 'Second');
    await expect.poll(zoom).toBe(1.8);
  });

  test('a click on the blob does what the panel says, with the panel closed', async ({
    app: page,
  }) => {
    await seedUi(page, { panel: 'avatar' });
    await gotoApp(page);
    await avatarReady(page);

    const clicks = page.locator('.interaction-row', { hasText: 'Single Click' });
    await clicks.locator('.select-trigger').click();
    await page.getByRole('option', { name: 'Switch Renderer' }).click();
    await expect
      .poll(async () => (await stored(page, 'kwami-avatar')).blobXyz?.clickEvents.click.action)
      .toBe('switchRenderer');

    await reloadApp(page);
    await avatarReady(page);
    await page.locator('body').press('p');
    await expect(page.locator('.sidebar')).toHaveClass(/collapsed/);

    // Its middle, once the welcome layer has faded from over it.
    await page.locator('#kwami-canvas').click();

    await expect
      .poll(() => page.evaluate(() => window.kwami?.avatar.getRendererType()))
      .toBe('black-hole');
    expect((await stored(page, 'kwami-avatar')).rendererType).toBe('black-hole');
  });

  test('B and H change the avatar that is saved', async ({ app: page }) => {
    await gotoApp(page);
    await avatarReady(page);
    for (const [key, renderer] of [
      ['h', 'black-hole'],
      ['b', 'blob-xyz'],
    ] as const) {
      await page.locator('body').press(key);
      await expect
        .poll(() => page.evaluate(() => window.kwami?.avatar.getRendererType()))
        .toBe(renderer);
      expect((await stored(page, 'kwami-avatar')).rendererType).toBe(renderer);
    }
  });
});

test.describe('scene panel', () => {
  test('an image from the gallery shows, and says so when it cannot', async ({ app: page }) => {
    let broken = false;
    await page.route(
      (url) => !['localhost', 'test.supabase.co'].includes(url.hostname),
      (route) => {
        if (route.request().resourceType() !== 'image') return route.fallback();
        return route.fulfill(
          broken
            ? { status: 404, body: '' }
            : {
                status: 200,
                contentType: 'image/png',
                headers: { 'access-control-allow-origin': '*' },
                body: RED_PNG,
              },
        );
      },
    );
    await seedUi(page, { panel: 'scene' });
    await gotoApp(page);
    await avatarReady(page);

    await page.locator('.bg-option', { hasText: 'Image' }).click();
    await page.locator('.preset-item').first().click();
    await expect.poll(() => backdrop(page)).toEqual([255, 0, 0]);

    broken = true;
    await page.locator('.toggle-view-btn').click();
    const address = page.locator('.upload-settings input');
    await address.fill('https://example.com/missing.png');
    await address.press('Enter');
    await expect(page.locator('.media-error')).toBeVisible();
  });

  test('an uploaded image survives Save and a reload', async ({ app: page }) => {
    const rows = await stubKwamis(page);
    await page.route(
      (url) => !['localhost', 'test.supabase.co'].includes(url.hostname),
      (route) =>
        route.request().resourceType() === 'image'
          ? route.fulfill({ status: 200, contentType: 'image/png', body: RED_PNG })
          : route.fallback(),
    );
    await seedUi(page, { panel: 'scene' });
    await gotoApp(page);
    await avatarReady(page);

    await page.locator('.bg-option', { hasText: 'Image' }).click();
    await page
      .locator('input[type="file"][accept="image/*"]')
      .setInputFiles({ name: 'red.png', mimeType: 'image/png', buffer: RED_PNG });
    await expect.poll(() => backdrop(page)).toEqual([255, 0, 0]);
    await saveKwami(page);
    expect(JSON.stringify(rows[0]!.config)).not.toContain('blob:');

    await reloadApp(page);
    await avatarReady(page);
    await expect.poll(() => backdrop(page), READY).toEqual([255, 0, 0]);
  });
});

test.describe('scene environment', () => {
  test('blurs the sky it has, without fetching it again', async ({ app: page }) => {
    let downloads = 0;
    await page.route('https://example.com/sky.hdr', (route) => {
      downloads++;
      const header = '#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y 4 +X 8\n';
      return route.fulfill({
        status: 200,
        headers: { 'access-control-allow-origin': '*' },
        body: Buffer.concat([Buffer.from(header), Buffer.alloc(4 * 8 * 4, 128)]),
      });
    });
    await page.route(
      (url) => !['localhost', 'test.supabase.co', 'example.com'].includes(url.hostname),
      (route) =>
        route.request().resourceType() === 'image'
          ? route.fulfill({ status: 200, contentType: 'image/png', body: RED_PNG })
          : route.fallback(),
    );
    await seedUi(page, { panel: 'scene' });
    await gotoApp(page);
    await avatarReady(page);
    const sky = () =>
      page.evaluate(() => {
        const scene = window.kwami?.avatar.getScene()?.scene;
        return { shown: Boolean(scene?.background), blur: scene?.backgroundBlurriness };
      });

    await page.locator('.bg-option', { hasText: 'HDRI' }).click();
    await page.locator('.toggle-view-btn').click();
    const address = page.locator('.upload-settings input');
    await address.fill('https://example.com/sky.hdr');
    await address.press('Enter');
    await expect.poll(sky).toEqual({ shown: true, blur: 0 });

    await slider(page, 'Blur').fill('0.5');
    await expect.poll(sky).toEqual({ shown: true, blur: 0.5 });
    expect(downloads).toBe(1);
    await expect(page.locator('.media-error')).toHaveCount(0);
  });
});

test.describe('theme panel', () => {
  test("undo takes a preset back and never reaches another kwami's theme", async ({
    app: page,
  }) => {
    await stubKwamis(page);
    await seedUi(page, { panel: 'theme' });
    await gotoApp(page);
    await avatarReady(page);
    const accent = async () => (await stored(page, 'kwami-theme')).accentPrimary as string;
    const light = page.locator('#cursor-flashlight');
    const undo = page.locator('.sidebar .icon-btn').first();

    const start = await accent();
    await page.locator('.preset-card', { hasText: 'Minimal' }).click();
    await expect.poll(accent).not.toBe(start);
    await undo.click();
    await expect.poll(accent).toBe(start);

    await page.locator('.preset-card', { hasText: 'Minimal' }).click();
    await page.locator('.toggle-wrapper', { hasText: 'Enable Flashlight' }).click();
    await expect(light).toHaveCount(1);
    await saveKwami(page);

    await switchTo(page, 'Second');
    await page.locator('.preset-card', { hasText: 'Vibrant' }).click();
    await page.locator('.toggle-wrapper', { hasText: 'Enable Flashlight' }).click();
    await expect(light).toHaveCount(0);
    await saveKwami(page);

    await switchTo(page, 'First');
    await expect(light).toHaveCount(1);
    await expect(undo).toBeDisabled();
  });
});

test.describe('audio panel', () => {
  test('a refused microphone says so', async ({ app: page }) => {
    await page.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = () =>
        Promise.reject(new DOMException('denied', 'NotAllowedError'));
    });
    await seedUi(page, { panel: 'audio' });
    await gotoApp(page);
    await avatarReady(page);

    await page.locator('.mic-controls button').click();

    await expect(page.locator('.mic-error')).toBeVisible();
    await expect(page.locator('.mic-controls .status-indicator.active')).toHaveCount(0);
  });

  test('a microphone test ends with its panel', async ({ app: page }) => {
    await page.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = async () => {
        const stream = new AudioContext().createMediaStreamDestination().stream;
        (window as unknown as { micTracks: MediaStreamTrack[] }).micTracks = stream.getTracks();
        return stream;
      };
    });
    const tracks = () =>
      page.evaluate(() =>
        (window as unknown as { micTracks: MediaStreamTrack[] }).micTracks.map((t) => t.readyState),
      );
    await seedUi(page, { panel: 'audio' });
    await gotoApp(page);
    await avatarReady(page);

    await page.locator('.mic-controls button').click();
    await expect(page.locator('.mic-controls .status-indicator.active')).toHaveCount(1);
    expect(await tracks()).toEqual(['live']);

    await page.locator('body').press('1');
    await expect(page.locator('.mic-controls')).toHaveCount(0);
    expect(await tracks()).toEqual(['ended']);
  });
});
