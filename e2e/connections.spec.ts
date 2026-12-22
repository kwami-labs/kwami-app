import { test, expect, gotoApp, seedUi, WELCOME_MS } from './fixtures';

const READY = { timeout: WELCOME_MS + 10_000 };

const app = (id: string, name: string, category: string, over = {}) => ({
  id,
  name,
  category,
  connected: false,
  needs_reconnect: false,
  ...over,
});

test('connects an app in another window, and disconnects it', async ({ app: page }) => {
  let todoist = { connected: false, needs_reconnect: false };
  await page.route('**/localhost:8080/connectors**', (route) =>
    route.fulfill({
      json: {
        enabled: true,
        connectors: [
          app('todoist', 'Todoist', 'tasks', todoist),
          app('notion', 'Notion', 'notes', { connected: true, needs_reconnect: true }),
        ],
      },
    }),
  );
  await page.route('**/localhost:8080/connectors/todoist/connect', (route) =>
    route.fulfill({ json: { url: 'https://todoist.test/authorize?state=s' } }),
  );
  await page.route('**/localhost:8080/connectors/todoist', (route) => {
    todoist = { connected: false, needs_reconnect: false };
    return route.fulfill({ json: { ok: true } });
  });
  await page
    .context()
    .route('https://todoist.test/**', (route) =>
      route.fulfill({ contentType: 'text/html', body: '<h1>Allow Kwami?</h1>' }),
    );

  await seedUi(page, { mode: 'settings', panel: 'connections' });
  await gotoApp(page);
  const row = page.getByTestId('app-todoist');
  await expect(row).toBeVisible(READY);
  await expect(page.getByTestId('app-notion')).toContainText('Connect it again');

  const popup = page.waitForEvent('popup');
  await row.getByRole('button', { name: 'Connect Todoist' }).click();
  await expect((await popup).getByText('Allow Kwami?')).toBeVisible();
  await expect(row).toContainText('Finish in the window that opened');

  todoist = { connected: true, needs_reconnect: false };
  await expect(row).toContainText('Connected', { timeout: 10_000 });

  await row.getByRole('button', { name: 'Disconnect Todoist' }).click();
  await expect(row.getByRole('button', { name: 'Connect Todoist' })).toBeVisible();
});

test('says so when the server cannot connect apps', async ({ app: page }) => {
  await page.route('**/localhost:8080/connectors**', (route) =>
    route.fulfill({ json: { enabled: false, connectors: [] } }),
  );
  await seedUi(page, { mode: 'settings', panel: 'connections' });
  await gotoApp(page);
  await expect(page.getByText('Connecting apps is not set up on this server yet.')).toBeVisible(
    READY,
  );
});
