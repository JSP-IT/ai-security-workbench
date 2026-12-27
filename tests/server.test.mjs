// A server with a domain of its own, without the example. It starts a second workbench beside the usual ports, with a domain
// that gets its certificates from Caddy itself, and removes it at the end: npm run test:server
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import https from 'node:https';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const file = `${root}.env.server-test`;
const DOMAIN = 'wb-test.internal';
const PORT = 8543;
const environment = { ...process.env, COMPOSE_PROJECT_NAME: 'wb-server-test', WB_ENV_FILE: file };
const workbench = (...args) => {
  const r = spawnSync('./workbench.sh', args, { cwd: root, encoding: 'utf8', env: environment });
  return { code: r.status, text: r.stdout + r.stderr };
};
let ca;
const get = (host, path, options = {}) => new Promise((done, fail) => {
  https.request({ host: '127.0.0.1', port: PORT, servername: host, path, ca, headers: { host: `${host}:${PORT}` }, ...options }, (r) => {
    let text = '';
    r.on('data', (d) => (text += d)).on('end', () => done({ status: r.statusCode, headers: r.headers, text }));
  }).on('error', fail).end();
});

before(() => {
  const refused = workbench('start', '--mock', '--sign-in', 'separate', '--no-example');
  assert.equal(refused.code, 1, 'an own organisation has a name of its own');
  // The ports of a real server may be in use here.
  writeFileSync(file, `${readFileSync(file, 'utf8')}WB_BIND='127.0.0.1'\nWB_HTTP_PORT='8545'\nWB_HTTPS_PORT='${PORT}'\nWB_AGENT_PORT='8544'\n`);
  const started = workbench('start', '--domain', DOMAIN, '--organization', "Väre & O'Neill Oy", '--admin-email', 'boss@example.org', '--apps', 'workflows,quality,audit');
  assert.equal(started.code, 0, started.text);
  assert.ok(!started.text.includes(/WB_ADMIN_PASSWORD='(.*)'/.exec(readFileSync(file, 'utf8'))[1]), 'the password is not printed');
  ca = workbench('compose', 'exec', '-T', 'proxy', 'cat', '/data/caddy/pki/authorities/local/root.crt').text;
});
after(() => {
  workbench('remove', '--yes');
  rmSync(file, { force: true });
});

test('everything answers with https', async () => {
  const page = await get(DOMAIN, '/');
  assert.equal(page.status, 200);
  assert.match(page.headers['content-security-policy'], /default-src 'none'/);
  for (const app of ['workflows', 'quality', 'audit']) {
    assert.equal((await get(DOMAIN, `/status/${app}`)).status, 204, app);
    assert.equal((await get(`${app}.${DOMAIN}`, '/')).status, 200, app);
  }
});

test('the start page of a server tells no sign-ins', async () => {
  const setup = JSON.parse((await get(DOMAIN, '/workbench.json')).text);
  assert.equal(setup.example, false);
  assert.equal(setup.organization, "Väre & O'Neill Oy");
  assert.ok(!('people' in setup) && !('password' in setup));
});

test('the settings can be read only by their owner', () => {
  assert.equal(statSync(file).mode & 0o777, 0o600);
});

test('of the sign-in service only the realm of the workbench is open', async () => {
  // Keycloak is not running here: what is open does not answer, and what is closed is not found.
  for (const path of ['/realms/workbench/account/', '/admin/workbench/console/', '/resources/x.js']) assert.equal((await get(`auth.${DOMAIN}`, path)).status, 503, path);
  for (const path of ['/', '/admin/', '/realms/master', '/realms/master/account', '/realms/%6Daster/x', '/realms/workbench/../master/x', '//realms/master/x', '/admin/master/console/', '/admin/realms/master/users', '/metrics']) {
    assert.equal((await get(`auth.${DOMAIN}`, path)).status, 404, path);
  }
});

test('the workflows reach the quality application without trusting the certificate', async () => {
  const script = `import { Client } from '/setup/http.mjs';
    const w = new Client('http://proxy:8083/workflows', { origin: 'https://workflows.${DOMAIN}:${PORT}', headers: { 'x-requested-with': 'ai-workflow-toolkit' } });
    await w.post('/api/v1/auth/login', { email: process.env.WB_ADMIN_EMAIL, password: process.env.WB_ADMIN_PASSWORD });
    const c = (await w.get('/api/v1/connections')).find((x) => x.kind === 'rag-quality');
    console.log(JSON.stringify(await w.post('/api/v1/connections/' + c.id + '/test')));`;
  const tried = workbench('compose', 'run', '--rm', '-T', 'setup', 'node', '--input-type=module', '-e', script);
  assert.match(tried.text, /"ok":true/);
});

test('the shared sign-in is refused for a name that cannot get a certificate', () => {
  const other = `${file}.other`;
  try {
    const r = spawnSync('./workbench.sh', ['start', '--mock', '--domain', DOMAIN], { cwd: root, encoding: 'utf8', env: { ...environment, WB_ENV_FILE: other } });
    assert.equal(r.status, 1);
    assert.match(r.stdout + r.stderr, /separate/);
  } finally {
    rmSync(other, { force: true });
  }
});

test('the domain cannot be changed after the start', () => {
  assert.equal(workbench('start', '--domain', 'other.internal').code, 1);
});
