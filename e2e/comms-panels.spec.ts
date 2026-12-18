import type { Page, Route } from '@playwright/test';
import {
  test,
  expect,
  gotoApp,
  seedUi,
  stubApi,
  TEST_KWAMI,
  TEST_USER,
  WELCOME_MS,
} from './fixtures';

/**
 * Phone, messages, mail, calendar, contacts, energy and the Google link: what each one
 * says when the backend refuses, and what an edit leaves alone.
 */
const READY = { timeout: WELCOME_MS + 15_000 };
const API = '**/localhost:8080';

// Requests a service worker makes never reach page.route.
test.use({ serviceWorkers: 'block' });
// The boot alone takes up to half of the default 30 s on a loaded machine.
test.describe.configure({ timeout: 60_000 });

/** The kwamis this person has, the first one active. */
async function stubKwamis(page: Page, kwamis: { id: string; name: string }[]) {
  await page.route('**/rest/v1/user_kwamis**', (route) =>
    route.fulfill({ json: kwamis.map((k) => ({ ...k, user_id: TEST_USER.id, config: {} })) }),
  );
}

// The newest matching route wins, and the fixture registers its catch-alls last: they take
// these requests before its own stubs can. Registered again here, the stubs come first.
test.beforeEach(async ({ app: page }) => {
  await stubApi(page);
  await stubKwamis(page, [TEST_KWAMI]);
});

/** Answers one path. Registered after the stubs, so it wins over them. */
async function answer(page: Page, path: string, handler: (route: Route) => unknown) {
  await page.route(`${API}${path}`, async (route) => void (await handler(route)));
}

async function open(page: Page, mode: 'settings' | 'apps', panel: string, path = '/') {
  await seedUi(page, { mode, panel });
  await gotoApp(page, path);
  await expect(page.locator('.control-bar-container')).toBeVisible(READY);
  await expect(page.locator('.sidebar')).not.toBeEmpty(READY);
}

const snapshot = (claimed: boolean) => ({
  kwami: { id: TEST_KWAMI.id, name: TEST_KWAMI.name, runtimeConfig: {} },
  channels: claimed
    ? ['voice_phone', 'whatsapp', 'sms'].map((kind) => ({
        id: kind,
        kind,
        status: 'active',
        phone_number: '+34900000000',
      }))
    : [],
  events: { calls: [], messages: [] },
});

test.describe('a refusal is shown where it happened', () => {
  test('buying a number asks first, and says why it failed', async ({ app: page }) => {
    let purchases = 0;
    await answer(page, '/channels/**', (route) => {
      const { pathname } = new URL(route.request().url());
      if (pathname.endsWith('/search'))
        return route.fulfill({ json: { results: [{ phoneNumber: '+14155550199' }] } });
      if (pathname.endsWith('/purchase')) {
        purchases += 1;
        return route.fulfill({ status: 400, json: { detail: 'This number was just taken' } });
      }
      return route.fulfill({ json: snapshot(false) });
    });
    await open(page, 'apps', 'phone');

    await page.getByRole('button', { name: 'Find Available Number' }).click();
    await page.getByRole('button', { name: 'Purchase Suggested Number' }).click();
    await expect(page.getByText('Buy this number?')).toBeVisible();
    expect(purchases).toBe(0);

    await page.getByRole('button', { name: 'Buy number', exact: true }).click();
    await expect(page.getByRole('alert')).toHaveText('This number was just taken');
    expect(purchases).toBe(1);
  });

  for (const [panel, button] of [
    ['whatsapp', 'Send WhatsApp'],
    ['sms', 'Send SMS'],
  ] as const) {
    test(`a ${panel} message that could not be sent`, async ({ app: page }) => {
      await answer(page, '/channels/**', (route) =>
        route.request().method() === 'POST'
          ? route.fulfill({ status: 400, json: { detail: 'Not a valid number' } })
          : route.fulfill({ json: snapshot(true) }),
      );
      await open(page, 'apps', panel);

      await page.getByPlaceholder('+14155550123').fill('+34600000000');
      await page.locator('.sidebar textarea').fill('Hello');
      await page.getByRole('button', { name: button }).click();
      await expect(page.getByRole('alert')).toHaveText('Not a valid number');
      await expect(page.locator('.sidebar textarea')).toHaveValue('Hello');
    });
  }
});

