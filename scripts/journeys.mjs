/* global document */
// The journeys of scripts/journeys.sh, which finds the library that drives the browser. See its --help.
//
// Each journey is one person's task that goes through several applications. It uses the same links and buttons as people
// do and checks what they would see: the right page, the right record and no second question about the sign-in. The texts
// are looked up in Finnish and in English, so the journeys work in both.
import { readFileSync } from 'node:fs';
import { mkdir, mkdtemp, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { names } from '../example/texts.mjs';
import { ADMIN_NAME, EXAMPLE_PEOPLE, settings } from '../setup/names.mjs';
import { layoutProblems } from './layout.mjs';

const chosen = [];
let modules = process.cwd();
let pictures = null;
let write = false;
let headed = false;
let list = false;
const args = process.argv.slice(2);
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--modules') modules = args[++i];
  else if (args[i] === '--pictures') pictures = args[++i] ?? stop('--pictures needs a folder');
  else if (args[i] === '--write') write = true;
  else if (args[i] === '--headed') headed = true;
  else if (args[i] === '--list') list = true;
  else if (args[i].startsWith('-')) stop(`Unknown option: ${args[i]}`);
  else chosen.push(args[i]);
}

function stop(message) {
  console.error(message);
  process.exit(2);
}

// ---- The workbench, from its settings file. Nothing of it is ever printed.

const s = (() => {
  const file = process.env.WB_ENV_FILE ?? new URL('../.env', import.meta.url);
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    return stop('There is no workbench here yet. Start it first: ./workbench.sh start');
  }
  const env = Object.fromEntries(text.split('\n').map((line) => /^(WB_\w+)='(.*)'$/.exec(line)).filter(Boolean).map((m) => [m[1], m[2]]));
  const local = (env.WB_DOMAIN ?? '').endsWith('.localhost');
  return settings({ ...env, WB_URL_SCHEME: local ? 'http' : 'https', WB_URL_PORT: local ? ':8540' : '' });
})();
const home = s.url('');
const APP_NAMES = {
  en: { workflows: 'AI Workflow Toolkit', cluster: 'Distributed AI Framework', quality: 'RAG Quality Studio', audit: 'Security Audit Toolkit' },
  fi: { workflows: 'Tekoälytyönkulut', cluster: 'Hajautettu tekoäly', quality: 'RAG-laadunvarmistus', audit: 'Tietoturvakatselmus' },
};
const people = {
  ...(s.example ? Object.fromEntries(Object.entries({ reader: 'viewer', auditor: 'auditor', user: 'operator' }).map(([role, level]) => [role, { name: EXAMPLE_PEOPLE[level].first, email: EXAMPLE_PEOPLE[level].email, password: s.examplePassword }])) : {}),
  administrator: { name: ADMIN_NAME.first, email: s.admin.email, password: s.admin.password },
};
const LEVELS = ['reader', 'auditor', 'user', 'administrator'];

class Failure extends Error {}
/** `files`: pictures that were taken where the faults were. Without them each open page is taken. */
function check(ok, message, files) {
  if (!ok) throw Object.assign(new Failure([message].flat().join('\n')), files?.length ? { files } : {});
}
/** The password field of a sign-in form, and not of a form where a person changes the password. */
const PASSWORD = 'form:not(:has([autocomplete=new-password])) input[type=password]';
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
/** A name of its own for what a journey makes. */
const mark = () => `Journey ${Date.now().toString(36)}`;

// ---- One person's browser

class Person {
  constructor(context, page, journey, who) {
    Object.assign(this, { context, page, journey, who, problems: [] });
    page.on('dialog', (dialog) => dialog.accept());
    this.watch(page);
  }

  /** What breaks in the page or in the server, even if the person did not see it. */
  watch(page) {
    page.on('pageerror', (e) => this.problems.push(`${new URL(page.url()).host}: ${String(e).split('\n')[0]}`));
    page.on('response', (r) => {
      if (r.status() >= 500 && !r.url().includes('/status/')) this.problems.push(`${r.url().split('?')[0]} answered ${r.status()}`);
    });
  }

  /** The page has loaded and drawn what it has to show. */
  async settle(page = this.page) {
    await page.waitForLoadState('load');
    let before = '';
    for (let i = 0; i < 40; i++) {
      const now = await page.evaluate(() => {
        const text = (document.querySelector('main') ?? document.body)?.innerText.trim() ?? '';
        return /^(Ladataan|Loading)/m.test(text) || text.length < 12 ? '' : `${document.documentElement.lang}${text}`;
      }).catch(() => '');
      if (now && now === before) return;
      before = now;
      await page.waitForTimeout(150);
    }
  }

  async start() {
    await this.page.goto(home);
    await this.see(this.page.locator('[data-app=workflows] .state:not([data-state=checking])'), 'the state of the applications');
  }

  /** Clicks a link and follows it, also to another tab. */
  async follow(link) {
    const tab = this.context.waitForEvent('page', { timeout: 1500 }).catch(() => null);
    await link.click();
    const opened = await tab;
    if (opened) {
      this.watch(opened);
      this.page = opened;
    }
    await this.settle();
  }

  /** The sign-in form of Keycloak or of an application, when it is there. */
  async signInHere() {
    const { page, who } = this;
    const password = page.locator(PASSWORD);
    if (!(await password.count())) return false;
    await page.locator('#username').or(page.getByLabel(/^(Sähköposti|Email)/)).first().fill(who.email);
    await password.first().fill(who.password);
    await page.locator('#kc-login').or(page.getByRole('button', { name: /^(Kirjaudu( sisään)?|Sign in|Log in)$/ })).first().click();
    await password.first().waitFor({ state: 'hidden', timeout: 20_000 }).catch(() => {
      throw new Failure(`${who.email} could not sign in (has the password been changed?)`);
    });
    await this.settle();
    return true;
  }

  /** Opens a page of an application by its address, through the shared sign-in when there is one. */
  async open(app, path = '/', page = this.page) {
    await page.goto(s.shared ? `${s.url(app)}/auth/oidc/login?next=${encodeURIComponent(path)}` : s.url(app) + path);
    await this.settle(page);
    await this.arrived(app, page);
  }

