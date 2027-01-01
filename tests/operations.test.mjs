// Starting again, an application that is down or left out, and a backup. It stops and starts the workbench that is running:
// npm run test:operations. A part of it: node --test --test-name-pattern=backup tests/operations.test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readdirSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { address, admin, as, env, home, list, shared } from './lib.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
function workbench(...args) {
  const r = spawnSync('./workbench.sh', args, { cwd: root, encoding: 'utf8' });
  return { code: r.status, text: r.stdout + r.stderr };
}
const status = async (app) => (await fetch(`${home}/status/${app}`)).status;
const page = async () => (await fetch(`${home}/workbench.json`)).json();
/** How many of each thing there are that the setup makes. */
async function counts() {
  const [w, c, q, a] = [await admin('workflows'), await admin('cluster'), await admin('quality'), await admin('audit')];
  const org = `/api/v1/organizations/${(await a.get('/api/v1/me')).organizations[0].id}`;
  const all = {
    connections: [w, '/api/v1/connections'], collections: [w, '/api/v1/collections'], workflows: [w, '/api/v1/workflows'], keys: [w, '/api/v1/api-keys'], runs: [w, '/api/v1/runs'],
    nodes: [c, '/api/v1/nodes'], tokens: [c, '/api/v1/tokens'], endpoints: [q, '/api/v1/endpoints'], datasets: [q, '/api/v1/datasets'], measurements: [q, '/api/v1/runs'], programs: [q, '/api/v1/tokens'],
    assessments: [a, `${org}/assessments`], imports: [a, `${org}/import-tokens`], members: [a, `${org}/members`], webhooks: [a, `${org}/webhooks`], deliveries: [a, `${org}/webhook/deliveries`], baselines: [q, '/api/v1/baselines'],
  };
  const found = {};
  for (const [name, [client, path]] of Object.entries(all)) found[name] = list(await client.get(path)).length;
  return found;
}

test('starting again changes nothing', async () => {
  const before = await counts();
  const again = workbench('start');
  assert.equal(again.code, 0, again.text);
  assert.deepEqual(await counts(), before);
});

/** The ids of the keys that the connections use, for each application. */
async function keys() {
  const audit = await admin('audit');
  const org = `/api/v1/organizations/${(await audit.get('/api/v1/me')).organizations[0].id}`;
  const lists = { workflows: '/api/v1/api-keys', cluster: '/api/v1/tokens', quality: '/api/v1/tokens', audit: `${org}/import-tokens` };
  const found = {};
  // The cluster also tells the ones that have been removed.
  for (const [app, path] of Object.entries(lists)) found[app] = list(await (await admin(app)).get(path)).filter((k) => !k.revokedAt).map((k) => k.id);
  return found;
}
/** Changes what the setup remembers: `change` is a statement that changes s. */
function remembers(change) {
  const script = `const f = '/state/state.json', fs = require('fs'), s = JSON.parse(fs.readFileSync(f)); ${change}; fs.writeFileSync(f, JSON.stringify(s));`;
  const done = workbench('compose', 'run', '--rm', '-T', 'setup', 'node', '-e', script);
  assert.equal(done.code, 0, done.text);
}
/** Makes the workbench believe that the keys were made long ago. */
const age = () => remembers("for (const k of Object.keys(s)) if (k.endsWith('Until')) s[k] = new Date(Date.now() + 100 * 86400000).toISOString()");
const lines = (text, sign) => text.split('\n').filter((x) => x.startsWith(`  ${sign}`)).length;
function renewed(before, now, names = Object.keys(before)) {
  for (const app of names) {
    assert.equal(now[app].length, before[app].length, app);
    assert.ok(now[app].every((id) => !before[app].includes(id)), `${app}: the old key is gone`);
  }
}

