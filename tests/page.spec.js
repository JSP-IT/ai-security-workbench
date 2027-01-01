/* global FINNISH */
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const NAMES = {
  en: ['AI Workflow Toolkit', 'Distributed AI Framework', 'RAG Quality Studio', 'Security Audit Toolkit', 'Document Privacy Studio', 'Local Redact Studio'],
  fi: ['Tekoälytyönkulut', 'Hajautettu tekoäly', 'RAG-laadunvarmistus', 'Tietoturvakatselmus', 'Document Privacy Studio', 'Local Redact Studio'],
};
const EXAMPLE = {
  language: 'en', organization: 'Example Company Ltd', example: true, signIn: 'separate', mock: true, password: 'a-password-for-tests',
  apps: ['workflows', 'cluster', 'quality', 'audit'],
  links: { assessment: '/o/1/assessments/2', imports: '/o/1/imports', workflow: '/workflows/3', approvals: '/approvals', jobs: '/jobs', quality: '/#/runs/4', weekly: '/workflows/5' },
  people: [{ level: 'viewer', email: 'viewer@example.com' }, { level: 'auditor', email: 'auditor@example.com' }, { level: 'operator', email: 'user@example.com' }],
};
/** Makes the page believe in an installation, without starting it. */
async function installation(page, settings = {}, down = []) {
  await page.route('**/workbench.json', (route) => route.fulfill({ json: { ...EXAMPLE, ...settings } }));
  await page.route('**/status/*', (route) => route.fulfill({ status: down.some((a) => route.request().url().endsWith(a)) ? 503 : 204 }));
  await page.route('**/backup.json', (route) => route.fulfill({ status: 204 }));
  // The figures have tests of their own (figures.spec.js).
  await page.route('**/api/v1/summary', (route) => route.fulfill({ json: { version: 1, items: [] }, headers: { 'access-control-allow-origin': 'http://workbench.localhost:8540', 'access-control-allow-credentials': 'true' } }));
}
const cookie = async (context) => {
  const found = (await context.cookies()).find((c) => c.name === 'workbench_preferences');
  return found && { ...Object.fromEntries(new URLSearchParams(decodeURIComponent(found.value))), at: found.domain, sameSite: found.sameSite, httpOnly: found.httpOnly };
};

test.beforeEach(async ({ page }) => {
  page.problems = [];
  page.on('console', (m) => {
    // The browser itself writes an error for each application that is down. That is what some tests are about.
    if (m.type() === 'error' && !/503/.test(m.text())) page.problems.push(m.text());
  });
  page.on('pageerror', (e) => page.problems.push(String(e)));
  page.on('request', (r) => {
    // Only the applications of this workbench are asked, and only for their figures.
    if (/^http:\/\/(workflows|cluster|quality|audit)\.workbench\.localhost:8540\/api\/v1\/summary$/.test(r.url()) && r.method() === 'GET') return;
    if (new URL(r.url()).origin !== 'http://workbench.localhost:8540') page.problems.push(`a request to ${r.url()}`);
  });
});
test.afterEach(({ page }) => expect(page.problems).toEqual([]));