test.describe('email', () => {
  const account = { id: 'a1', email_address: 'e2e@kwami.io', username: 'e2e', is_active: true };

  test('activates with the suggested name as it is', async ({ app: page }) => {
    let activated = false;
    await answer(page, '/email/account**', (route) =>
      route.fulfill({ json: { account: activated ? account : null } }),
    );
    await answer(page, '/email/check-username**', (route) =>
      route.fulfill({ json: { available: true } }),
    );
    await answer(page, '/email/activate**', (route) => {
      activated = true;
      return route.fulfill({ json: { account } });
    });
    await open(page, 'apps', 'email');

    await expect(page.locator('#email-username')).toHaveValue(
      TEST_USER.email.split('@')[0]!,
      READY,
    );
    await page.getByRole('button', { name: 'Activate Email' }).click();
    await expect(page.locator('#email-username')).toHaveCount(0);
  });

  test('a message the provider refused is not shown as sent', async ({ app: page }) => {
    await answer(page, '/email/account**', (route) => route.fulfill({ json: { account } }));
    await answer(page, '/email/send**', (route) =>
      route.fulfill({ status: 502, json: { detail: 'The email could not be sent' } }),
    );
    await open(page, 'apps', 'email');

    await page
      .getByRole('button', { name: /compose/i })
      .first()
      .click();
    await page.getByLabel('To', { exact: true }).fill('ana@example.com');
    await page.getByLabel('Subject').fill('Hi');
    await page.locator('#compose-body').fill('Hello');
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('The email could not be sent');
    await expect(page.locator('#compose-body')).toHaveValue('Hello');
  });
});

test.describe('calendar and contacts', () => {
  test('a calendar that could not be loaded is not an empty one', async ({ app: page }) => {
    let down = true;
    await answer(page, '/calendar/**', (route) =>
      down
        ? route.fulfill({ status: 400, json: { detail: 'down' } })
        : route.fulfill({ json: { events: [] } }),
    );
    await open(page, 'apps', 'calendar');

    await expect(page.getByRole('alert')).toContainText('could not be loaded', READY);
    await expect(page.getByText('No events', { exact: false })).toHaveCount(0);
    down = false;
    await page.getByRole('button', { name: 'Retry' }).click();
    await expect(page.getByRole('alert')).toHaveCount(0);
  });

  test('editing a contact leaves its WhatsApp address alone', async ({ app: page }) => {
    const ana = {
      id: 'c1',
      display_name: 'Ana',
      phone_number: '+34600000000',
      whatsapp_address: 'whatsapp:+34611111111',
      email: 'ana@example.com',
    };
    let sent: Record<string, unknown> | undefined;
    await answer(page, '/contacts**', (route) => route.fulfill({ json: { contacts: [ana] } }));
    await answer(page, '/contacts/c1**', (route) => {
      sent = route.request().postDataJSON();
      return route.fulfill({ json: { contact: ana } });
    });
    await open(page, 'apps', 'contacts');

    await page.locator('.contact-row').click();
    await page.getByPlaceholder('name@example.com').fill('');
    await page.getByRole('button', { name: 'Update', exact: false }).click();
    await expect.poll(() => sent).toBeTruthy();
    expect(sent).not.toHaveProperty('whatsappAddress');
    expect(sent!.email).toBe('');
  });
});

