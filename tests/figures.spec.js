/* global FINNISH */
// The figures of the start page, with made-up answers of the applications. scripts/journeys.mjs tries the real ones.
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const APPS = ['workflows', 'cluster', 'quality', 'audit'];
const item = (key, value, path, more = {}) => ({ key, value, unit: 'count', attention: false, path, ...more });
const day = (days) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
const ALL = {
  workflows: { version: 1, items: [item('approvals.pending', 3, '/approvals', { attention: true }), item('runs.active', 1, '/runs?status=active'), item('runs.failed', 0, '/runs?status=failed')], keys: [{ key: 'apiKey', name: 'RAG Quality Studio 2027', expiresOn: day(12), path: '/settings?tab=keys' }] },
  cluster: { version: 1, items: [item('nodes.online', 0, '/nodes', { of: 2, attention: true }), item('jobs.open', 1234, '/jobs?status=queued,running'), item('jobs.failed', 0, '/jobs'), item('enrollments.waiting', 1, '/enrollment', { attention: true })], keys: [{ key: 'apiToken', name: 'far away', expiresOn: day(200), path: '/access' }] },
  quality: { version: 1, items: [item('runs.running', 0, '/#/runs'), item('quality.hit', 87.5, '/#/runs/1', { unit: 'percent' }), item('questions.regressed', 2, '/#/compare?baseline=a&candidate=b', { of: 12, attention: true }), item('verdict.failed', 1, '/#/runs?show=failed', { attention: true })] },
  audit: { version: 1, items: [item('risks.critical', 1, '/o/1/risks?severity=critical', { attention: true }), item('risks.open', 9, '/o/1/risks'), item('actions.overdue', 2, '/o/1/actions', { attention: true }), item('findings.new', 4, '/o/1/imports'), item('webhooks.failed', 1, '/o/1/settings/webhook', { attention: true })], keys: [] },
};
const CALM = Object.fromEntries(APPS.map((app) => [app, { version: 1, items: ALL[app].items.map((i) => ({ ...i, attention: false })) }]));

/** An installation whose applications answer with `answers`: an object, a status, or nothing for an old version without the headers. */
async function installation(page, answers, { backup = null, settings = {} } = {}) {
  const asked = [];
  await page.route('**/workbench.json', (route) => route.fulfill({ json: { language: 'en', example: false, signIn: 'shared', apps: APPS, links: {}, ...settings } }));
  await page.route('**/status/*', (route) => route.fulfill({ status: 204 }));
  await page.route('**/backup.json', (route) => route.fulfill(backup ? { json: { on: backup } } : { status: 204 }));
  await page.route('**/api/v1/summary', (route) => {
    const app = new URL(route.request().url()).hostname.split('.')[0];
    asked.push(app);
    const answer = answers[app];
    const headers = { 'access-control-allow-origin': 'http://workbench.localhost:8540', 'access-control-allow-credentials': 'true', vary: 'Origin' };
    if (answer === undefined) return route.fulfill({ status: 404, json: {} });
    return route.fulfill(typeof answer === 'number' ? { status: answer, headers, json: {} } : { headers, json: answer });
  });
  return asked;
}
const back = (page) => page.evaluate(() => window.dispatchEvent(new Event('focus')));

test.beforeEach(async ({ page }) => {
  page.problems = [];
  page.on('pageerror', (e) => page.problems.push(String(e)));
  // The policy of the page lets it ask the applications. A refusal would be told here.
  page.on('console', (m) => /Content.Security.Policy/i.test(m.text()) && page.problems.push(m.text()));
});
test.afterEach(({ page }) => expect(page.problems).toEqual([]));