  /** The page is the application's own: no error page and no sign-in form. */
  async arrived(app, page = this.page) {
    const at = new URL(page.url());
    check(at.origin === s.url(app), `Expected a page of ${s.url(app)}, got ${at.origin}${at.pathname}`);
    check(!at.pathname.startsWith('/auth/') && !(await page.locator(PASSWORD).count()), `${at.origin}${at.pathname} asks to sign in`);
    const text = (await page.locator('body').innerText()).trim();
    check(text.length > 40, `${at.href} is empty`);
  }

  async see(locator, what, timeout = 15_000) {
    await locator.first().waitFor({ state: 'visible', timeout }).catch(() => {
      throw new Failure(`Did not find ${what} on ${locator.page().url()}`);
    });
    return locator.first();
  }

  button(name, within = this.page) {
    return within.getByRole('button', { name });
  }

  /** A link of the application's own menu, as people move inside it. */
  async menu(name) {
    await this.page.locator('header, nav, aside').getByRole('link', { name }).first().click();
    await this.settle();
  }

  async step(text) {
    this.journey.steps.push(text);
    if (pictures && chosenFolder) await this.picture(`${this.journey.name}-${this.journey.steps.length}`);
  }

  async picture(name, page = this.page) {
    pictures ??= await mkdtemp(join(tmpdir(), 'workbench-journeys-'));
    const file = join(pictures, `${name}.png`);
    await page.screenshot({ path: file }).catch(() => {});
    return file;
  }

  note(text) {
    this.journey.notes.push(text);
  }
}

