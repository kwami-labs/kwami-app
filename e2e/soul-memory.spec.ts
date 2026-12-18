import type { Page, Route } from '@playwright/test';
import { test, expect, gotoApp, reloadApp, seedUi, TEST_USER, WELCOME_MS } from './fixtures';

/**
 * The Soul, Memory and Access panels against backends that remember what they are told:
 * what a control sends, what is there after a reload, and that nothing of one kwami, or of
 * one person, shows up in the next.
 *
 * Registered after the shared stubs, so these routes win. Service workers are blocked:
 * requests a worker makes never reach page.route.
 */

const READY = { timeout: WELCOME_MS + 15_000 };
const FIRST = '00000000-0000-4000-8000-0000000000a1';
const SECOND = '00000000-0000-4000-8000-0000000000a2';

test.use({ serviceWorkers: 'block' });
// The boot alone takes up to half of the default 30 s on a loaded machine.
test.describe.configure({ timeout: 60_000 });

interface Soul {
  name: string;
  personality: string;
  systemPrompt: string;
  [key: string]: unknown;
}

const soulOf = (name: string): Soul => ({
  name,
  personality: `${name} is calm`,
  systemPrompt: `You are ${name}.`,
  traits: ['patient'],
  language: 'en',
});

/** Two kwamis in a table that keeps what is written to it. */
async function stubKwamis(page: Page) {
  const rows = [
    { id: FIRST, name: 'First' },
    { id: SECOND, name: 'Second' },
  ].map(({ id, name }) => ({
    id,
    user_id: TEST_USER.id,
    name,
    emoji: '',
    colors: { x: '#00d9ff', y: '#a855f7', z: '#22c55e' },
    config: { voice: { soulConfig: soulOf(name) } } as Record<string, unknown>,
  }));
  await page.route('**/rest/v1/user_kwamis**', (route: Route) => {
    const request = route.request();
    if (request.method() !== 'PATCH') return route.fulfill({ status: 200, json: rows });
    const id = new URL(request.url()).searchParams.get('id')?.replace('eq.', '');
    Object.assign(rows.find((r) => r.id === id) ?? {}, request.postDataJSON());
    return route.fulfill({ status: 204, body: '' });
  });
  return {
    soul: (id: string) =>
      (rows.find((r) => r.id === id)!.config.voice as { soulConfig: Soul }).soulConfig,
    name: (id: string) => rows.find((r) => r.id === id)!.name,
  };
}

/** Opening the list folds the panel away, still mounted, so it is opened again after. */
async function switchTo(page: Page, name: string, panel: string) {
  await page.locator('.kwami-active-btn').click();
  // Beside the name: a click on the name itself opens the rename dialog.
  await page.locator('.kwami-item', { hasText: name }).locator('.kwami-item-preview').click();
  await expect(page.locator('.kwami-item.active')).toContainText(name);
  await page.locator('.switcher-column').getByRole('button', { name: panel }).click();
  await expect(page.locator('.sidebar')).not.toHaveClass(/collapsed/);
}

async function saveKwami(page: Page) {
  await page.locator('.save-btn').first().click();
  await page.locator('.save-action.primary').click();
  await expect(page.locator('.save-wrap')).toHaveCount(0);
}

test.describe('soul panel', () => {
  test('a preset, an edit, a reset and a switch each keep to their own kwami', async ({
    app: page,
  }) => {
    const db = await stubKwamis(page);
    await seedUi(page, { panel: 'soul' });
    await gotoApp(page);
    const name = page.getByPlaceholder('Kwami', { exact: true });
    const personality = page.locator('#soul-personality');
    const prompt = page.locator('#soul-system-prompt');
    await expect(name).toHaveValue('First', READY);

    await page.locator('.template-card').first().click();
    await expect(prompt).not.toHaveValue('You are First.');
    await personality.fill('Dry, and kind');
    await name.fill('Ada');
    await saveKwami(page);
    expect(db.soul(FIRST)).toMatchObject({ name: 'Ada', personality: 'Dry, and kind' });
    await expect.poll(() => db.name(FIRST)).toBe('Ada');

    // The panel was never closed for good: the form is the second kwami's, and so is the next edit.
    await switchTo(page, 'Second', 'Soul');
    await expect(name).toHaveValue('Second');
    await expect(personality).toHaveValue('Second is calm');
    await personality.fill('Second is quick');
    await saveKwami(page);
    expect(db.soul(SECOND)).toMatchObject({
      name: 'Second',
      personality: 'Second is quick',
      systemPrompt: 'You are Second.',
    });
    expect(db.soul(FIRST).personality).toBe('Dry, and kind');

    page.on('dialog', (dialog) => dialog.accept());
    await page.getByRole('button', { name: 'Reset Default' }).click();
    await expect(prompt).toHaveValue('');
    await expect(name).toHaveValue('Kwami');
    await saveKwami(page);
    expect(db.soul(SECOND)).toMatchObject({ name: 'Kwami', systemPrompt: '' });

    await switchTo(page, 'Ada', 'Soul');
    await expect(personality).toHaveValue('Dry, and kind');
  });
});

