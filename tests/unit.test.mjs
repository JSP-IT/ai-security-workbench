// Checks of the files that the setup writes and of the example. They need no Docker.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { assessment, dataset, knowledge } from '../example/texts.mjs';
import { workflow } from '../example/workflow.mjs';
import { unescape } from '../setup/sign-in.mjs';
import { agentSettings } from '../setup/agent.mjs';
import { APPS, CLIENT_IDS, EXAMPLE_PEOPLE, GROUPS, LEVELS, settings } from '../setup/names.mjs';
import { realm } from '../setup/realm.mjs';

const ENV = {
  WB_LANGUAGE: 'fi', WB_URL_SCHEME: 'http', WB_URL_PORT: ':8540', WB_DOMAIN: 'workbench.localhost', WB_EXAMPLE: 'true', WB_SIGN_IN: 'shared', WB_APPS: 'workflows,audit',
  WB_MODEL_SOURCE: 'ollama', WB_MODEL: 'gemma3:4b', WB_EMBEDDING_MODEL: 'embeddinggemma', WB_ADMIN_EMAIL: 'admin@example.com', WB_ADMIN_PASSWORD: 'one', WB_EXAMPLE_PASSWORD: 'two',
};
const secrets = Object.fromEntries(APPS.map((a) => [a, `secret-${a}`]));

test('the realm gives each group its level in every application', () => {
  for (const language of ['fi', 'en']) {
    const r = realm(settings({ ...ENV, WB_LANGUAGE: language }), secrets);
    assert.deepEqual(r.groups.map((g) => g.name), Object.values(GROUPS[language]));
    for (const [i, level] of Object.keys(LEVELS).entries()) {
      const roles = r.groups[i].clientRoles;
      for (const app of APPS) assert.equal(roles[CLIENT_IDS[app]][0], LEVELS[level][app]);
      assert.equal(Boolean(roles['realm-management']), level === 'admin', 'only administrators keep the people');
      // A role that does not exist would be left out by Keycloak without a word.
      for (const app of APPS) for (const role of roles[CLIENT_IDS[app]]) assert.ok(r.roles.client[CLIENT_IDS[app]].some((x) => x.name === role));
    }
    assert.deepEqual(r.groups.at(-1).clientRoles['security-audit-toolkit'], ['admin', 'platform-admin']);
  }
});

test('the applications can sign in only with a secret, PKCE and their own address', () => {
  const r = realm(settings(ENV), secrets);
  assert.equal(r.clients.length, 4);
  for (const c of r.clients) {
    assert.equal(c.publicClient, false);
    assert.equal(c.directAccessGrantsEnabled || c.implicitFlowEnabled || c.serviceAccountsEnabled, false);
    assert.equal(c.attributes['pkce.code.challenge.method'], 'S256');
    assert.equal(c.redirectUris.length, 1);
    assert.match(c.redirectUris[0], /^http:\/\/\w+\.workbench\.localhost:8540\/auth\/oidc\/callback$/);
  }
  assert.equal(new Set(r.clients.map((c) => c.secret)).size, 4);
});

test('example people are made only for the example', () => {
  assert.equal(realm(settings(ENV), secrets).users.length, 1 + Object.keys(EXAMPLE_PEOPLE).length);
  const own = realm(settings({ ...ENV, WB_EXAMPLE: 'false' }), secrets);
  assert.deepEqual(own.users.map((u) => u.email), ['admin@example.com']);
});

test('the agent uses the model of the settings', () => {
  assert.deepEqual(agentSettings(settings(ENV)).providers, [{ id: 'ollama', type: 'ollama', url: 'http://ollama:11434' }]);
  assert.equal(agentSettings(settings({ ...ENV, WB_MODEL_SOURCE: 'mock' })).providers[0].type, 'mock');
  assert.equal(agentSettings(settings({ ...ENV, WB_MODEL_SOURCE: 'external', WB_OLLAMA_URL: 'http://10.0.0.5:11434' })).providers[0].url, 'http://10.0.0.5:11434');
});

