/* global document, scrollX, scrollY */
// Takes the pictures of docs/screenshots from a running workbench with the example, in the language of the example:
//   ./workbench.sh start --language fi --sign-in separate
//   node scripts/screenshots.mjs docs/screenshots/fi
// It approves the waiting proposals and makes one of them a risk, as in the example, so it needs a new installation. The
// texts of the model are shown as they came. English goes to docs/screenshots and Finnish to docs/screenshots/fi.
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import { EXAMPLE_PEOPLE, settings } from '../setup/names.mjs';

const out = process.argv[2];
if (!out) throw new Error('Give the folder for the pictures');
mkdirSync(out, { recursive: true });
const file = process.env.WB_ENV_FILE ?? new URL('../.env', import.meta.url);
const env = Object.fromEntries(readFileSync(file, 'utf8').split('\n').map((line) => /^(WB_\w+)='(.*)'$/.exec(line)).filter(Boolean).map((m) => [m[1], m[2]]));
const s = settings({ ...env, WB_URL_SCHEME: 'http', WB_URL_PORT: ':8540' });
if (s.shared) throw new Error('The pictures are taken with separate sign-ins: --sign-in separate');
const RISK = { en: 'Remote access lacks two-step sign-in', fi: 'Etäyhteydestä puuttuu kaksivaiheinen kirjautuminen' }[s.language];

const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || undefined });

/** A browser of one person, who has chosen the light appearance and the language on the start page. */
async function person(level) {
  const context = await browser.newContext({ locale: s.language === 'fi' ? 'fi-FI' : 'en-GB', timezoneId: 'Europe/Helsinki', viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, colorScheme: 'light' });
  const page = await context.newPage();
  const who = level === 'admin' ? s.admin : { email: EXAMPLE_PEOPLE[level].email, password: s.examplePassword };
  const settle = async () => {
    await page.waitForLoadState('networkidle').catch(() => {});
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(800);
  };
  const go = async (address) => {
    await page.goto(address);
    await settle();
  };
  const signIn = async (app) => {
    await go(s.url(app));
    const password = page.locator('input[type=password]');
    await page.getByLabel(/^(Sähköposti|Email)/).first().fill(who.email);
    await password.first().fill(who.password);
    await page.getByRole('button', { name: /^(Kirjaudu( sisään)?|Sign in|Log in)$/ }).first().click();
    await password.first().waitFor({ state: 'hidden' });
    await settle();
  };
  const picture = async (name, options = {}, of = page) => {
    await page.mouse.move(0, 0);
    await page.evaluate(() => document.activeElement?.blur());
    await of.screenshot({ path: join(out, `${name}.png`), animations: 'disabled', caret: 'hide', ...options });
    console.log(name);
  };
  await go(s.url(''));
  await page.locator('#language').selectOption(s.language);
  await page.locator('[data-app=workflows] .state:not([data-state=checking])').waitFor();
  return { page, go, signIn, settle, picture };
}
const button = (page, name) => page.getByRole('button', { name });
/** The place of an element on the whole page, with some room around it. */
const around = (element, room) => element.evaluate((node, r) => {
  const box = node.getBoundingClientRect();
  return { x: box.x + scrollX - r, y: box.y + scrollY - r, width: box.width + 2 * r, height: box.height + 2 * r };
}, room);

const user = await person('operator');
const links = await user.page.locator('a[data-go]').evaluateAll((all) => Object.fromEntries(all.map((a) => [a.dataset.go, a.href])));
// The start page shows the figures of the applications where the person is signed in.
for (const app of ['workflows', 'cluster', 'quality', 'audit']) await user.signIn(app);
// A real language model on a computer without a graphics card takes minutes for the proposals of the example.
for (const end = Date.now() + 15 * 60_000; ;) {
  await user.go(links.approvals);
  if (await user.page.locator('main a[href^="/approvals/"]').count()) break;
  if (Date.now() > end) throw new Error('No approval is waiting: has the workflow of the example run?');
  await user.page.waitForTimeout(5000);
}
await user.go(s.url(''));
await user.page.locator('.card[data-app=audit] .figures a').first().waitFor();
// Without the part that shows the sign-ins of the example.
await user.page.setViewportSize({ width: 1440, height: 1500 });
const next = await user.page.locator('#together-title').boundingBox();
await user.picture('start-page', { clip: { x: 0, y: 0, width: 1440, height: Math.round(next.y) - 24 } });
await user.picture('connections', { clip: await around(user.page.locator('section[aria-labelledby=together-title]'), 32), fullPage: true });
await user.page.setViewportSize({ width: 1440, height: 900 });

