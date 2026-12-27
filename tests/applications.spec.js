// The applications of a running workbench in the browser: they follow the choices of the start page and each other.
import { expect, test } from '@playwright/test';
import { address, apps, env, home, shared } from './lib.mjs';

const NAMES = { workflows: 'Tekoälytyönkulut', cluster: 'Hajautettu tekoäly', quality: 'RAG-laadunvarmistus', audit: 'Tietoturvakatselmus' };
const html = (page) => page.locator('html');

test.describe('the choices', () => {
  test.use({ locale: 'en-GB', colorScheme: 'light' });

  test('language and appearance of the start page are in every application, also after signing in', async ({ page }) => {
    test.skip(shared, 'the sign-in form of each application is only used with separate sign-ins');
    await page.goto(home);
    await expect(html(page)).toHaveAttribute('lang', 'en');
    await page.getByLabel('Language').selectOption('fi');
    await page.getByLabel('Ulkoasu').selectOption('dark');
    for (const app of apps) {
      await page.goto(address(app));
      await expect(page.getByText(NAMES[app]).first()).toBeVisible();
      await page.getByLabel(/^Sähköposti/).fill('viewer@example.com');
      await page.getByLabel(/^Salasana/).fill(env.WB_EXAMPLE_PASSWORD);
      await page.getByRole('button', { name: /^Kirjaudu( sisään)?$/ }).click();
      await expect(page.getByLabel(/^Salasana/)).toBeHidden();
      await page.reload();
      await expect(html(page), app).toHaveAttribute('lang', 'fi');
      await expect(html(page), app).toHaveAttribute('data-theme', 'dark');
    }
  });

  test('a language chosen in one application is in the others and on the start page', async ({ page }) => {
    test.skip(shared, 'the sign-in form of each application is only used with separate sign-ins');
    await page.goto(home);
    await page.goto(address('cluster'));
    await page.getByRole('button', { name: 'Suomi' }).click();
    await expect(html(page)).toHaveAttribute('lang', 'fi');
    for (const url of [home, ...apps.map(address)]) {
      await page.goto(url);
      await expect(html(page), url).toHaveAttribute('lang', 'fi');
    }
  });
});

test.describe('one sign-in', () => {
  test.skip(!shared, 'this installation has separate sign-ins');
  test.use({ locale: 'fi-FI' });
  const ONLY_FOR_PEOPLE = { workflows: '/api/v1/workflows', cluster: '/api/v1/nodes', quality: '/api/v1/datasets', audit: '/api/v1/me' };
  const status = async (context, app) => (await context.request.get(address(app) + ONLY_FOR_PEOPLE[app])).status();

  for (const last of apps) {
    test(`opens every application, and signing out of ${last} ends all`, async ({ page, context }) => {
      await page.goto(home);
      await page.getByLabel('Ulkoasu').selectOption('dark');
      for (const [i, app] of apps.entries()) {
        expect(await status(context, app), app).toBe(401);
        await page.goto(home);
        const popup = context.waitForEvent('page', { timeout: 3000 }).catch(() => null);
        await page.locator(`[data-open="${app}"]`).click();
        const tab = (await popup) ?? page;
        if (i === 0) {
          await expect(html(tab)).toHaveAttribute('lang', 'fi');
          await tab.locator('input[name=username]').fill('viewer@example.com');
          await tab.locator('input[type=password]').fill(env.WB_EXAMPLE_PASSWORD);
          await tab.getByRole('button', { name: 'Kirjaudu', exact: true }).click();
        }
        await expect(tab, 'no second question').toHaveURL(new RegExp(`^${address(app)}/(?!auth/)`));
        await expect(tab.getByText('Leena').first()).toBeVisible();
        await expect(html(tab), app).toHaveAttribute('lang', 'fi');
        await expect(html(tab), app).toHaveAttribute('data-theme', 'dark');
        expect(await status(context, app), app).toBe(200);
      }
      await page.goto(address(last));
      const out = page.getByRole('button', { name: 'Kirjaudu ulos' }).or(page.getByRole('menuitem', { name: 'Kirjaudu ulos' }));
      if (!(await out.first().isVisible().catch(() => false))) await page.getByText('Leena').first().click();
      // The application ends its own session, and then the browser goes through Keycloak back to the application.
      const ended = page.waitForResponse((r) => r.url().includes('/protocol/openid-connect/logout'));
      await out.first().click();
      expect(await (await ended).headerValue('location')).toBe(`${address(last)}/`);
      await page.waitForLoadState('networkidle');
      for (const app of apps) await expect.poll(() => status(context, app), { message: app }).toBe(401);
      // The session of Keycloak has ended too: the next link asks for the password.
      await page.goto(home);
      await page.goto(`${address(last)}/auth/oidc/login?next=/`);
      await expect(page.locator('input[type=password]')).toBeVisible();
    });
  }
});