for (const language of ['en', 'fi']) {
  test(`shows the figures, and the most urgent first, ${language}`, async ({ browser }, info) => {
    const context = await browser.newContext({ ...info.project.use, locale: language === 'fi' ? 'fi-FI' : 'en-GB' });
    const page = await context.newPage();
    await installation(page, ALL, { backup: day(-20) });
    await page.goto('http://workbench.localhost:8540/');
    const urgent = page.locator('#urgent li');
    await expect(urgent).toHaveCount(10);
    const what = await urgent.locator('.what').allTextContents();
    expect(what.slice(0, 3)).toEqual(language === 'fi' ? ['Kriittisiä riskejä', 'Myöhässä olevia korjauksia', 'Odottaa hyväksyntääsi'] : ['Critical risks', 'Corrections that are late', 'Approvals waiting for you']);
    expect(what.at(-2)).toContain('RAG Quality Studio 2027');
    expect(what.at(-1)).toBe(language === 'fi' ? 'Viimeisin varmuuskopio on vanha:' : 'The latest backup is old:');
    await expect(page.getByText('far away')).toHaveCount(0);
    await expect(urgent.first().getByRole('link')).toHaveAttribute('href', 'http://audit.workbench.localhost:8540/o/1/risks?severity=critical');
    await expect(page.locator('#now-keys')).toBeVisible();
    await expect(page.locator('#now-state')).toBeHidden();
    const quality = page.locator('.card[data-app=quality] .figures li');
    await expect(quality).toHaveCount(4);
    await expect(quality.nth(1).locator('.value')).toHaveText(language === 'fi' ? /^87,5\s%$/ : '87.5%');
    await expect(quality.nth(2).locator('.value')).toHaveText('2 / 12');
    await expect(quality.nth(3).getByRole('link')).toHaveAttribute('href', 'http://quality.workbench.localhost:8540/#/runs?show=failed');
    await expect(page.locator('.card[data-app=cluster] .figures li').nth(1).locator('.value')).toHaveText(language === 'fi' ? /^1\s234$/ : '1,234');
    await expect(page.locator('#now [data-t], .signed-out')).not.toHaveCount(0);
    expect(await page.evaluate(() => [...document.querySelectorAll('[data-t]')].map((e) => e.dataset.t).filter((key) => !FINNISH[key]))).toEqual([]);

    for (const colorScheme of ['light', 'dark']) {
      await page.emulateMedia({ colorScheme });
      const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze();
      expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
      const shot = await page.screenshot({ fullPage: true, ...(process.env.PICTURES ? { path: `${process.env.PICTURES}/figures-${language}-${colorScheme}-${info.project.name}.png` } : {}) });
      await info.attach(colorScheme, { body: shot, contentType: 'image/png' });
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await context.close();
  });
}

test('tells when nothing needs attention, and follows the language at once', async ({ page }) => {
  await installation(page, CALM);
  await page.goto('/');
  await expect(page.locator('#now-state')).toHaveText('Nothing needs attention right now.');
  await expect(page.locator('#urgent')).toBeHidden();
  await page.getByLabel('Language').selectOption('Suomi');
  await expect(page.locator('#now-state')).toHaveText('Mikään ei vaadi huomiota juuri nyt.');
  await expect(page.locator('.card[data-app=audit] .figures')).toContainText('Avoimia riskejä');
});

test('without a sign-in it has no figures, and they come when the person returns from signing in', async ({ page }) => {
  const answers = { workflows: 401, cluster: 401, quality: 401, audit: 401 };
  await installation(page, answers);
  await page.goto('/');
  await expect(page.locator('#now-state')).toContainText('sign in');
  await expect(page.locator('.signed-out').filter({ visible: true })).toHaveCount(4);
  await expect(page.locator('.figures li')).toHaveCount(0);
  answers.audit = ALL.audit;
  await back(page);
  await expect(page.locator('.card[data-app=audit] .figures li')).toHaveCount(5);
  await expect(page.locator('#now-state')).toContainText('not signed in to every application');
  await expect(page.locator('.signed-out').filter({ visible: true })).toHaveCount(3);
  // Signed out again: what was seen goes away.
  answers.audit = 401;
  await back(page);
  await expect(page.locator('.figures li')).toHaveCount(0);
});

test('a version without figures, a broken answer and an unknown figure leave the rest as it is', async ({ page }) => {
  await installation(page, {
    workflows: { version: 1, items: [item('approvals.pending', 1, '//elsewhere.example/'), item('something.new', 5, '/x'), item('runs.active', '7', '/runs'), item('runs.failed', 2, '/runs', { attention: true })], keys: [{ name: 'x', expiresOn: 'soon', path: '/settings' }] },
    cluster: { version: 2, items: ALL.cluster.items },
    quality: 500,
  }, { backup: day(0) });
  await page.goto('/');
  await expect(page.locator('.card[data-app=workflows] .figures li')).toHaveCount(1);
  await expect(page.locator('#urgent li')).toHaveCount(1);
  await expect(page.locator('.figures li')).toHaveCount(1);
  await expect(page.locator('.card .state[data-state=up]')).toHaveCount(4);
});

test('tells only an administrator about a missing backup, and nobody who tries the example', async ({ page }) => {
  const answers = { ...CALM };
  await installation(page, answers);
  await page.goto('/');
  await expect(page.locator('#now-state')).toBeVisible();
  await expect(page.locator('#urgent li')).toHaveCount(0);
  answers.audit = { ...CALM.audit, keys: [] };
  await back(page);
  await expect(page.locator('#urgent li')).toContainText('./workbench.sh backup');
  await page.unroute('**/workbench.json');
  await installation(page, answers, { settings: { example: true } });
  await page.reload();
  await expect(page.locator('#now-state')).toHaveText('Nothing needs attention right now.');
});

test('keeps the keyboard where it was when a figure changes, and asks an application once in a minute', async ({ page }) => {
  await page.clock.install();
  const answers = structuredClone(ALL);
  const asked = await installation(page, answers);
  await page.goto('/');
  const first = page.locator('.card[data-app=audit] .figures a').first();
  await first.focus();
  await page.clock.runFor(31_000);
  expect(asked.filter((a) => a === 'audit')).toHaveLength(1);
  answers.audit.items[0].value = 2;
  await page.clock.runFor(31_000);
  await expect(first.locator('.value')).toHaveText('2');
  await expect(first).toBeFocused();
  expect(asked.filter((a) => a === 'audit')).toHaveLength(2);
});
