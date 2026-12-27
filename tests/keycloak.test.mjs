// The sign-in service by itself: each person gets the right level in every application, and nobody gets in by another way.
// It needs a workbench that was started with the shared sign-in and the example.
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { APPS, CLIENT_IDS, EXAMPLE_PEOPLE, LEVELS } from '../setup/names.mjs';
import { address, env } from './lib.mjs';

const realm = `${address('auth')}/realms/workbench`;
const secret = (app) => env[`WB_${app.toUpperCase()}_CLIENT_SECRET`];
const decode = (token) => JSON.parse(Buffer.from(token.split('.')[1], 'base64url'));

/** A browser that keeps the cookies of Keycloak. */
function browser() {
  const cookies = new Map();
  return async (url, form) => {
    const r = await fetch(url, {
      redirect: 'manual', method: form ? 'POST' : 'GET', body: form ? new URLSearchParams(form) : undefined,
      headers: { cookie: [...cookies].map(([k, v]) => `${k}=${v}`).join('; ') },
    });
    for (const line of r.headers.getSetCookie()) {
      const [name, ...value] = line.split(';')[0].split('=');
      cookies.set(name, value.join('='));
    }
    return r;
  };
}

async function start(open, app, change = {}) {
  const verifier = randomBytes(32).toString('base64url');
  const query = new URLSearchParams({
    client_id: CLIENT_IDS[app], response_type: 'code', scope: 'openid email profile', state: 'x', nonce: 'y', redirect_uri: `${address(app)}/auth/oidc/callback`,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256', ...change,
  });
  return { verifier, response: await open(`${realm}/protocol/openid-connect/auth?${query}`) };
}
async function tokens(app, code, verifier, change = {}) {
  const r = await fetch(`${realm}/protocol/openid-connect/token`, {
    method: 'POST',
    body: new URLSearchParams({ grant_type: 'authorization_code', client_id: CLIENT_IDS[app], client_secret: secret(app), code, code_verifier: verifier, redirect_uri: `${address(app)}/auth/oidc/callback`, ...change }),
  });
  return { status: r.status, body: await r.json() };
}

const people = [...Object.entries(EXAMPLE_PEOPLE).map(([level, p]) => [level, p.email, env.WB_EXAMPLE_PASSWORD]), ['admin', env.WB_ADMIN_EMAIL, env.WB_ADMIN_PASSWORD]];
for (const [level, email, password] of people) {
  test(`one sign-in of ${level} opens every application with its level`, async () => {
    const open = browser();
    for (const [i, app] of APPS.entries()) {
      let { response, verifier } = await start(open, app);
      if (i === 0) {
        const page = await response.text();
        const action = /<form[^>]*\baction="([^"]+)"/.exec(page)[1].replaceAll('&amp;', '&');
        response = await open(action, { username: email, password });
      }
      assert.equal(response.status, 302, 'no second question');
      const back = new URL(response.headers.get('location'));
      assert.equal(back.origin + back.pathname, `${address(app)}/auth/oidc/callback`);
      const { status, body } = await tokens(app, back.searchParams.get('code'), verifier);
      assert.equal(status, 200);
      const claims = decode(body.id_token);
      const expected = level === 'admin' && app === 'audit' ? ['admin', 'platform-admin'] : [LEVELS[level][app]];
      assert.deepEqual(claims.resource_access[CLIENT_IDS[app]].roles.sort(), expected);
      assert.equal(claims.iss, realm);
      assert.deepEqual([claims.email, claims.email_verified], [email, true]);
    }
  });
}

test('the page is in both languages', async () => {
  for (const [language, word] of [['fi', 'Salasana'], ['en', 'Password']]) {
    const { response } = await start(browser(), 'audit', { ui_locales: language });
    assert.match(await response.text(), new RegExp(word));
  }
});

test('a code is worth nothing without the secret, and leads only to the application', async () => {
  const { response } = await start(browser(), 'audit', { redirect_uri: 'http://other.example/auth/oidc/callback' });
  assert.equal(response.status, 400);
  assert.equal((await tokens('audit', 'x', 'y', { client_secret: 'wrong' })).status, 401);
  // The password cannot be sent past the page.
  const direct = await tokens('audit', '', '', { grant_type: 'password', username: env.WB_ADMIN_EMAIL, password: env.WB_ADMIN_PASSWORD });
  assert.equal(direct.status, 400);
  assert.equal((await start(browser(), 'audit', { code_challenge: '', code_challenge_method: '' })).response.headers.get('location')?.includes('error='), true);
});