for (const language of ['en', 'fi']) {
  test.describe(language, () => {
    test.use({ locale: language === 'fi' ? 'fi-FI' : 'en-GB' });

    test('has all six applications side by side', async ({ page }) => {
      await installation(page);
      await page.goto('/');
      await expect(page.locator('html')).toHaveAttribute('lang', language);
      const cards = page.locator('.card');
      await expect(cards.getByRole('heading')).toHaveText(NAMES[language]);
      await expect(cards.locator('.state[data-state=up]')).toHaveText(Array(4).fill(language === 'fi' ? 'Käynnissä' : 'Running'));
      for (const [i, repository] of [[4, 'document-privacy-studio'], [5, 'local-redact-studio']]) {
        await expect(cards.nth(i).locator('.state')).toContainText(language === 'fi' ? 'omalle tietokoneelle' : 'your own computer');
        await expect(cards.nth(i).locator('.state')).toContainText('Linux');
        await expect(cards.nth(i).getByRole('link', { name: `${language === 'fi' ? 'Lataa' : 'Download'} ${NAMES[language][i]}` })).toHaveAttribute('href', `https://github.com/JSP-IT/${repository}/releases/latest`);
        await expect(cards.nth(i).getByRole('link', { name: language === 'fi' ? 'Ennen jakamista' : 'Before you share' })).toHaveAttribute('href', `https://github.com/JSP-IT/${repository}/blob/main/docs/${language === 'fi' ? 'fi/' : ''}safe-sharing.md`);
      }
      const sizes = await cards.evaluateAll((all) => all.map((c) => Math.round(c.getBoundingClientRect().width)));
      expect(new Set(sizes).size).toBe(1);
      const drawing = page.locator('.drawing svg').filter({ visible: true });
      for (const name of NAMES[language]) await expect(drawing.getByText(name, { exact: true })).toBeVisible();
    });

    for (const theme of ['light', 'dark']) {
      test(`has no accessibility problems, ${theme}`, async ({ page }, info) => {
        await page.emulateMedia({ colorScheme: theme });
        await installation(page, {}, ['quality']);
        await page.goto('/');
        await expect(page.locator('.state[data-state=down]')).toHaveCount(1);
        const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze();
        expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
        await info.attach('page', { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
      });
    }
  });
}

test('has a Finnish text for every English one', async ({ page }) => {
  await installation(page);
  await page.goto('/');
  const missing = await page.evaluate(() => [...document.querySelectorAll('[data-t]')].map((e) => e.dataset.t).filter((key) => !FINNISH[key]));
  expect(missing).toEqual([]);
});

test('makes the cookie of the choices from the language of the browser, and changes it', async ({ page, context }) => {
  await installation(page);
  await page.goto('/');
  expect(await cookie(context)).toEqual({ language: 'en', theme: 'system', domain: 'workbench.localhost', at: '.workbench.localhost', sameSite: 'Lax', httpOnly: false });
  await page.getByLabel('Language').selectOption('Suomi');
  await page.getByLabel('Ulkoasu').selectOption('Tumma');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page).toHaveTitle('Tekoäly- ja tietoturvatyöpöytä');
  expect(await cookie(context)).toMatchObject({ language: 'fi', theme: 'dark' });
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', 'fi');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test('follows a choice made in an application, and ignores what it does not know', async ({ page, context }) => {
  await installation(page);
  await page.goto('/');
  const set = (value) => context.addCookies([{ name: 'workbench_preferences', value, domain: '.workbench.localhost', path: '/', sameSite: 'Lax' }]);
  await set('language=fi&theme=dark&domain=workbench.localhost');
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.locator('html')).toHaveAttribute('lang', 'fi');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Kuusi työkalua');
  await set('language=xx&theme=pink&domain=workbench.localhost');
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  expect(await cookie(context)).toMatchObject({ language: 'fi', theme: 'dark' });
});

test('tells what is down and what is left out, and the others go on', async ({ page }) => {
  await installation(page, { apps: ['workflows', 'audit', 'quality'] }, ['quality']);
  await page.goto('/');
  const card = (app) => page.locator(`[data-app=${app}]`).first();
  await expect(card('workflows').locator('.state')).toHaveText('Running');
  await expect(card('quality').locator('.state')).toHaveText('Does not answer right now');
  await expect(card('cluster').locator('.state')).toHaveText('Not in this installation');
  await expect(card('cluster').locator('[data-open]')).toBeHidden();
  await expect(card('workflows').locator('[data-open]')).toHaveAttribute('href', 'http://workflows.workbench.localhost:8540/');
});

test('goes through the sign-in when it is shared, and tells the example people', async ({ page }) => {
  await installation(page, { signIn: 'shared' });
  await page.goto('/');
  await expect(page.locator('[data-open=audit]')).toHaveAttribute('href', 'http://audit.workbench.localhost:8540/auth/oidc/login?next=%2F');
  await expect(page.locator('[data-go=quality]')).toHaveAttribute('href', `http://quality.workbench.localhost:8540/auth/oidc/login?next=${encodeURIComponent('/#/runs/4')}`);
  await expect(page.locator('[data-level=operator]')).toContainText('user@example.com');
  await expect(page.locator('[data-level=operator]')).toContainText('a-password-for-tests');
  await expect(page.locator('[data-level=admin]')).toContainText('./workbench.sh sign-in');
});

test('without the example it tells no sign-ins', async ({ page }) => {
  await installation(page, { example: false, people: undefined, password: undefined, links: {} });
  await page.goto('/');
  await expect(page.locator('#example')).toBeHidden();
  await expect(page.getByText('@example.com')).toHaveCount(0);
});

test('localhost leads to the address with a name, and no other name is answered', async ({ page, request }) => {
  await installation(page);
  await page.goto('http://workbench.localhost:8540/');
  const answer = await request.get('http://localhost:8540/', { maxRedirects: 0 });
  expect(answer.status()).toBe(302);
  expect(answer.headers().location).toBe('http://workbench.localhost:8540/');
  expect((await request.get('http://127.0.0.1:8540/', { headers: { host: 'other.example' } })).status()).toBe(421);
});