test.describe('memory panel', () => {
  /** A graph per kwami that edits and deletes change. */
  async function stubGraphs(page: Page) {
    const graph = (name: string) => ({
      edges: [1, 2].map((i) => ({ uuid: `${name}-e${i}`, fact: `${name} fact ${i}` })),
      nodes: [{ uuid: `${name}-n1`, name: `${name} entity`, summary: 'Old', labels: ['Task'] }],
    });
    const graphs: Record<string, ReturnType<typeof graph>> = {
      [FIRST]: graph('First'),
      [SECOND]: graph('Second'),
    };
    const writes: { method: string; path: string; body: unknown }[] = [];
    await page.route('**/memory/**', (route: Route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.port !== '8080') return route.fallback();
      const [, , user, kind, uuid] = url.pathname.split('/');
      const mine = graphs[user!.split('_').at(-1)!];
      const json = (body: unknown) => route.fulfill({ status: 200, json: body });
      if (!mine) return json({});
      const method = request.method();
      if (method !== 'GET') {
        writes.push({ method, path: url.pathname, body: request.postDataJSON() });
        if (method === 'DELETE') mine.edges = mine.edges.filter((e) => e.uuid !== uuid);
        else Object.assign(mine.nodes.find((n) => n.uuid === uuid) ?? {}, request.postDataJSON());
        return json({ ok: true });
      }
      if (kind === 'edges')
        return json({ edges: mine.edges, total: mine.edges.length, has_more: false });
      if (kind === 'nodes') return json({ nodes: mine.nodes, total: 1, has_more: false });
      if (kind === 'sessions') return json({ sessions: [], next_offset: null });
      return json({});
    });
    return writes;
  }

  test.beforeEach(async ({ app: page }) => {
    await stubKwamis(page);
    await seedUi(page, { panel: 'memory' });
  });

  test('an entity keeps its new summary and labels after a reload', async ({ app: page }) => {
    const writes = await stubGraphs(page);
    await gotoApp(page);
    const entities = page.locator('.stat-card', { hasText: 'Entities' });
    await entities.click(READY);
    const entity = page.locator('.entity-item').first();
    await expect(entity).toContainText('First entity');

    await entity.hover();
    await entity.locator('.edit-btn').click();
    await page.locator('.edit-textarea').fill('New summary');
    await page.locator('.chip-remove').click();
    await page.locator('.edit-actions-row .save-btn').click();
    await expect
      .poll(() => writes.map((w) => w.body))
      .toEqual([{ name: 'First entity', summary: 'New summary', labels: [] }]);

    await reloadApp(page);
    await entities.click(READY);
    await expect(entity).toContainText('New summary');
    await expect(entity).not.toContainText('Task');
  });

  test('a fact removed before a switch goes from its own kwami only', async ({ app: page }) => {
    const writes = await stubGraphs(page);
    await gotoApp(page);
    const facts = page.locator('.fact-item');
    await expect(facts).toHaveCount(2, READY);
    await facts.first().hover();
    await facts.first().locator('.delete-btn').click();
    await expect(facts).toHaveCount(1);
    await expect(page.locator('.toast-undo-btn')).toBeVisible();

    await switchTo(page, 'Second', 'Memory');
    await expect(facts.first()).toContainText('Second fact');
    await expect(facts).toHaveCount(2);
    await expect(page.locator('.toast-undo-btn')).toHaveCount(0);
    expect(writes.map((w) => `${w.method} ${w.path}`)).toEqual([
      `DELETE /memory/kwami_${TEST_USER.id}_${FIRST}/edge/First-e1`,
    ]);

    await switchTo(page, 'First', 'Memory');
    await expect(facts).toHaveCount(1);
    await expect(facts).toContainText('First fact 2');
  });

  test('closing the page during the undo does not bring the fact back', async ({ app: page }) => {
    const writes = await stubGraphs(page);
    await gotoApp(page);
    const facts = page.locator('.fact-item');
    await expect(facts).toHaveCount(2, READY);
    await facts.first().hover();
    await facts.first().locator('.delete-btn').click();
    await expect(facts).toHaveCount(1);
    expect(writes).toEqual([]);

    await reloadApp(page);
    await expect(facts).toHaveCount(1, READY);
    await expect.poll(() => writes.map((w) => w.method)).toEqual(['DELETE']);
  });
});