test('an application that is down does not stop the others, also when the keys are renewed', async () => {
  const before = await keys();
  age();
  workbench('compose', 'stop', 'quality');
  try {
    assert.equal(await status('quality'), 503);
    for (const app of ['workflows', 'cluster', 'audit']) assert.equal(await status(app), 204, app);
    const answer = await fetch(address('quality'));
    assert.equal(answer.status, 503);
    assert.match(await answer.text(), /does not answer right now/);
    const setup = workbench('compose', 'run', '--rm', '-T', 'setup');
    assert.equal(setup.code, 1, 'it tells that something is missing');
    assert.deepEqual([lines(setup.text, '!'), lines(setup.text, '+'), lines(setup.text, '–')], [1, 2, 2], setup.text);
  } finally {
    workbench('compose', 'start', 'quality');
  }
  const again = workbench('start');
  assert.equal(again.code, 0, again.text);
  assert.equal(lines(again.text, '+'), 2, again.text);
  renewed(before, await keys());
  // The connection to the audit application cannot be tried without sending something.
  const w = await admin('workflows');
  for (const x of list(await w.get('/api/v1/connections')).filter((y) => y.kind !== 'security-audit')) {
    const tried = await w.post(`/api/v1/connections/${x.id}/test`, {});
    assert.equal(tried.ok, true, `${x.name}: ${JSON.stringify(tried)}`);
  }
});

/** Changes the password of the administrator in the place where people have it. */
async function change(from, to) {
  if (shared) {
    const base = address('auth');
    const form = (b) => ({ method: 'POST', body: new URLSearchParams(b) });
    const { access_token: token } = await (await fetch(`${base}/realms/master/protocol/openid-connect/token`, form({ grant_type: 'password', client_id: 'admin-cli', username: 'keycloak-admin', password: env.WB_AUTH_ADMIN_PASSWORD }))).json();
    const headers = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
    const [person] = await (await fetch(`${base}/admin/realms/workbench/users?exact=true&email=${env.WB_ADMIN_EMAIL}`, { headers })).json();
    const done = await fetch(`${base}/admin/realms/workbench/users/${person.id}/reset-password`, { method: 'PUT', headers, body: JSON.stringify({ type: 'password', value: to, temporary: false }) });
    assert.equal(done.status, 204);
    return;
  }
  const client = (app) => as(app, env.WB_ADMIN_EMAIL, from);
  await (await client('workflows')).post('/api/v1/me/password', { current: from, password: to });
  await (await client('quality')).put('/api/v1/me/password', { current: from, password: to });
  await (await client('audit')).put('/api/v1/me/password', { current: from, password: to });
  const cluster = await client('cluster');
  const me = list(await cluster.get('/api/v1/users')).find((p) => p.email === env.WB_ADMIN_EMAIL);
  await cluster.patch(`/api/v1/users/${me.id}`, { password: to });
}

test('the administrator changes the password, and the workbench goes on', async () => {
  const [old, present] = [env.WB_ADMIN_PASSWORD, "a new one of m'ine 2"];
  const before = await keys();
  const tell = (password) => assert.equal(spawnSync('./workbench.sh', ['admin-password'], { cwd: root, encoding: 'utf8', input: `\n${password}\n` }).status, 0);
  await change(old, present);
  try {
    const nothing = workbench('start');
    assert.equal(nothing.code, 0, `there is nothing to do, so the password is not needed: ${nothing.text}`);
    assert.deepEqual([lines(nothing.text, '!'), lines(nothing.text, '+'), lines(nothing.text, '–')], [0, 0, 0]);

    age();
    const stopped = workbench('start');
    assert.equal(stopped.code, 1);
    assert.equal(lines(stopped.text, '!'), 1, `it is tried in one application: ${stopped.text}`);
    assert.match(stopped.text, /admin-password/);
    assert.ok(!stopped.text.includes(old) && !stopped.text.includes(present));

    tell(present);
    const going = workbench('start');
    assert.equal(going.code, 0, going.text);
    assert.equal(lines(going.text, '+'), 4, going.text);
  } finally {
    await change(present, old);
    tell(old);
  }
  renewed(before, await keys());
});