test('a model without a version has the name that Ollama and the cluster give it', () => {
  assert.deepEqual([settings(ENV).model.text, settings(ENV).model.embedding], ['gemma3:4b', 'embeddinggemma:latest']);
  const own = settings({ ...ENV, WB_MODEL: 'registry.example.com:5000/own/model', WB_EMBEDDING_MODEL: 'nomic-embed-text:v1.5' }).model;
  assert.deepEqual([own.text, own.embedding], ['registry.example.com:5000/own/model:latest', 'nomic-embed-text:v1.5']);
  assert.equal(settings({ ...ENV, WB_MODEL_SOURCE: 'mock' }).model.embedding, 'mock-embed');
});

test('a name that only looks local is not local', () => {
  assert.equal(settings(ENV).local, true);
  for (const domain of ['workbench.example.com', 'localhost.example.com', 'mylocalhost']) assert.equal(settings({ ...ENV, WB_DOMAIN: domain }).local, false);
});

test('the example is the same in both languages, and nothing in it is missing', () => {
  const [en, fi] = ['en', 'fi'].map((l) => ({ a: assessment(l), k: knowledge(l), d: dataset(l), w: workflow(l, { audit: { id: 'a', name: 'A' }, collection: { id: 'c', name: 'C' } }) }));
  assert.deepEqual(Object.entries(en.a.answers).map(([k, v]) => [k, v[0]]), Object.entries(fi.a.answers).map(([k, v]) => [k, v[0]]));
  assert.deepEqual(en.w.definition.nodes.map((n) => [n.id, n.type]), fi.w.definition.nodes.map((n) => [n.id, n.type]));
  assert.deepEqual(en.w.definition.edges, fi.w.definition.edges);
  for (const [l, x] of [['en', en], ['fi', fi]]) {
    assert.deepEqual(x.k.documents.map((d) => d.name).sort(), readdirSync(new URL(`../example/${l}/knowledge`, import.meta.url)).sort());
    // The questions name the first passage of a document, so each has to fit in one.
    for (const d of x.k.documents) assert.ok(d.text.length < 900, d.name);
    const ids = x.k.documents.map((d) => `${d.name}#1`);
    for (const q of x.d.questions) for (const source of q.expectedSources) assert.ok(ids.includes(source.id), source.id);
    const nodes = new Set(x.w.definition.nodes.map((n) => n.id));
    for (const e of x.w.definition.edges) assert.ok(nodes.has(e.source) && nodes.has(e.target));
    assert.ok(x.d.questions.some((q) => q.critical) && !x.d.questions.every((q) => q.critical));
  }
});

test('a proposal keeps the gap that it was made for: a person can correct only its title and its text', () => {
  const nodes = ['en', 'fi'].map((l) => Object.fromEntries(workflow(l, { audit: { id: 'a', name: 'A' }, collection: { id: 'c', name: 'C' } }).definition.nodes.map((n) => [n.id, n.config])));
  for (const { approval, send } of nodes) {
    assert.deepEqual(approval.itemFields.filter((f) => f.editable).map((f) => f.name), ['title', 'detail']);
    for (const { name } of approval.itemFields) assert.match(approval.items, new RegExp(`\\b${name}: `), name);
    assert.match(send.findings, /^map\(steps\.approval\.approvedItems, /);
    assert.match(send.findings, /severity: it\.severity, code: it\.code/);
    // Headings in a text that a person edits would be a loose way to tell which proposal belongs to which gap.
    assert.ok(!JSON.stringify([approval, send]).includes('##'));
  }
});

test('the versions agree', () => {
  const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
  const version = read('VERSION').trim();
  assert.equal(JSON.parse(read('package.json')).version, version);
  assert.match(read('CHANGELOG.md'), new RegExp(`^## \\[?${version.replaceAll('.', '\\.')}\\]?`, 'm'));
});

test('the address of a form is read from the page once, not twice', () => {
  assert.equal(unescape('https://a.example&#x2F;x?a&#x3D;1&amp;b=&quot;2&quot;'), 'https://a.example/x?a=1&b="2"');
  assert.equal(unescape('?a=&amp;quot;'), '?a=&quot;');
});