test.describe('access panel', () => {
  const OTHER = { id: '00000000-0000-4000-8000-000000000002', email: 'other@kwami.test' };

  interface Rule {
    id: string;
    pattern: string;
    access: string;
    reason: string | null;
  }

  /** One list per account, told apart by the token. */
  async function stubAccess(page: Page) {
    const lists: Record<string, { default: string; sites: Rule[]; pending: Rule[] }> = {
      'test-access-token': {
        default: 'account',
        sites: [],
        pending: [{ id: 'r1', pattern: 'bank.example', access: 'read', reason: 'To check' }],
      },
      'other-token': { default: 'read', sites: [], pending: [] },
    };
    const state = { failWrites: false };
    await page.route('**/access**', (route: Route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.port !== '8080') return route.fallback();
      const list = lists[request.headers().authorization?.replace('Bearer ', '') ?? ''];
      const json = (body: unknown, status = 200) => route.fulfill({ status, json: body });
      if (!list) return json({ detail: 'Not signed in' }, 401);
      if (request.method() === 'GET') return json(list);
      if (state.failWrites) return json({ detail: 'broken' }, 500);
      const body = (request.postDataJSON() ?? {}) as { access: string; address?: string };
      if (url.pathname === '/access/default') {
        list.default = body.access;
        return json({});
      }
      if (url.pathname === '/access/sites') {
        const rule = {
          id: body.address!,
          pattern: body.address!,
          access: body.access,
          reason: null,
        };
        list.sites = [...list.sites.filter((s) => s.pattern !== rule.pattern), rule];
        return json(rule);
      }
      // Any answer to the one request: it joins the list.
      const asked = list.pending.shift()!;
      const rule = { ...asked, access: body.access ?? asked.access };
      list.sites.push(rule);
      return json(rule);
    });
    return { mine: lists['test-access-token']!, state };
  }

  test('keeps to what the server has, through a failure and another account', async ({
    app: page,
  }) => {
    const { mine, state } = await stubAccess(page);
    await page.route('**/auth/v1/logout**', (route) => route.fulfill({ status: 204, body: '' }));
    await page.route('**/auth/v1/token**', (route) =>
      route.fulfill({
        status: 200,
        json: {
          access_token: 'other-token',
          refresh_token: 'other-refresh',
          token_type: 'bearer',
          expires_in: 86_400,
          expires_at: Math.floor(Date.now() / 1000) + 86_400,
          user: {
            ...OTHER,
            aud: 'authenticated',
            role: 'authenticated',
            app_metadata: { provider: 'email' },
            user_metadata: {},
            created_at: new Date().toISOString(),
          },
        },
      }),
    );
    await seedUi(page, { panel: 'access' });
    await gotoApp(page);
    const panel = page.locator('.access-panel');

    await panel.locator('.request').getByRole('button', { name: 'Allow' }).click(READY);
    await expect(panel.locator('.request')).toHaveCount(0);
    const bank = panel.locator('.site', { hasText: 'bank.example' });
    await expect(bank).toBeVisible();

    const everyOther = panel.getByRole('radiogroup', { name: 'What each level allows' }).first();
    await everyOther.getByRole('radio', { name: 'Browse' }).click();
    await expect.poll(() => mine.default).toBe('browse');

    await panel.locator('.address input').fill('github.com');
    await panel.locator('form.add button[type="submit"]').click();
    await expect(panel.locator('.site')).toHaveCount(2);
    expect(mine.sites.map((s) => s.pattern)).toEqual(['bank.example', 'github.com']);

    // Refused by the server: back to the level it still has.
    state.failWrites = true;
    const levels = panel.getByRole('radiogroup', { name: 'bank.example' });
    await expect(levels.getByRole('radio').nth(1)).toBeChecked();
    await levels.getByRole('radio').nth(4).click();
    await expect(page.locator('.Vue-Toastification__toast--error')).toBeVisible();
    await expect(levels.getByRole('radio').nth(1)).toBeChecked();
    expect(mine.sites[0]!.access).toBe('read');

    // The next person on this browser, without a reload in between.
    await page.locator('.switcher-column').getByRole('button', { name: 'Account' }).click();
    await page.getByRole('button', { name: 'Sign Out' }).click();
    await page.locator('.login-cta').click(READY);
    await page.locator('input[name="email"]').fill(OTHER.email);
    await page.locator('input[name="password"]').fill('password-123');
    await page.locator('form.email-auth button[type="submit"]').click();
    await page.locator('.switcher-column').getByRole('button', { name: 'Access' }).click(READY);
    await expect(everyOther.getByRole('radio', { name: 'Read' })).toBeChecked();
    await expect(panel.locator('.site')).toHaveCount(0);
  });
});