await user.go(links.approvals);
await user.page.locator('main a[href^="/approvals/"]').first().click();
// The first proposal as a whole: what the assessment says, what the model proposes and how a person decides.
await user.page.setViewportSize({ width: 1440, height: 1700 });
await user.settle();
const proposal = await user.page.locator('.approval-item').first().boundingBox();
await user.picture('approval', { clip: { x: 0, y: 0, width: 1440, height: Math.min(1700, Math.round(proposal.y + proposal.height) + 24) } });
await user.page.setViewportSize({ width: 1440, height: 900 });
const run = await user.page.locator('main a[href^="/runs/"]').first().getAttribute('href');
// A person decides on each proposal by itself.
for (const item of await user.page.locator('.approval-item').all()) await item.getByRole('button', { name: /^(Hyväksy|Approve)$/ }).click();
await button(user.page, /^(Tallenna päätökset|Save the decisions)$/).click();
await user.settle();
await user.go(s.url('workflows') + run);
await user.page.locator('main').getByText(/^(Käynnissä|Running)$/).first().waitFor({ state: 'detached', timeout: 60000 });
// While the run was going the drawing followed it. Opened again, it begins from the first step.
await user.go(s.url('workflows') + run);
// The step where a person decides, with what was approved.
const step = user.page.locator('main select').filter({ hasText: /Ihminen päättää|A person decides/ });
await step.selectOption({ label: (await step.locator('option').allInnerTexts()).find((name) => /Ihminen päättää|A person decides/.test(name)) });
// Move the drawing so that the chosen step shows.
const drawing = await user.page.locator('.react-flow__pane').boundingBox();
const node = await user.page.locator('.react-flow__node').filter({ hasText: /Ihminen päättää|A person decides/ }).boundingBox();
for (let left = node.x - drawing.x - drawing.width * 0.55; left > 1; left -= 400) {
  const from = { x: drawing.x + drawing.width - 60, y: drawing.y + 40 };
  await user.page.mouse.move(from.x, from.y);
  await user.page.mouse.down();
  await user.page.mouse.move(from.x - Math.min(left, 400), from.y, { steps: 10 });
  await user.page.mouse.up();
}
await user.settle();
await user.picture('workflow-run');

// High enough for the results below the baseline and the criteria.
await user.page.setViewportSize({ width: 1440, height: 1400 });
await user.go(links.quality);
await user.picture('search-quality');
await user.page.setViewportSize({ width: 1440, height: 900 });

const auditor = await person('auditor');
await auditor.signIn('audit');
await auditor.go(links.assessment);
await auditor.picture('assessment');
const { page } = auditor;
for (let i = 0; i < 30; i++) {
  await auditor.go(links.imports);
  const first = page.locator('main table a[href*="/imports/"]').first();
  if (await first.count()) {
    await first.click();
    await auditor.settle();
    break;
  }
  await page.waitForTimeout(1000);
}
await auditor.picture('findings');
await page.getByRole('row').filter({ hasText: RISK }).getByRole('button', { name: /^(Tee riski|Create a risk)/ }).click();
await button(page.getByRole('dialog'), /^(Luo|Create)$/).click();
await page.getByRole('dialog').waitFor({ state: 'hidden' });
await page.locator('nav, aside').getByRole('link', { name: /^(Riskit|Risks)$/ }).first().click();
await auditor.settle();
await page.locator('main').getByRole('link', { name: RISK }).first().click();
await auditor.settle();
// The message that the risk was recorded goes away by itself.
await page.waitForTimeout(6000);
await auditor.picture('risk');

const admin = await person('admin');
await admin.signIn('cluster');
await admin.go(`${s.url('cluster')}/jobs`);
await admin.page.getByRole('link', { name: /inference\.batch/ }).first().click();
await admin.settle();
await admin.picture('cluster-job');
await browser.close();