test('workflows of an earlier version stay as they are until somebody asks for the new ones', async () => {
  const w = await admin('workflows');
  const a = await admin('audit');
  const org = `/api/v1/organizations/${(await a.get('/api/v1/me')).organizations[0].id}`;
  const { links } = await page();
  const [main, weekly, critical] = [links.workflow, links.weekly, links.critical].map((path) => `/api/v1${path}`);
  const versions = async (path) => list(await w.get(`${path}/versions`)).length;
  // What an installation from that time does not have.
  for (const x of list(await a.get(`${org}/webhooks`)).filter((y) => y.riskCritical)) await a.call('DELETE', `${org}/webhooks/${x.id}`);
  await w.patch(critical, { archived: true });
  await w.call('DELETE', critical);
  remembers("for (const k of Object.keys(s)) if (/^critical|^workflowForm$|^baseline$/.test(k)) delete s[k]");
  const [before, mainBefore, weeklyBefore] = [await counts(), await versions(main), await versions(weekly)];

  const plain = workbench('start');
  assert.equal(plain.code, 0, plain.text);
  assert.match(plain.text, /--new-workflows/);
  assert.equal(lines(plain.text, '+'), 0, plain.text);
  assert.deepEqual(await counts(), before);
  assert.equal(await versions(main), mainBefore);
  assert.equal((await page()).links.critical, undefined);

  const taken = workbench('start', '--new-workflows');
  assert.equal(taken.code, 0, taken.text);
  assert.ok(!taken.text.includes('--new-workflows'), 'it is not offered again');
  assert.deepEqual(await counts(), { ...before, workflows: before.workflows + 1, webhooks: before.webhooks + 1 });
  assert.deepEqual([await versions(main), await versions(weekly)], [mainBefore + 1, weeklyBefore + 1], 'the earlier versions are in the history');
  assert.deepEqual([(await page()).links.workflow, (await page()).links.weekly], [links.workflow, links.weekly]);
  assert.ok((await page()).links.critical);

  const again = workbench('start');
  assert.equal(lines(again.text, '+'), 0, again.text);
  assert.ok(!again.text.includes('--new-workflows'));
});

test('applications can be left out and taken back', async () => {
  try {
    const two = workbench('start', '--apps', 'workflows,audit');
    assert.equal(two.code, 0, two.text);
    const running = workbench('compose', 'ps', '--services').text.split('\n').filter((x) => /^[a-z]+$/.test(x));
    for (const left of ['cluster', 'agent', 'quality']) assert.ok(!running.includes(left), `${left} is not running`);
    assert.deepEqual((await page()).apps, ['workflows', 'audit']);
    assert.equal(await status('workflows'), 204);
    assert.equal(await status('cluster'), 503);
  } finally {
    const all = workbench('start', '--apps', 'workflows,cluster,quality,audit');
    assert.equal(all.code, 0, all.text);
  }
  assert.equal((await page()).apps.length, 4);
});

test('a backup brings back what was there', async () => {
  const before = new Set(readdirSync(root).includes('backups') ? readdirSync(`${root}backups`) : []);
  const saved = workbench('backup');
  assert.equal(saved.code, 0, saved.text);
  const folder = readdirSync(`${root}backups`).find((f) => !before.has(f));
  const tried = workbench('check-backup', `backups/${folder}`);
  const today = await (await fetch(`${home}/backup.json`)).json();
  try {
    assert.equal(tried.code, 0, tried.text);
    assert.equal(today.on, folder.slice(0, 10));
    const were = await counts();
    await (await admin('quality')).post('/api/v1/datasets', { name: 'Made after the backup' });
    await (await admin('workflows')).post('/api/v1/collections', { name: 'Made after the backup' });
    assert.notDeepEqual(await counts(), were);
    const back = workbench('restore', '--yes', `backups/${folder}`);
    assert.equal(back.code, 0, back.text);
    assert.deepEqual(await counts(), were);
  } finally {
    rmSync(`${root}backups/${folder}`, { recursive: true, force: true });
  }
});