/** The pages of an application's menu and, from each list, the first record of each kind. */
async function* pagesOf(person, app, page) {
  const origin = s.url(app);
  await person.open(app, '/', page);
  const links = (selector) => page.locator(selector).evaluateAll((all) => all.map((a) => a.href)).then((all) =>
    all.filter((h) => h.startsWith(`${origin}/`) && !/\/auth\/|\/api\/|#(?!\/)/.test(h)).map((h) => h.split('?')[0]));
  // The same page of another record has the same kind.
  const kind = (h) => h.replace(/[0-9a-f]{8}-[0-9a-f-]{27}|[\w.]+\/\d+\.\d+\.\d+$/g, ':id').replace(/\/$/, '');
  const known = new Set();
  const fresh = (all) => all.filter((h) => !known.has(kind(h)) && known.add(kind(h)));
  const menu = fresh(await links('header a[href], nav a[href], aside a[href]'));
  check(menu.length > 2, `${app} shows no menu`);
  for (const href of menu) {
    await page.goto(href);
    await person.settle(page);
    yield { href, path: href.slice(origin.length) };
    for (const record of fresh((await links('main a[href]')).filter((h) => h.startsWith(href.replace(/\/$/, '') + '/')))) {
      await page.goto(record);
      await person.settle(page);
      yield { href: record, path: record.slice(origin.length) };
    }
  }
}

const shorter = (path) => path.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, '…');
/** Several pages at a time, each in a tab of its own. */
async function together(person, count, queue, work) {
  await Promise.all(Array.from({ length: count }, async () => {
    const page = await person.context.newPage();
    person.watch(page);
    while (queue.length) await work(page, queue.shift());
    await page.close();
  }));
}

/** Where the applications keep the language, and how a person changes it there. */
const SWITCH = {
  workflows: { change: (page, l) => page.locator(`button[lang=${l}]`).first().click() },
  cluster: { path: '/profile', change: (page, l) => page.getByRole('button', { name: l === 'fi' ? 'Suomi' : 'English', exact: true }).click() },
  quality: { change: (page, l) => page.locator('select#language').selectOption(l) },
  audit: {
    path: '/account',
    async change(page, l) {
      await page.getByLabel(/^(Kieli|Language)/).selectOption(l);
      await page.getByRole('button', { name: /^(Tallenna|Save)$/ }).first().click();
    },
  },
};

// Texts on buttons that change something.
const CHANGES = new RegExp(`^(${[
  'Uusi|Lisää|Luo|Poista|Muokkaa|Tallenna|Tuo|Lähetä|Aja|Käynnistä|Hyväksy|Hylkää|Mitätöi|Ohita|Tee|Merkitse|Käytä|Rekisteröi|Julkaise|Aseta|Arkistoi|Kirjaa|Liitä|Lataa esittely',
  'New|Add|Create|Delete|Remove|Edit|Save|Import|Upload|Send|Run|Start|Approve|Reject|Revoke|Dismiss|Mark|Complete|Use|Register|Publish|Set|Archive|Link|Load',
].join('|')})(?![\\p{L}])`, 'u');
const REFUSED = /ei käyttöoikeutta|käyttäjätasosi ei riitä|roolisi ei salli|tai et saa nähdä|not allowed|your level does not|your role does not|or you may not see/i;

const journeys = {
  access: {
    each: LEVELS,
    async run({ person }) {
      for (const app of s.apps) {
        await person.start();
        await person.follow(person.page.locator(`[data-open=${app}]`));
        await person.arrived(app);
        // With separate sign-ins the first administrator of an application may have another name.
        const name = person.role === 'administrator' && !s.shared ? /Yrjö|Administrator|Ylläpitäjä|@/ : person.who.name;
        await person.see(person.page.getByText(name).filter({ visible: true }), `the name ${person.who.name}`);
        if (person.page !== person.context.pages()[0]) await person.page.close();
        [person.page] = person.context.pages();
      }
      await person.step(`Opened from the start page, signed in: ${s.apps.join(', ')}`);
    },
  },

  roles: {
    who: ['reader', 'auditor'],
    async run({ reader, auditor }) {
      // A person's own settings are theirs to change. Making assessments is the work of an auditor.
      const own = /account|profile|settings/;
      const wrong = [];
      const look = async (person, app, page, path) => {
        // A link to a record, or a step in the history of a run, may have a name that begins with the same word.
        const buttons = await page.locator('main').locator('button, a[href]').filter({ visible: true }).evaluateAll((all) => all.filter((b) => !b.matches(':disabled') && !b.closest('li:has(time)') && (b.matches('button') || /new\b/.test(b.href))).map((b) => (b.getAttribute('aria-label') || b.innerText).trim()));
        for (const name of buttons.filter((b) => CHANGES.test(b))) wrong.push(`the ${person.role} sees "${name}" on ${app} ${shorter(path)}`);
      };
      let count = 0;
      for (const person of [reader, auditor]) {
        await together(person, 2, s.apps.filter((a) => person === reader || a !== 'audit'), async (page, app) => {
          for await (const { path } of pagesOf(person, app, page)) {
            if (own.test(path)) continue;
            count++;
            await look(person, app, page, path);
          }
        });
      }
      await reader.step(`${count} pages have no buttons that change things`);

      const org = s.apps.includes('audit') && (await reader.open('audit'), new URL(reader.page.url()).pathname.split('/').slice(0, 3).join('/'));
      const closed = [
        [reader, 'cluster', '/jobs/new'], [reader, 'cluster', '/enrollment'], [reader, 'cluster', '/access'], [reader, 'cluster', '/audit'],
        [auditor, 'cluster', '/jobs/new'], [auditor, 'cluster', '/enrollment'],
        [reader, 'quality', '/#/runs/new'], [reader, 'quality', '/#/endpoints/new'], [reader, 'quality', '/#/people'], [reader, 'quality', '/#/audit'],
        [auditor, 'quality', '/#/runs/new'], [auditor, 'quality', '/#/endpoints/new'],
        [reader, 'audit', `${org}/imports/new`], [reader, 'audit', `${org}/settings`], [reader, 'audit', '/platform'], [auditor, 'audit', '/platform'],
      ].filter(([, app]) => s.apps.includes(app));
      for (const [person, app, path] of closed) {
        await person.open(app, path);
        const led = person.page.url() !== s.url(app) + path;
        if (!led && !REFUSED.test(await person.page.locator('main').innerText())) {
          wrong.push(`${app} ${shorter(path)} opens for the ${person.role}`);
          person.shown = [...(person.shown ?? []), await person.picture(`roles-failed-${person.role}-${app}${path.split('/').at(-1)}`)];
        }
      }
      const files = [...(reader.shown ?? []), ...(auditor.shown ?? [])];
      check(!wrong.length, wrong.join('; '), files);
      await reader.step(`${closed.length} direct addresses stay closed`);

      const logs = {
        workflows: async () => {
          await auditor.open('workflows', '/settings');
          await auditor.button(/^(Tapahtumaloki|Audit log)$/).click();
        },
        cluster: () => auditor.open('cluster', '/').then(() => auditor.menu(/^(Tapahtumaloki|Audit log)$/)),
        quality: () => auditor.open('quality', '/').then(() => auditor.menu(/^(Tapahtumaloki|Audit log)$/)),
        audit: async () => {
          await auditor.open('audit', '/');
          await auditor.menu(/^(Asetukset|Settings)$/);
          await auditor.page.locator('main').getByRole('link', { name: /^(Loki|Audit log)$/ }).click();
        },
      };
      for (const app of s.apps) {
        await logs[app]();
        await auditor.see(auditor.page.locator('main').locator('tbody tr, li, time').filter({ hasText: /\d/ }), `a row in the log of ${app}`);
      }
      await auditor.step(`The auditor reads the logs of ${s.apps.join(', ')}`);
    },
  },

  widths: {
    who: ['administrator'],
    async run({ administrator: person }) {
      const wrong = new Map();
      const files = [];
      const widths = [360, 768, 1280, 1920];
      let count = 0;
      const measure = async (page, name, language) => {
        count++;
        for (const width of widths) {
          await page.setViewportSize({ width, height: 900 });
          await page.waitForTimeout(120);
          let problems = await page.evaluate(layoutProblems);
          // A menu may still slide away and a drawing find its size.
          if (problems.length) {
            await page.waitForTimeout(400);
            await page.evaluate(() => document.querySelectorAll('[style*=outline]').forEach((e) => e.style.removeProperty('outline')));
            problems = await page.evaluate(layoutProblems);
          }
          if (!problems.length) continue;
          for (const p of problems) {
            const known = wrong.get(`${name}: ${p}`) ?? new Set();
            wrong.set(`${name}: ${p}`, known.add(`${language} ${width}`));
          }
          await page.evaluate(() => document.querySelector('[style*=outline]')?.scrollIntoView({ block: 'center' }));
          files.push(await person.picture(`widths-failed-${name.replace(/[^\w]+/g, '-').replace(/-$/, '')}-${language}-${width}`, page));
          await page.evaluate(() => document.querySelectorAll('[style*=outline]').forEach((e) => e.style.removeProperty('outline')));
        }
        await page.setViewportSize({ width: 1280, height: 900 });
      };
      for (const language of ['fi', 'en']) {
        await person.start();
        await person.page.locator('#language').selectOption(language);
        await measure(person.page, 'start page', language);
        await together(person, 3, [...s.apps], async (page, app) => {
          for await (const { path } of pagesOf(person, app, page)) {
            await measure(page, `${app} ${shorter(path)}`, language);
            if (path !== '/') continue;
            // The menu of a phone.
            await page.setViewportSize({ width: 360, height: 900 });
            const menu = page.getByRole('button', { name: /^(Avaa valikko|Valikko|Open the menu|Menu)$/ }).filter({ visible: true });
            if (await menu.count()) {
              await menu.first().click();
              await page.waitForTimeout(300);
              const problems = await page.evaluate(layoutProblems);
              for (const p of problems) wrong.set(`${app} open menu: ${p}`, new Set([`${language} 360`]));
              if (problems.length) files.push(await person.picture(`widths-failed-${app}-menu-${language}-360`, page));
            }
            await page.setViewportSize({ width: 1280, height: 900 });
          }
        });
      }
      check(!wrong.size, [...wrong].map(([what, where]) => `${what} (${[...where].join(', ')})`), files);
      await person.step(`${count} pages, in Finnish and in English, fit the widths ${widths.join(', ')}`);
    },
  },

  language: {
    who: ['reader'],
    fresh: true,
    async run({ reader: person }) {
      const { page } = person;
      const other = s.language === 'fi' ? 'en' : 'fi';
      const wrong = [];
      const becomes = async (language, what) => {
        await page.waitForFunction((l) => document.documentElement.lang.startsWith(l), language, { timeout: 6000 }).catch(() => {});
        const shown = await page.evaluate(() => document.documentElement.lang);
        if (!shown.startsWith(language)) wrong.push(`${what} is in ${shown}, not ${language}`);
      };
      const choose = async (language) => {
        await person.start();
        await page.locator('#language').selectOption(language);
        await becomes(language, 'the start page');
      };
      for (const [language, theme] of [[other, 'dark'], [s.language, 'light']]) {
        await choose(language);
        await page.locator('#theme').selectOption(theme);
        for (const app of s.apps) {
          await person.start();
          await person.follow(page.locator(`[data-open=${app}]`));
          // The page of the sign-in is in the same language too.
          if (await page.locator(PASSWORD).count()) await becomes(language, `the sign-in before ${app}`);
          if (await person.signInHere()) await person.arrived(app);
          await becomes(language, app);
          const shown = await page.evaluate(() => ({ theme: document.documentElement.dataset.theme, name: [document.title, ...[...document.querySelectorAll('header, aside, .side')].map((e) => e.innerText)].join(' ') }));
          if (shown.theme !== theme) wrong.push(`${app} is ${shown.theme}, not ${theme}`);
          if (!shown.name.includes(APP_NAMES[language][app])) wrong.push(`${app} does not call itself "${APP_NAMES[language][app]}" in ${language}`);
        }
      }
      check(!wrong.length, wrong.join('; '));
      await person.step(`${s.apps.length} applications follow the language and the appearance of the start page`);

      for (const app of s.apps) {
        await person.open(app, SWITCH[app].path ?? '/');
        await SWITCH[app].change(page, other);
        await becomes(other, app);
        await wait(400);
        await person.start();
        await becomes(other, `the start page after a change in ${app}`);
        const next = s.apps[(s.apps.indexOf(app) + 1) % s.apps.length];
        await person.open(next);
        await becomes(other, `${next} after a change in ${app}`);
        await person.open(app, SWITCH[app].path ?? '/');
        await SWITCH[app].change(page, s.language);
        await becomes(s.language, app);
        await wait(400);
      }
      check(!wrong.length, wrong.join('; '));
      await person.step('A language chosen in any of them is on the start page and in the next one');
    },
  },

  links: {
    who: ['user'],
    needs: ['example'],
    fresh: true,
    async run({ user: person }) {
      const { links } = await (await person.context.request.get(`${home}/workbench.json`)).json();
      const places = { assessment: 'audit', workflow: 'workflows', approvals: 'workflows', imports: 'audit', critical: 'workflows', quality: 'quality', weekly: 'workflows' };
      // What a step of the example needs besides the application that it opens.
      const others = { workflow: ['audit'], critical: ['audit'], quality: ['workflows'], weekly: ['quality', 'audit'] };
      const opened = [];
      let asked = 0;
      for (const [go, app] of Object.entries(places)) {
        await person.start();
        const link = person.page.locator(`[data-go=${go}]`);
        if (!(await link.getAttribute('href'))) {
          check(!s.apps.includes(app) || others[go]?.some((a) => !s.apps.includes(a)), `The link "${await link.innerText()}" of the example leads nowhere`);
          continue;
        }
        await person.follow(link);
        if (await person.signInHere()) asked++;
        await person.arrived(app);
        check(person.page.url() === s.url(app) + links[go], `The link "${go}" led to ${person.page.url()}, not to ${links[go]}`);
        await person.see(person.page.locator('main h1'), 'the title of the page');
        // The editor tells what is unfinished in a workflow.
        if (/^(workflow|critical|weekly)$/.test(go)) await person.see(person.button(/: 0$/), 'that the workflow has no problems');
        check(!(await person.page.getByRole('alert').filter({ visible: true }).count()), `${person.page.url()} shows an error`);
        opened.push(go);
      }
      if (!opened.length) return person.note('The example has no links with these applications.');
      check(asked === (s.shared ? 1 : new Set(opened.map((go) => places[go])).size), `The sign-in was asked ${asked} times`);
      await person.step(`Opened, with the sign-in in between: ${opened.join(', ')}`);
    },
  },

  cluster: {
    who: ['user'],
    needs: ['example', 'workflows', 'cluster', 'audit'],
    async run({ user: person }) {
      const { page } = person;
      const workflow = names(s.language).workflow;
      await person.open('workflows', '/');
      await person.menu(/^(Suoritukset|Runs)$/);
      const runs = page.locator('main a[href^="/runs/"]').filter({ hasText: workflow });
      await person.see(runs, `a run of "${workflow}"`);
      await runs.last().click();
      const steps = page.locator('.run-detail select');
      await person.see(steps, 'the steps of the run');
      // Just after the start the workflow may still be working.
      for (let i = 0; i < 45 && !(await steps.locator('option[value=approval]').count()); i++) await wait(1000);
      await steps.selectOption('proposals').catch(() => { throw new Failure('The run has no step that writes the proposals'); });
      await person.see(page.locator('.run-detail').getByText(/^(Tekoälymalli|AI model|Model)\b/), 'the model that wrote the proposals');
      // The approval has one item for each text.
      const asked = await (await person.context.request.get(`${s.url('workflows')}/api/v1/approvals?status=&limit=100`)).json();
      const count = asked.items.filter((a) => a.workflow === workflow).at(-1)?.itemCount;
      check(count > 1, `The proposals of the run are ${count} items`);
      await person.step(`The workflow wrote a proposal for ${count} gaps`);

      await person.open('cluster', '/');
      await person.menu(/^(Työt|Jobs)$/);
      await page.getByRole('searchbox').fill('inference');
      const job = page.getByRole('row').filter({ hasText: new RegExp(`inference.*· ${count} (kohde|item)`, 's') }).getByRole('link');
      await (await person.see(job, `one job of ${count} texts`)).click();
      await person.settle();
      await person.see(page.locator('main').getByText(new RegExp(`^(Onnistui|Succeeded) ${count}$`)), `${count} texts done`);
      await person.step(`Distributed AI Framework has them as one job of ${count}`);
    },
  },

  figures: {
    each: LEVELS,
    async run({ person }) {
      const { page } = person;
      await person.start();
      if (s.shared) {
        // An application knows the person only after it has been opened once, and until then the card tells so.
        for (const app of s.apps.slice(1)) await person.see(page.locator(`.card[data-app=${app}] .signed-out`), `how to get the figures of ${app}`);
        for (const app of s.apps.slice(1)) await person.open(app);
        await person.step('An application that has not been opened tells how to get its figures');
        await person.start();
      }
      const links = new Map();
      const wrong = [];
      for (const app of s.apps) {
        const all = await person.see(page.locator(`.card[data-app=${app}] .figures a`), `the figures of ${app}`).then(() => page.locator(`.card[data-app=${app}] .figures a`).evaluateAll((as) => as.map((a) => [a.innerText.replace(/\s+/g, ' '), a.href])));
        for (const [text, href] of all) {
          if (!/\d/.test(text)) wrong.push(`"${text}" of ${app} has no number`);
          links.set(href, { app, text });
        }
      }
      const count = links.size;
      const urgent = await page.locator('#urgent a').evaluateAll((as) => as.map((a) => a.href));
      for (const href of urgent) if (!links.has(href) && person.who !== people.administrator) wrong.push(`${href} needs attention, but it is not among the figures`);
      const quiet = await page.locator('#now-state').isVisible();
      check(quiet === (urgent.length === 0), 'The page says at the same time that something and nothing needs attention');
      await person.step(`${count} figures of ${s.apps.length} applications, ${urgent.length} of them need attention`);
      await together(person, 2, [...links], async (tab, [href, { app, text }]) => {
        await tab.goto(href);
        await person.settle(tab);
        await person.arrived(app, tab);
        if (await tab.getByRole('alert').filter({ visible: true }).count()) wrong.push(`"${text}" led to ${tab.url()}, which shows an error`);
        else if (!(await tab.locator('main h1, main h2').filter({ visible: true }).count())) wrong.push(`"${text}" led to ${tab.url()}, which has no title`);
      });
      check(!wrong.length, wrong);
      await person.step('Each of them opens the page that it is about');
    },
  },

  quality: {
    who: ['reader'],
    needs: ['example', 'workflows', 'quality'],
    async run({ reader: person }) {
      await person.start();
      await person.follow(person.page.locator('[data-go=quality]'));
      const { page } = person;
      await person.arrived('quality');
      await person.see(page.locator('main table').getByText(/^MRR|Recall/), 'the numbers of the measurement', 60_000);
      const questions = page.locator('main table details');
      await person.see(questions, 'the questions');
      await questions.first().locator('summary').click();
      await person.see(questions.first().getByText(/\.md/), 'the sources of the first question');
      await person.step(`The first measurement has ${await questions.count()} questions with their sources`);

      await person.menu(/^(Ajot|Runs)$/);
      const boxes = page.locator('main').getByRole('checkbox');
      await person.see(boxes, 'the measurements to choose from');
      if ((await boxes.count()) < 2) return person.note('There is only one measurement, so nothing was compared. The journey weekly makes another.');
      await compare(person);
    },
  },

  signout: {
    who: ['reader', 'auditor', 'user', 'administrator'],
    needs: ['shared'],
    fresh: true,
    async run(everyone) {
      const travellers = Object.values(everyone);
      const api = { workflows: '/api/v1/workflows', cluster: '/api/v1/nodes', quality: '/api/v1/datasets', audit: '/api/v1/me' };
      const status = async (person, app) => (await person.context.request.get(s.url(app) + api[app])).status();
      // Each of them signs out of another application.
      await Promise.all(s.apps.map(async (last, i) => {
        const person = travellers[i % travellers.length];
        const { page } = person;
        for (const app of s.apps) {
          await person.start();
          check((await status(person, app)) === 401, `${app} was open before the sign-in`);
          await person.follow(page.locator(`[data-open=${app}]`));
          const asked = await person.signInHere();
          check(asked === (app === s.apps[0]), `${app} ${asked ? 'asked for the password again' : 'did not ask for the password'}`);
          await person.arrived(app);
          check((await status(person, app)) === 200, `${app} does not know the person`);
        }
        await person.open(last);
        const out = page.getByRole('button', { name: /^(Kirjaudu ulos|Sign out)$/ }).or(page.getByRole('menuitem', { name: /^(Kirjaudu ulos|Sign out)$/ }));
        if (!(await out.first().isVisible())) await page.getByText(person.who.name).first().click();
        // The application ends its own session, and then the browser goes through the sign-in service back to it.
        const ended = page.waitForResponse((r) => r.url().includes('/protocol/openid-connect/logout'));
        // The page that it comes back to. Waiting for "load" is not enough: the page that is left has loaded already.
        const back = page.waitForEvent('domcontentloaded');
        await out.first().click();
        check((await (await ended).headerValue('location')) === `${s.url(last)}/`, `Signing out of ${last} does not lead back to it`);
        await back;
        await page.waitForLoadState('load');
        for (const app of s.apps) {
          let now = await status(person, app);
          for (let n = 0; now !== 401 && n < 20; n++) {
            await wait(250);
            now = await status(person, app);
          }
          check(now === 401, `${app} is still open after signing out of ${last}`);
        }
        await person.start();
        await person.follow(page.locator(`[data-open=${last}]`));
        await person.see(page.locator(PASSWORD), 'the question for the password');
      }));
      await travellers[0].step(`Signing out ended the sign-in everywhere, from ${s.apps.join(', ')}`);
    },
  },

  desktop: {
    who: ['administrator'],
    async run({ administrator: person }) {
      const { page } = person;
      const found = new Set();
      for (const language of ['fi', 'en']) {
        await person.start();
        await page.locator('#language').selectOption(language);
        for (const app of ['privacy', 'redact']) {
          const links = await page.locator(`[data-app=${app}] a[href]`).evaluateAll((all) => all.map((a) => a.href));
          check(links.length === 3, `The card of ${app} has ${links.length} links in ${language}`);
          check(links.some((h) => h.endsWith('/releases/latest')) && links.some((h) => h.includes(language === 'fi' ? '/docs/fi/' : '/docs/s')), `The card of ${app} has no download or no guide in ${language}`);
          links.forEach((h) => found.add(h));
        }
      }
      for (const href of found) {
        const answer = await fetch(href, { signal: AbortSignal.timeout(20_000) }).catch((e) => e);
        if (answer instanceof Error) return person.note(`The links were not tried, because this computer does not reach ${new URL(href).host}`);
        check(answer.ok, `${href} answered ${answer.status}`);
        if (href.endsWith('/latest')) check(answer.url.includes('/releases/tag/'), `${href} has no release`);
      }
      await person.step(`${found.size} downloads and guides of the desktop programs exist`);
    },
  },

  example: {
    who: ['auditor', 'user'],
    needs: ['example', 'workflows', 'audit'],
    writes: true,
    async run({ auditor, user }) {
      const title = mark();
      const gap = s.language === 'fi' ? 'Yhteiskäyttöisestä postilaatikosta puuttuu kaksivaiheinen kirjautuminen' : 'The shared mailbox lacks two-step sign-in';
      const correction = s.language === 'fi' ? `Tarkistettu ihmisen toimesta: ${title}` : `Checked by a person: ${title}`;
      await newAssessment(auditor, title);
      // Every control needs a result before the assessment can be completed. All but one are in order.
      const controls = auditor.button(/^[A-Z]{3}-\d+ /);
      for (const code of (await controls.allInnerTexts()).map((c) => /[A-Z]{3}-\d+/.exec(c)[0])) {
        const control = await openControl(auditor, code);
        const item = auditor.page.getByRole('listitem').filter({ has: control });
        await item.getByRole('radio', { name: code === 'MFA-1' ? /^(Ei toteudu|Not met)$/ : /^(Toteutuu|Met)$/ }).check();
        if (code === 'MFA-1') await item.getByLabel(/^(Havainnot|Notes|Findings)/).fill(gap);
        await auditor.button(/^(Tallenna|Save)$/, item).click();
        await auditor.see(control.filter({ hasNotText: /Arvioimatta|Not assessed/ }), `the saved result of ${code} in the list`);
        await control.click();
      }
      await auditor.button(/^(Merkitse valmiiksi|Complete)$/).click();
      await auditor.button(/^(Merkitse valmiiksi|Complete)$/, auditor.page.getByRole('dialog')).click();
      await auditor.button(/^(Merkitse valmiiksi|Complete)$/).first().waitFor({ state: 'detached' }).catch(() => { throw new Failure('The assessment did not become complete'); });
      await auditor.step(`The auditor completed the assessment "${title}" with one gap`);

      await user.start();
      await user.follow(user.page.locator('[data-go=approvals]'));
      await user.arrived('workflows');
      const waiting = user.page.locator('main a[href^="/approvals/"]').filter({ hasText: title });
      await (await user.see(waiting, `the proposals of "${title}" waiting for a decision`, 180_000)).click();
      const item = await user.see(user.page.locator('.approval-item').filter({ hasText: gap }), 'the gap that the auditor wrote, as an item of its own');
      await user.see(item.getByText(/^(Korkea|High)$/), 'the severity from the rule, in words');
      const text = item.getByLabel(/^(Tekoälyn ehdotus|Proposal of the AI)/);
      const proposal = await text.inputValue();
      check(proposal.trim().length > 3, 'There is no proposal for the gap');
      await text.fill(`${proposal}\n\n${correction}`);
      await user.step('The user read the proposal and added to it');
      await decideItems(user, waiting, () => 'approved');
      await user.step('The user approved it');

      await auditor.start();
      const { page } = auditor;
      const row = await importOf(auditor, gap, correction);
      await auditor.see(row.filter({ hasText: /^\s*(Korkea|High)/ }), 'the severity from the rule');
      await auditor.step('The auditor found it among the imports');
      await row.getByRole('button', { name: /^(Tee riski|Create a risk)/ }).click();
      const dialog = page.getByRole('dialog');
      await dialog.getByLabel(/^(Otsikko|Title)/).fill(`${title}: ${gap}`);
      await auditor.button(/^(Luo|Create)$/, dialog).click();
      await dialog.waitFor({ state: 'hidden' });
      await auditor.menu(/^(Riskit|Risks)$/);
      await auditor.see(page.locator('main').getByRole('link', { name: new RegExp(title) }), 'the new risk');
      await auditor.step('The auditor made it a risk');
    },
  },

  critical: {
    who: ['auditor', 'user'],
    needs: ['example', 'workflows', 'audit'],
    writes: true,
    async run({ auditor, user }) {
      const title = mark();
      const own = s.language === 'fi' ? `Sovi vastuuhenkilö: ${title}` : `Agree on who is responsible: ${title}`;
      const links = (await (await auditor.context.request.get(`${home}/workbench.json`)).json()).links;
      if (!links.critical) return auditor.note('This workbench has the workflows of an earlier version. Take the new ones with ./workbench.sh start --new-workflows');
      await auditor.start();
      await auditor.follow(auditor.page.locator('[data-open=audit]'));
      await auditor.menu(/^(Riskit|Risks)$/);
      // An empty list of risks has the button in the middle of the page too.
      await auditor.button(/^(Uusi riski|New risk)$/).first().click();
      const { page } = auditor;
      const dialog = page.getByRole('dialog');
      await dialog.getByLabel(/^(Otsikko|Title)/).fill(title);
      await dialog.getByLabel(/^(Todennäköisyys|Likelihood)/).selectOption('5');
      await dialog.getByLabel(/^(Vaikutus|Impact)/).selectOption('5');
      await auditor.button(/^(Luo|Create)$/, dialog).click();
      await dialog.waitFor({ state: 'hidden' });
      await auditor.settle();
      await auditor.step(`The auditor made the critical risk "${title}"`);

      await user.start();
      await user.follow(user.page.locator('[data-go=approvals]'));
      await user.arrived('workflows');
      const waiting = user.page.locator('main a[href^="/approvals/"]').filter({ hasText: title });
      await (await user.see(waiting, `the actions for "${title}" waiting for a decision`, 180_000)).click();
      const items = user.page.locator('.approval-item');
      const first = await user.see(items, 'the first proposed action');
      await first.getByLabel(/^(Toimenpide|Action)/).fill(own);
      const count = await items.count();
      // The first one is corrected and approved, the others are not wanted.
      await decideItems(user, waiting, (n) => (n === 0 ? 'approved' : 'rejected'));
      await user.step(`The user corrected and approved one of ${count} proposed actions`);

      const row = await importOf(auditor, title, own);
      await auditor.see(row.filter({ hasText: /^\s*(Kohtalainen|Medium)/ }), 'a finding that is not critical itself');
      await auditor.step('The auditor got the approved action as a finding');
      await auditor.menu(/^(Riskit|Risks)$/);
      const risk = page.getByRole('row').filter({ hasText: title });
      await auditor.see(risk.filter({ hasText: /Kriittinen|Critical/ }).filter({ hasText: /Avoin|Open/ }), 'the risk still critical and open');
      check((await risk.count()) === 1, 'The workflow made another risk');
      await auditor.step('The risk itself did not change');
    },
  },

  weekly: {
    who: ['user'],
    needs: ['example', 'workflows', 'quality'],
    writes: true,
    async run({ user: person }) {
      await person.start();
      await person.follow(person.page.locator('[data-go=weekly]'));
      const { page } = person;
      await person.arrived('workflows');
      await person.button(/^(Aja|Run)$/).click();
      await person.button(/^(Käynnistä|Start)$/, page.getByRole('dialog')).click();
      await page.waitForURL(/\/runs\//, { timeout: 15_000 }).catch(() => { throw new Failure('The run did not open after starting it'); });
      const steps = page.locator('.run-detail select');
      await person.see(steps, 'the steps of the run');
      const address = page.locator('.run-detail').getByText(`${s.url('quality')}/#/runs/`);
      for (let i = 0; i < 120 && !(await address.count()); i++) {
        await steps.selectOption('measure').catch(() => {});
        await wait(1000);
      }
      await person.see(address, 'the address of the measurement in the result');
      await person.step('The weekly workflow was started by hand and measured the search');
      if (await page.getByText(/^(Tämä suoritus odottaa päätöstä|This run waits for a decision)/).count()) person.note('The search has got worse since the previous measurement, so the workflow waits for a decision in the approvals.');

      const result = (await address.first().innerText()).trim();
      await person.follow(await person.see(page.locator('.run-detail').getByRole('link', { name: result }), 'the address of the measurement as a link'));
      await person.signInHere();
      await person.arrived('quality');
      check(person.page.url() === result, `The address of the result led to ${person.page.url()}`);
      await person.see(person.page.locator('main h1'), 'the measurement');
      await person.step('Its result opened in RAG Quality Studio');
      await person.menu(/^(Ajot|Runs)$/);
      await compare(person);
    },
  },

  evidence: {
    who: ['auditor'],
    needs: ['example', 'audit'],
    writes: true,
    async run({ auditor: person }) {
      const { page } = person;
      const title = mark();
      await newAssessment(person, title);
      const assessment = page.url();
      // What the desktop programs save: a log whose secrets are covered, and the report of an inspected document.
      const files = [
        { name: 'firewall-redacted.log', mimeType: 'text/plain', text: `2026-02-03 08:12:41 login ok user=[EMAIL-1] from=[IP-1]\n2026-02-03 08:14:02 login failed user=[EMAIL-2] from=[IP-2] (${title})\n` },
        { name: 'policy.docx.md', mimeType: 'text/markdown', text: `# Privacy inspection: policy.docx\n\n- **Format:** Word document\n- **Status:** Complete: every check ran\n- **Tool:** document-privacy-studio 0.2.0 (report schema 1.0)\n\n| Check | Status | Findings |\n| --- | --- | --- |\n| Comments | Inspected | 0 |\n\n${title}\n` },
      ];
      await openControl(person);
      for (const file of files) {
        await person.button(/^(Lisää näyttöä|Add evidence)$/).first().click();
        const dialog = page.getByRole('dialog');
        await dialog.locator('input[type=file]').setInputFiles({ name: file.name, mimeType: file.mimeType, buffer: Buffer.from(file.text) });
        await dialog.getByLabel(/^(Otsikko|Title)/).fill(`${title}: ${file.name}`);
        await person.button(/^(Lähetä|Upload)$/, dialog).click();
        await dialog.waitFor({ state: 'hidden' });
        await person.see(page.locator('main').getByRole('link', { name: new RegExp(`${title}: ${file.name}`) }), `${file.name} in the assessment`);
      }
      await person.step(`A redacted log and an inspection report are evidence in the assessment "${title}"`);
      for (const file of files) {
        await page.goto(assessment);
        await person.settle();
        await openControl(person);
        await page.locator('main').getByRole('link', { name: new RegExp(`${title}: ${file.name}`) }).first().click();
        await person.settle();
        const [download] = await Promise.all([page.waitForEvent('download'), person.button(/^(Lataa|Download)$/).first().click()]);
        check(download.suggestedFilename() === file.name, `The file came back with the name ${download.suggestedFilename()}`);
        check((await readFile(await download.path(), 'utf8')) === file.text, `${file.name} came back changed`);
      }
      await person.step('Both came back exactly as they were');
    },
  },
};

/** Chooses the two newest measurements of the list and compares them. */
async function compare(person) {
  const { page } = person;
  const boxes = page.locator('main').getByRole('checkbox');
  await person.see(boxes, 'the measurements to choose from');
  await boxes.nth(0).check();
  await boxes.nth(1).check();
  await person.button(/^(Vertaa valittuja|Compare selected)$/).click();
  await person.settle();
  const counts = page.locator('main dl.counts dd');
  await person.see(counts, 'how many questions changed');
  const numbers = (await counts.allInnerTexts()).map(Number);
  check(numbers.length === 4 && numbers.reduce((a, b) => a + b, 0) > 0, `The comparison counts ${numbers.join(', ')}`);
  await person.step(`Two measurements were compared: ${numbers[0]} questions got worse, ${numbers[1]} better`);
}

/** Decides on each item of the open approval and saves. The button is there only when every one has a decision. */
async function decideItems(person, waiting, choose) {
  const items = person.page.locator('.approval-item');
  const save = person.button(/^(Tallenna päätökset|Save the decisions)$/);
  check(await save.isDisabled(), 'The decisions could be saved before they were made');
  const count = await items.count();
  for (let n = 0; n < count; n++) await person.button(choose(n) === 'approved' ? /^(Hyväksy|Approve)$/ : /^(Hylkää|Reject)$/, items.nth(n)).click();
  await save.click();
  await waiting.waitFor({ state: 'detached', timeout: 15_000 }).catch(() => { throw new Failure('What was decided still waits'); });
}

/** Opens the import that has a finding with both texts, and gives its row. */
async function importOf(person, title, text) {
  const { page } = person;
  const row = page.getByRole('row').filter({ hasText: title }).filter({ hasText: text });
  // The newest import is first. Another workflow may send its own at the same time.
  for (let i = 0; i < 30; i++) {
    await person.open('audit', '/');
    await person.menu(/^(Tuonnit|Imports)$/);
    const all = page.locator('main table a[href*="/imports/"]');
    const count = Math.min(await all.count(), 3);
    for (let n = 0; n < count; n++) {
      await all.nth(n).click();
      await person.settle();
      if (await row.count()) return row;
      await page.goBack().then(() => person.settle());
    }
    await wait(1000);
  }
  throw new Failure(`What was approved for "${title}" did not come to the imports`);
}

/** Opens a control. MFA-1 is about two-step sign-in, and its weight is the highest. */
async function openControl(person, code = 'MFA-1') {
  const control = await person.see(person.button(new RegExp(`^${code} `)), `the control ${code}`);
  if ((await control.getAttribute('aria-expanded')) !== 'true') await control.click();
  return control;
}
async function newAssessment(person, title) {
  const { page } = person;
  await person.start();
  await person.follow(page.locator('[data-open=audit]'));
  await person.menu(/^(Katselmukset|Assessments)$/);
  await person.button(/^(Uusi katselmus|New assessment)$/).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(/^(Otsikko|Title)/).fill(title);
  const template = dialog.getByLabel(/^(Mallipohja|Template)/);
  await template.selectOption({ label: (await template.locator('option').allInnerTexts()).find((o) => /^(Pikakatselmus|Quick check)/.test(o)) });
  await person.button(/^(Luo|Create)$/, dialog).click();
  await person.see(page.getByRole('heading', { level: 1, name: title }), 'the new assessment');
}

// ---- The run

if (list) {
  console.log(Object.keys(journeys).join('\n'));
  process.exit(0);
}
const unknown = chosen.filter((n) => !journeys[n]);
if (unknown.length) stop(`No such journey: ${unknown.join(', ')}. There are ${Object.keys(journeys).join(', ')}.`);
const chosenFolder = Boolean(pictures);
if (pictures) await mkdir((pictures = resolve(pictures)), { recursive: true });
if (!(await fetch(home).catch(() => null))?.ok) stop(`The workbench does not answer at ${home}. Start it first: ./workbench.sh start`);

// One run for each person of the journeys that every level makes, one for each of the others.
const runs = Object.entries(journeys)
  .filter(([name]) => !chosen.length || chosen.includes(name))
  .flatMap(([name, j]) => (j.each ? j.each.map((role) => ({ ...j, name: `${name} ${role}`, who: { person: role } })) : [{ ...j, name, who: Object.fromEntries(j.who.map((r) => [r, r])) }]));

const { chromium } = createRequire(join(resolve(modules), 'package.json'))('playwright-core');
const launch = (channel) => chromium.launch({ ...(channel && channel !== 'chromium' ? { channel } : {}), headless: !headed, args: ['--disable-dev-shm-usage'] });
const browser = await (process.env.PLAYWRIGHT_CHANNEL ? launch(process.env.PLAYWRIGHT_CHANNEL) : launch('chrome').catch(() => launch()))
  .catch((e) => stop(`Could not start the browser: ${e.message.split('\n')[0]}\nInstall Chrome, or run: npx playwright install chromium`));

const newContext = (state) => browser.newContext({ locale: s.language === 'fi' ? 'fi-FI' : 'en-GB', viewport: { width: 1280, height: 900 }, acceptDownloads: true, ignoreHTTPSErrors: s.ownCertificate, storageState: state });
// With one sign-in, each browser has its own, as people do: an application keeps only the newest of the same sign-in. The
// separate ones are done once for each person and kept for the person's other journeys.
const sessions = {};
const session = (role) => (s.shared ? signIn(role) : (sessions[role] ??= signIn(role)));
async function signIn(role) {
  const context = await newContext();
  const person = new Person(context, await context.newPage(), { steps: [], notes: [] }, people[role]);
  await person.start();
  for (const app of s.shared ? s.apps.slice(0, 1) : s.apps) {
    await person.page.goto(s.shared ? `${s.url(app)}/auth/oidc/login?next=/` : s.url(app));
    await person.settle();
    check(await person.signInHere(), `${app} did not ask for the password`);
    await person.arrived(app);
  }
  const state = await context.storageState();
  await context.close();
  return state;
}

/** Why a journey cannot be made here, or nothing. */
function missing({ who, needs = [], writes }) {
  if (writes && !write) return 'writes to the applications: add --write';
  if (needs.includes('shared') && !s.shared) return 'the applications have separate sign-ins';
  if (needs.includes('example') && !s.example) return 'this workbench has no example';
  const apps = needs.filter((n) => APP_NAMES.en[n] && !s.apps.includes(n));
  if (apps.length) return `${apps.map((a) => APP_NAMES.en[a]).join(' and ')} ${apps.length > 1 ? 'are' : 'is'} left out`;
  const nobody = Object.values(who).filter((role) => !people[role]);
  return nobody.length ? `without the example there is no ${nobody.join(' or ')}` : null;
}

async function travel(run) {
  const skipped = missing(run);
  if (skipped) return { name: run.name, skipped };
  const journey = { name: run.name.replace(' ', '-'), steps: [], notes: [] };
  const started = Date.now();
  const travellers = {};
  const files = [];
  let error = null;
  try {
    for (const [as, role] of Object.entries(run.who)) {
      const context = await newContext(run.fresh ? undefined : await session(role));
      context.setDefaultTimeout(15_000);
      travellers[as] = Object.assign(new Person(context, await context.newPage(), journey, people[role]), { role });
    }
    await run.run(travellers);
    const broken = Object.values(travellers).flatMap((t) => t.problems);
    check(!broken.length, [...new Set(broken)].join('; '));
  } catch (e) {
    error = e instanceof Failure ? e.message : e.message.split('\n')[0];
    if (e.files) files.push(...e.files);
    else for (const [as, t] of Object.entries(travellers)) for (const [i, page] of t.context.pages().entries()) files.push(await t.picture(`${journey.name}-failed-${as}-${i + 1}`, page));
  }
  for (const t of Object.values(travellers)) await t.context.close();
  return { ...journey, name: run.name, error, files, seconds: Math.round((Date.now() - started) / 1000) };
}

function report(r) {
  if (r.skipped) return console.log(`SKIP  ${r.name}: ${r.skipped}`);
  console.log(`${r.error ? 'FAIL' : 'OK  '}  ${r.name} (${r.seconds} s)`);
  for (const step of r.steps) console.log(`        ${step}`);
  if (r.error) for (const line of r.error.split('\n')) console.log(`      ! ${line}`);
  for (const f of r.files) console.log(`        picture: ${f}`);
  for (const n of r.notes) console.log(`      * ${n}`);
}

// Three at a time: the journeys wait for the applications most of the time, and a small computer still answers quickly.
const results = [];
const started = Date.now();
await Promise.all([1, 2, 3].map(async () => {
  while (runs.length) {
    const result = await travel(runs.shift());
    results.push(result);
    report(result);
  }
}));
await browser.close();
const failed = results.filter((r) => r.error).length;
const skipped = results.filter((r) => r.skipped).length;
console.log(`\n${results.length - failed - skipped} ok, ${failed} failed, ${skipped} skipped (${Math.round((Date.now() - started) / 1000)} s)`);
process.exit(failed ? 1 : 0);