test.describe('energy', () => {
  test('back from a paid checkout, the new energy shows up', async ({ app: page }) => {
    let asked = 0;
    await answer(page, '/credits/balance**', (route) => {
      asked += 1;
      // Stripe's webhook comes after the person does.
      const purchased = asked > 2 ? 2000 : 1000;
      return route.fulfill({
        json: {
          balance: purchased * 1000,
          balance_credits: purchased,
          lifetime_purchased: purchased,
          lifetime_used: 0,
        },
      });
    });
    await page.addInitScript(() => sessionStorage.setItem('kwami:purchased-before', '1000'));
    await open(page, 'settings', 'credits', '/?payment=success');

    await expect(page.getByText('Your energy is ready.', { exact: false })).toBeVisible(READY);
    await expect(page.locator('.sidebar').getByText('2,000', { exact: true })).toBeVisible();
    expect(new URL(page.url()).search).toBe('');
  });

  test('"Load More" adds to the history instead of replacing it', async ({ app: page }) => {
    await answer(page, '/credits/transactions**', (route) => {
      const offset = Number(new URL(route.request().url()).searchParams.get('offset') ?? 0);
      const transactions = Array.from({ length: offset ? 3 : 50 }, (_, i) => ({
        id: `t${offset + i}`,
        type: 'usage',
        amount: -1000,
        balance_after: 0,
        description: `Row ${offset + i}`,
        metadata: null,
        created_at: '2026-01-01T00:00:00Z',
      }));
      return route.fulfill({ json: { transactions, count: transactions.length } });
    });
    await open(page, 'settings', 'credits');

    await page.getByRole('button', { name: 'History', exact: true }).click();
    await page.getByRole('button', { name: 'Load More' }).click();
    await expect(page.getByText('Row 52', { exact: true })).toBeVisible();
    await expect(page.getByText('Row 0', { exact: true })).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'Load More' })).toHaveCount(0);
  });
});

test.describe('connections', () => {
  test('another kwami brings its own report settings', async ({ app: page }) => {
    const second = { id: '00000000-0000-4000-8000-0000000000b2', name: 'Second Kwami' };
    const phones: Record<string, string> = {
      [TEST_KWAMI.id]: '+34600000001',
      [second.id]: '+34600000002',
    };
    await stubKwamis(page, [TEST_KWAMI, second]);
    await answer(page, '/assistant/settings**', (route) => {
      const id = new URL(route.request().url()).searchParams.get('kwami_id') ?? '';
      return route.fulfill({
        json: { settings: { notify_to: phones[id], notify_channel: 'sms', reports_enabled: true } },
      });
    });
    await open(page, 'settings', 'communications');

    const number = page.locator('.sidebar input[type="tel"]').first();
    await expect(number).toHaveValue('+34600000001');
    await page.locator('.kwami-active-btn').click();
    await page
      .locator('.kwami-item', { hasText: second.name })
      .locator('.kwami-item-preview')
      .click();
    await expect(number).toHaveValue('+34600000002');
  });

  test('linking Google opens one tab, and the account shows on return', async ({ app: page }) => {
    const accounts: { email: string; needs_reconnect: boolean; missing_scopes: string[] }[] = [];
    await answer(page, '/google/status**', (route) =>
      route.fulfill({
        json: { configured: true, connected: !!accounts.length, email: null, accounts },
      }),
    );
    // A page of our own in place of Google's, so nothing leaves the machine.
    await answer(page, '/google/connect**', (route) =>
      route.fulfill({ json: { url: new URL('/favicon.ico?consent', page.url()).href } }),
    );
    await open(page, 'settings', 'communications');

    const popup = page.waitForEvent('popup');
    await page.getByRole('button', { name: 'Connect Google' }).click();
    const tab = await popup;
    await tab.waitForURL(/consent/);
    expect(await tab.evaluate(() => window.opener)).toBeNull();

    accounts.push({ email: 'ana@gmail.com', needs_reconnect: false, missing_scopes: [] });
    await tab.close();
    await expect(page.getByText('ana@gmail.com')).toBeVisible(READY);
  });
});

test('the info panel links out and names its build', async ({ app: page }) => {
  await open(page, 'settings', 'info');
  await expect(page.locator('.sidebar a.about-link').first()).toHaveAttribute(
    'href',
    'https://github.com/kwami-labs/kwami-app',
  );
  await expect(page.locator('.version-badge').first()).not.toBeEmpty();
});
