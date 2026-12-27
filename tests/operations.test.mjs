// Starting again, an application that is down or left out, and a backup. It stops and starts the workbench that is running:
// npm run test:operations. A part of it: node --test --test-name-pattern=backup tests/operations.test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readdirSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { admin, address, home, list } from './lib.mjs';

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
    nodes: [c, '/api/v1/nodes'], tokens: [c, '/api/v1/tokens'], endpoints: [q, '/api/v1/endpoints'], datasets: [q, '/api/v1/datasets'], measurements: [q, '/api/v1/runs'],
    assessments: [a, `${org}/assessments`], imports: [a, `${org}/import-tokens`], members: [a, `${org}/members`], deliveries: [a, `${org}/webhook/deliveries`],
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

test('one application that is down does not stop the others', async () => {
  workbench('compose', 'stop', 'quality');
  try {
    assert.equal(await status('quality'), 503);
    for (const app of ['workflows', 'cluster', 'audit']) assert.equal(await status(app), 204, app);
    const answer = await fetch(address('quality'));
    assert.equal(answer.status, 503);
    assert.match(await answer.text(), /does not answer right now/);
    const setup = workbench('compose', 'run', '--rm', '-T', 'setup');
    assert.equal(setup.code, 1, 'it tells that something is missing');
    assert.equal(setup.text.split('\n').filter((x) => x.startsWith('  !')).length, 1, setup.text);
    assert.ok(setup.text.split('\n').filter((x) => x.startsWith('  +')).length >= 7, setup.text);
  } finally {
    workbench('compose', 'start', 'quality');
  }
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
  try {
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
