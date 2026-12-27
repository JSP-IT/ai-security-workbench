// Connects the applications to each other and makes the example. It uses only their public APIs. It runs after every start,
// does only what has not been done, and goes on without an application that is left out or down.
import { chownSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { assessment, dataset, knowledge, names } from '/example/texts.mjs';
import { workflow } from '/example/workflow.mjs';
import { until } from './http.mjs';
import { EXAMPLE_PEOPLE, LEVELS, settings } from './names.mjs';
import { signIn, visitor } from './sign-in.mjs';

const s = settings();
const l = s.language;
const t = (en, fi) => (l === 'fi' ? fi : en);
const secrets = { setupCode: process.env.WB_SETUP_CODE };
const DAY = 86_400_000;
const NAME = {
  workflows: t('AI Workflow Toolkit', 'Tekoälytyönkulut'),
  cluster: t('Distributed AI Framework', 'Hajautettu tekoäly'),
  quality: t('RAG Quality Studio', 'RAG-laadunvarmistus'),
  audit: t('Security Audit Toolkit', 'Tietoturvakatselmus'),
};

// ---- What has been done: ids and dates, never a credential

const STATE = '/state/state.json';
const state = (() => {
  try {
    return JSON.parse(readFileSync(STATE, 'utf8'));
  } catch {
    return {};
  }
})();
function remember(values) {
  Object.assign(state, values);
  writeFileSync(`${STATE}.new`, JSON.stringify(state, null, 2));
  renameSync(`${STATE}.new`, STATE);
}
const soon = (date) => !date || new Date(date).getTime() - Date.now() < 60 * DAY;
const inDays = (days) => new Date(Date.now() + days * DAY).toISOString();
/** Names of keys tell when they were made, and two are never the same. */
const stamp = () => new Date().toISOString().slice(0, 16).replace('T', ' ');

const say = (text) => console.log(`  ${text}`);
let problems = 0;
/** One thing to do. When it does not succeed, the reason is told and the others go on. */
async function part(name, apps, work) {
  const missing = apps.filter((a) => !api[a]);
  if (missing.some((a) => !s.apps.includes(a))) return false;
  if (missing.length > 0) {
    problems++;
    say(`– ${name}: ${t('not done, because this does not answer', 'jäi tekemättä, koska tämä ei vastaa')}: ${missing.map((a) => NAME[a]).join(', ')}`);
    return false;
  }
  try {
    await work();
    say(`+ ${name}`);
    return true;
  } catch (err) {
    problems++;
    say(`! ${name}: ${err.message}`);
    return false;
  }
}

// ---- Sign in

const HEALTH = { workflows: '/api/health', cluster: '/readyz', quality: '/healthz', audit: '/health' };
/** The signed-in clients. */
const api = {};
const auth = {};
for (const app of s.apps) {
  try {
    await until(t('it does not answer', 'se ei vastaa'), 45, async () => {
      const r = await fetch(`http://proxy:8083/${app}${HEALTH[app]}`, { signal: AbortSignal.timeout(5000) });
      await r.arrayBuffer();
      return r.ok;
    });
    api[app] = await signIn(app, s, secrets, auth);
  } catch (err) {
    problems++;
    say(`! ${NAME[app]}: ${err.message}`);
  }
}

// ---- The start page

const page = () => {
  const { organizationId, assessmentId, workflowId, runId } = state;
  const at = (app, path) => (s.apps.includes(app) && path ? path : undefined);
  const value = {
    language: l,
    organization: s.organization,
    example: s.example,
    signIn: s.shared ? 'shared' : 'separate',
    apps: s.apps,
    mock: s.model.source === 'mock',
    links: {
      assessment: at('audit', assessmentId && `/o/${organizationId}/assessments/${assessmentId}`),
      imports: at('audit', organizationId && `/o/${organizationId}/imports`),
      workflow: at('workflows', workflowId && `/workflows/${workflowId}`),
      approvals: at('workflows', '/approvals'),
      jobs: at('cluster', '/jobs'),
      quality: at('quality', runId && `/#/runs/${runId}`),
    },
    ...(s.example
      ? {
          people: Object.entries(EXAMPLE_PEOPLE).map(([level, p]) => ({ level, name: `${p.first} ${p.last[l]}`, email: p.email })),
          // Only for the own computer, where the page is not for others. On a server ./workbench.sh sign-in tells it.
          ...(s.local ? { password: s.examplePassword } : {}),
        }
      : {}),
  };
  writeFileSync('/out/page/workbench.json.new', JSON.stringify(value), { mode: 0o644 });
  renameSync('/out/page/workbench.json.new', '/out/page/workbench.json');
};
page();

// ---- The cluster: this computer is its first agent

await part(t('This computer works for the cluster', 'Tämä tietokone tekee töitä klusterille'), ['cluster'], async () => {
  const c = api.cluster;
  if (!s.shared && !state.clusterLanguage) {
    await c.patch('/api/v1/me', { language: l });
    remember({ clusterLanguage: true });
  }
  const nodes = (await c.get('/api/v1/nodes')).items ?? [];
  if (!nodes.some((n) => n.name === 'workbench')) {
    const label = `workbench ${stamp()} ${Math.random().toString(36).slice(2, 8)}`;
    const { token } = await c.post('/api/v1/enrollment/tokens', { label, expiresInHours: 1 });
    writeFileSync('/out/agent/token.new', token, { mode: 0o400 });
    chownSync('/out/agent/token.new', 65532, 65532);
    renameSync('/out/agent/token.new', '/out/agent/token');
    try {
      // Only the request that was made with this token is accepted.
      const request = await until(t('the agent has not asked to join', 'agentti ei ole pyytänyt liittymistä'), 90, async () =>
        ((await c.get('/api/v1/enrollment/requests')).items ?? []).find((r) => r.tokenLabel === label && r.status === 'pending'));
      await c.post(`/api/v1/enrollment/requests/${request.id}/approve`);
    } finally {
      rmSync('/out/agent/token', { force: true });
    }
  }
  await until(t(`the agent does not offer the model ${s.model.text}`, `agentti ei tarjoa mallia ${s.model.text}`), 120, async () => {
    const models = ((await c.get('/api/v1/models')).items ?? []).map((m) => m.name ?? m.model);
    return models.includes(s.model.text) && models.includes(s.model.embedding);
  });
});

// ---- The workflows: the AI connection and the connection to the audit application

const connections = async () => (await api.workflows.get('/api/v1/connections'));
/** Makes the connection, or renews its credential and settings when they are old. */
async function connection({ key, name, kind, config, credential, days }) {
  const w = api.workflows;
  const old = (await connections()).find((c) => c.id === state[key] || (c.name === name && c.kind === kind));
  const renew = credential && (!old || soon(state[`${key}Until`]));
  const made = renew ? await credential() : null;
  let id = old?.id;
  if (!old) id = (await w.post('/api/v1/connections', { name, kind, config, ...(made ? { secret: made.secret } : {}) })).id;
  else if (made || Object.entries(config).some(([k, v]) => JSON.stringify(old.config[k]) !== JSON.stringify(v))) {
    await w.patch(`/api/v1/connections/${id}`, { config: { ...old.config, ...config }, ...(made ? { secret: made.secret } : {}) });
  }
  remember({ [key]: id, ...(made ? { [`${key}Until`]: inDays(days) } : {}) });
  if (made) await made.old?.();
  return id;
}
/** Removes the key that was in use before, when the new one has taken its place. */
const remover = (key, client, path) => {
  const id = state[key];
  return id ? () => client.call('DELETE', path(id)).catch(() => {}) : undefined;
};

let ai;
if (s.apps.includes('cluster')) {
  ai = await part(t('The workflows use the shared model through the cluster', 'Työnkulut käyttävät yhteistä mallia klusterin kautta'), ['workflows', 'cluster'], async () => {
    const id = await connection({
      key: 'clusterConnection', name: NAME.cluster, kind: 'distributed-ai', days: 365,
      config: { baseUrl: 'http://cluster:8520', dataClassification: 'internal', defaultModel: s.model.text, embeddingModel: s.model.embedding },
      credential: async () => {
        const old = remover('clusterToken', api.cluster, (x) => `/api/v1/tokens/${x}`);
        const made = await api.cluster.post('/api/v1/tokens', { name: `AI Workflow Toolkit ${stamp()}`, role: 'operator', maxClassification: 'internal', expiresInDays: 365 });
        remember({ clusterToken: made.id });
        return { secret: made.token, old };
      },
    });
    await api.workflows.patch('/api/v1/settings', { defaultConnectionId: id });
  });
} else {
  ai = await part(t('The workflows have an AI model', 'Työnkuluilla on tekoälymalli'), ['workflows'], async () => {
    const id = s.model.source === 'mock'
      ? (await connections()).find((c) => c.kind === 'mock')?.id ?? (await connection({ key: 'mockConnection', name: 'Mock', kind: 'mock', config: {} }))
      : await connection({ key: 'ollamaConnection', name: 'Ollama', kind: 'ollama', config: { baseUrl: s.model.ollamaUrl, defaultModel: s.model.text, embeddingModel: s.model.embedding } });
    await api.workflows.patch('/api/v1/settings', { defaultConnectionId: id });
  });
}

const organization = await part(t(`The organisation ${s.organization}`, `Organisaatio ${s.organization}`), ['audit'], async () => {
  const rows = await api.audit.get('/api/v1/platform/organizations');
  const found = (rows.items ?? rows).find((o) => o.name === s.organization);
  const id = found?.id ?? (await api.audit.post('/api/v1/platform/organizations', { name: s.organization, businessId: null, industry: null, language: l })).id;
  remember({ organizationId: id });
});
const org = `/api/v1/organizations/${state.organizationId}`;

const audit = organization && (await part(t('The workflows may send findings to the audit application', 'Työnkulut saavat lähettää havaintoja katselmussovellukseen'), ['workflows', 'audit'], async () => {
  await connection({
    key: 'auditConnection', name: NAME.audit, kind: 'security-audit', days: 365,
    config: { baseUrl: 'http://proxy:8081' },
    credential: async () => {
      const old = remover('auditToken', api.audit, (x) => `${org}/import-tokens/${x}`);
      const made = await api.audit.post(`${org}/import-tokens`, { name: `AI Workflow Toolkit ${stamp()}`, days: 365 });
      remember({ auditToken: made.id });
      return { secret: made.token, old };
    },
  });
}));

// ---- The guidelines and the workflow

const text = knowledge(l);
const collection = ai && (await part(text.name, ['workflows'], async () => {
  const w = api.workflows;
  const all = await w.get('/api/v1/collections');
  let mine = all.find((c) => c.id === state.collectionId) ?? all.find((c) => c.name === text.name);
  mine ??= await w.post('/api/v1/collections', { name: text.name, description: text.description });
  remember({ collectionId: mine.id });
  if (s.example && !state.documents) {
    for (const d of text.documents) await w.post(`/api/v1/collections/${mine.id}/sources`, { source: d.name, text: d.text });
    remember({ documents: true });
  }
}));

const ready = collection && audit && (await part(t(`The workflow ${names(l).workflow}`, `Työnkulku ${names(l).workflow}`), ['workflows', 'audit'], async () => {
  const w = api.workflows;
  if (!state.workflowId) {
    const { workflow: made, missing } = await w.post('/api/v1/workflows/import', workflow(l, {
      audit: { id: state.auditConnection, name: NAME.audit },
      collection: { id: state.collectionId, name: text.name },
    }));
    if (missing.length > 0) throw new Error(t('the workflow does not find its connections', 'työnkulku ei löydä yhteyksiään'));
    remember({ workflowId: made.id });
  }
  if (!state.published) {
    await w.post(`/api/v1/workflows/${state.workflowId}/publish`);
    remember({ published: true });
  }
  if (!state.triggerId) {
    const trigger = await w.post(`/api/v1/workflows/${state.workflowId}/triggers`, { kind: 'webhook', name: names(l).trigger, config: { auth: 'signature', input: { event: '{{ body }}' } } });
    remember({ triggerId: trigger.id });
  }
}));

const told = ready && (await part(t('The audit application tells the workflows when an assessment is completed', 'Katselmussovellus kertoo työnkuluille, kun katselmus valmistuu'), ['workflows', 'audit'], async () => {
  if (state.webhook) return;
  const url = `http://workflows:8530/hooks/${state.triggerId}`;
  const old = await api.audit.get(`${org}/webhook`).catch((err) => (err.status === 404 ? null : Promise.reject(err)));
  if (old?.url && old.url !== url) throw new Error(t('the organisation already has another webhook, which was left as it is', 'organisaatiolla on jo toinen webhook, joka jätettiin ennalleen'));
  const { secret } = await api.workflows.patch(`/api/v1/triggers/${state.triggerId}`, { newSecret: true });
  await api.audit.put(`${org}/webhook`, { url, enabled: true, assessmentCompleted: true, riskCritical: false, includeReport: true, secret });
  if (old?.url) await api.audit.post(`${org}/webhook/secret`, { secret });
  remember({ webhook: true });
}));

// ---- The search of the workflows is measured by the quality application

const measured = collection && (await part(t('The quality application can measure the search of the workflows', 'Laatusovellus voi mitata työnkulkujen haun laatua'), ['workflows', 'quality'], async () => {
  const q = api.quality;
  if (!state.endpointId) {
    const all = (await q.get('/api/v1/endpoints')).items ?? [];
    const url = `http://workflows:8530/api/v1/collections/${state.collectionId}/evaluate`;
    const made = all.find((e) => e.name === names(l).endpoint) ?? (await q.post('/api/v1/endpoints', {
      name: names(l).endpoint, description: '', adapter: 'rest', settings: { topK: 4, timeoutMs: 120_000, rest: { url } },
    }));
    remember({ endpointId: made.id, qualityUntil: null });
  }
  if (soon(state.qualityUntil)) {
    const old = remover('qualityKey', api.workflows, (x) => `/api/v1/api-keys/${x}`);
    const key = await api.workflows.post('/api/v1/api-keys', { name: `RAG Quality Studio ${stamp()}`, role: 'operator', days: 365 });
    await q.put(`/api/v1/endpoints/${state.endpointId}/secret`, { secret: key.key });
    remember({ qualityKey: key.id, qualityUntil: inDays(365) });
    await old?.();
  }
}));

// ---- The example company

if (s.example) {
  if (!s.shared) {
    const add = {
      workflows: async (have, p, role) => have.includes(p.email) || (await api.workflows.post('/api/v1/members', { name: p.name, email: p.email, role, password: s.examplePassword })),
      cluster: async (have, p, role) => have.includes(p.email) || (await api.cluster.post('/api/v1/users', { email: p.email, displayName: p.name, role, language: l, password: s.examplePassword })),
      quality: async (have, p, role) => have.includes(p.email) || (await api.quality.post('/api/v1/people', { name: p.name, email: p.email, role, password: s.examplePassword })),
      audit: async (have, p, role) => {
        if (have.includes(p.email)) return;
        const { token } = await api.audit.post(`${org}/members`, { name: p.name, email: p.email, role });
        // This signs the new person in, so it does not go through the session of the administrator.
        await visitor('audit', s).post('/api/v1/setup-links/use', { token, password: s.examplePassword });
      },
    };
    const list = { workflows: '/api/v1/members', cluster: '/api/v1/users', quality: '/api/v1/people', audit: `${org}/members` };
    for (const app of s.apps) {
      if (app === 'audit' && !organization) continue;
      if (state.people?.includes(app)) continue;
      await part(t(`Example people: ${NAME[app]}`, `Esimerkkihenkilöt: ${NAME[app]}`), [app], async () => {
        const rows = await api[app].get(list[app]);
        const have = (rows.items ?? rows).map((p) => p.email);
        for (const [level, p] of Object.entries(EXAMPLE_PEOPLE)) await add[app](have, { email: p.email, name: `${p.first} ${p.last[l]}` }, LEVELS[level][app]);
        remember({ people: [...(state.people ?? []), app] });
      });
    }
  }

  if (organization) {
    const a = assessment(l);
    const waiting = s.apps.includes('workflows') && !state.webhook;
    await part(t(`The assessment: ${a.title}`, `Katselmus: ${a.title}`), ['audit'], async () => {
      const c = api.audit;
      const path = () => `${org}/assessments/${state.assessmentId}`;
      if (!state.assessmentId) {
        const templates = await c.get(`${org}/templates`);
        const template = (templates.items ?? templates).find((x) => x.name === a.template);
        if (!template) throw new Error(t('its template is missing', 'sen pohja puuttuu'));
        const made = await c.post(`${org}/assessments`, { title: a.title, scope: a.scope, templateId: template.id, leadId: null, dueOn: null });
        remember({ assessmentId: made.id });
      }
      if (!state.answered) {
        const view = await c.get(path());
        for (const item of view.items) {
          const [result, notes] = a.answers[item.code] ?? ['met', ''];
          if (item.result === 'notAssessed') await c.put(`${path()}/items/${item.id}`, { result, notes, rowVersion: item.rowVersion });
        }
        const now = await c.get(path());
        await c.put(path(), { title: now.title, scope: now.scope, summary: a.summary, leadId: now.lead?.id ?? null, dueOn: now.dueOn, rowVersion: now.rowVersion });
        remember({ answered: true });
      }
      if (waiting || state.completed) return;
      await c.post(`${path()}/status`, { status: 'inReview' });
      // From here the example goes on by itself: the audit application tells the workflows.
      await c.post(`${path()}/status`, { status: 'completed' });
      remember({ completed: true, sent: Boolean(told) });
    });
    // The workflows came later than the assessment: it is completed again, so that they hear about it.
    if (told && state.completed && !state.sent) {
      await part(t('The assessment is told to the workflows', 'Katselmus kerrotaan työnkuluille'), ['audit', 'workflows'], async () => {
        const path = `${org}/assessments/${state.assessmentId}/status`;
        for (const status of ['inProgress', 'inReview', 'completed']) await api.audit.post(path, { status });
        remember({ sent: true });
      });
    }
  }

  await part(t('Test questions for the search', 'Testikysymykset haulle'), ['quality'], async () => {
    if (state.datasetId) return;
    const d = dataset(l);
    const all = (await api.quality.get('/api/v1/datasets')).items ?? [];
    const made = all.find((x) => x.name === d.dataset.name) ?? (await api.quality.post('/api/v1/datasets/import', d));
    remember({ datasetId: made.id ?? made.dataset?.id });
  });
  if (measured && state.datasetId && !state.runId) {
    await part(names(l).run, ['quality', 'workflows'], async () => {
      const run = await api.quality.post('/api/v1/runs', { datasetId: state.datasetId, endpointId: state.endpointId, label: names(l).run, kValues: [1, 3] });
      remember({ runId: run.id });
    });
  }
}
page();
process.exitCode = problems > 0 ? 1 : 0;
