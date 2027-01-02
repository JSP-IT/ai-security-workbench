// Connects the applications to each other and makes the example. It uses only their public APIs. It runs after every start,
// does only what has not been done, and goes on without an application that is left out or down.
import { chownSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { assessment, dataset, knowledge, names } from '/example/texts.mjs';
import { FORM, workflow } from '/example/workflow.mjs';
import { until } from './http.mjs';
import { EXAMPLE_PEOPLE, LEVELS, settings } from './names.mjs';
import { Refused, signIn, visitor } from './sign-in.mjs';

const s = settings();
const l = s.language;
const t = (en, fi) => (l === 'fi' ? fi : en);
const secrets = { setupCode: process.env.WB_SETUP_CODE };
const DAY = 86_400_000;
/** What the example asks from the search: no errors, hardly fewer right sources than in the baseline, and no failure in a critical question. */
const CRITERIA = { k: 3, hitRate: { min: null, maxDecreasePoints: 10 }, errorRate: { max: 0, maxIncreasePoints: null }, criticalQuestions: true };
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
/** Keys are renewed when half of their year is left, so that two starts in a year are enough. */
const soon = (date) => !date || new Date(date).getTime() - Date.now() < 183 * DAY;
const inDays = (days) => new Date(Date.now() + days * DAY).toISOString();
/** Names of keys tell when they were made, and two are never the same. */
const stamp = () => `${new Date().toISOString().slice(0, 16).replace('T', ' ')} ${Math.random().toString(36).slice(2, 6)}`;

/** An installation from the time of an earlier workflow. It keeps what it has, until somebody asks for the new ones. */
const earlier = Boolean(state.workflowId) && (state.workflowForm ?? 1) < FORM;
const asked = process.env.WB_NEW_WORKFLOWS === 'true';
const renew = earlier && asked;

const say = (text) => console.log(`  ${text}`);
let problems = 0;
let changes = 0;

// ---- Sign in, only when there is something to do in the application

const HEALTH = { workflows: '/api/health', cluster: '/readyz', quality: '/healthz', audit: '/health' };
/** The signed-in clients. */
const api = {};
const auth = {};
/** Why an application cannot be used now. It is told once. */
const closed = {};
/** After a refusal the same password is not tried in the other applications. */
let refused = false;
async function open(app) {
  if (api[app] || closed[app]) return;
  try {
    await until(t('it does not answer', 'se ei vastaa'), 45, async () => {
      const r = await fetch(`http://proxy:8083/${app}${HEALTH[app]}`, { signal: AbortSignal.timeout(5000) });
      await r.arrayBuffer();
      return r.ok;
    });
    if (refused) closed[app] = t('the sign-in was not tried', 'kirjautumista ei kokeiltu');
    else api[app] = await signIn(app, s, secrets, auth);
  } catch (err) {
    closed[app] = err.message;
    if (!(err instanceof Refused)) return say(`! ${NAME[app]}: ${err.message}`);
    refused = true;
    closed[app] = t('the sign-in was not accepted', 'kirjautumista ei hyväksytty');
    say(`! ${NAME[app]}: ${t(`the sign-in of the administrator ${s.admin.email} was not accepted.`, `ylläpitäjän ${s.admin.email} kirjautumista ei hyväksytty.`)}`);
    say(err.secondStep
      ? t('  It asks for something more than the password. Make another administrator for the workbench without a second step, and give it with ./workbench.sh admin-password',
        '  Se kysyy muutakin kuin salasanan. Tee työpöydälle toinen ylläpitäjä ilman toista vaihetta ja anna se komennolla ./workbench.sh admin-password')
      : t('  If the password has been changed, give the present one with ./workbench.sh admin-password and start again.',
        '  Jos salasana on vaihdettu, anna nykyinen komennolla ./workbench.sh admin-password ja käynnistä uudelleen.'));
  }
}

const list = (answer) => answer.items ?? answer;

/** One thing to do. What has been done is left as it is, without signing in. When something does not succeed, the reason is
 *  told and the others go on.
 *  @returns whether it is in its place */
async function part(name, apps, todo, work) {
  if (apps.some((a) => !s.apps.includes(a))) return false;
  if (!todo) return true;
  changes++;
  for (const app of apps) await open(app);
  const missing = apps.filter((a) => closed[a]);
  if (missing.length > 0) {
    problems++;
    say(`– ${name}: ${t('not done', 'jäi tekemättä')}. ${missing.map((a) => `${NAME[a]}: ${closed[a]}`).join('. ')}`);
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

// ---- The start page

const page = () => {
  const { organizationId, assessmentId, workflowId, criticalId, runId, weeklyId } = state;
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
      critical: at('workflows', criticalId && `/workflows/${criticalId}`),
      jobs: at('cluster', '/jobs'),
      quality: at('quality', runId && `/#/runs/${runId}`),
      weekly: at('workflows', weeklyId && `/workflows/${weeklyId}`),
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

const models = `${s.model.text} ${s.model.embedding}`;
await part(t('This computer works for the cluster', 'Tämä tietokone tekee töitä klusterille'), ['cluster'], state.clusterModels !== models || (!s.shared && !state.clusterLanguage), async () => {
  const c = api.cluster;
  if (!s.shared && !state.clusterLanguage) {
    await c.patch('/api/v1/me', { language: l });
    remember({ clusterLanguage: true });
  }
  const nodes = (await c.get('/api/v1/nodes')).items ?? [];
  if (!nodes.some((n) => n.name === 'workbench')) {
    const label = `workbench ${stamp()}`;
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
  await until(t(`the agent does not offer the models ${s.model.text} and ${s.model.embedding}`, `agentti ei tarjoa malleja ${s.model.text} ja ${s.model.embedding}`), 120, async () => {
    const offered = ((await c.get('/api/v1/models')).items ?? []).map((m) => m.name ?? m.model);
    return offered.includes(s.model.text) && offered.includes(s.model.embedding);
  });
  remember({ clusterModels: models });
});

// ---- The workflows: the AI connection and the connection to the audit application

/** Whether the connection has to be made, or changed, or gets a new credential. */
const stale = ({ key, config, credential }) => !state[key] || (credential && soon(state[`${key}Until`])) || state[`${key}Config`] !== JSON.stringify(config);
const connections = () => api.workflows.get('/api/v1/connections');
async function connection({ key, name, kind, config, credential }) {
  const w = api.workflows;
  const old = (await connections()).find((c) => c.id === state[key] || (c.name === name && c.kind === kind));
  // To another address the workflows do not take the credential along: it is given again.
  const moved = old && old.config.baseUrl !== config.baseUrl;
  const made = credential && (!old || moved || soon(state[`${key}Until`])) ? await credential() : null;
  let id = old?.id;
  if (!old) id = (await w.post('/api/v1/connections', { name, kind, config, ...(made ? { secret: made.secret } : {}) })).id;
  else await w.patch(`/api/v1/connections/${id}`, { config: { ...old.config, ...config }, ...(made ? { secret: made.secret } : {}) });
  remember({ [key]: id, [`${key}Config`]: JSON.stringify(config), ...(made ? { [`${key}Until`]: inDays(365) } : {}) });
  if (made) await made.old?.();
}
/** The model that the workflows use when a step does not name another. */
async function useByDefault(key) {
  await api.workflows.patch('/api/v1/settings', { defaultConnectionId: state[key] });
  remember({ defaultConnection: key });
}
/** Removes the key that was in use before, when the new one has taken its place. */
const remover = (key, client, path) => {
  const id = state[key];
  return id ? () => client.call('DELETE', path(id)).catch(() => {}) : undefined;
};

let ai;
if (s.apps.includes('cluster')) {
  const cluster = {
    key: 'clusterConnection', name: NAME.cluster, kind: 'distributed-ai',
    config: { baseUrl: 'http://cluster:8520', dataClassification: 'internal', defaultModel: s.model.text, embeddingModel: s.model.embedding },
    credential: async () => {
      const old = remover('clusterToken', api.cluster, (x) => `/api/v1/tokens/${x}`);
      const made = await api.cluster.post('/api/v1/tokens', { name: `AI Workflow Toolkit ${stamp()}`, role: 'operator', maxClassification: 'internal', expiresInDays: 365 });
      remember({ clusterToken: made.id });
      return { secret: made.token, old };
    },
  };
  ai = await part(t('The workflows use the shared model through the cluster', 'Työnkulut käyttävät yhteistä mallia klusterin kautta'), ['workflows', 'cluster'], stale(cluster) || state.defaultConnection !== cluster.key, async () => {
    await connection(cluster);
    await useByDefault(cluster.key);
  });
} else {
  const direct = s.model.source === 'mock'
    ? { key: 'mockConnection', name: 'Mock', kind: 'mock', config: {} }
    : { key: 'ollamaConnection', name: 'Ollama', kind: 'ollama', config: { baseUrl: s.model.ollamaUrl, defaultModel: s.model.text, embeddingModel: s.model.embedding } };
  ai = await part(t('The workflows have an AI model', 'Työnkuluilla on tekoälymalli'), ['workflows'], stale(direct) || state.defaultConnection !== direct.key, async () => {
    const ready = direct.kind === 'mock' && (await connections()).find((c) => c.kind === 'mock');
    if (ready) remember({ [direct.key]: ready.id, [`${direct.key}Config`]: JSON.stringify(direct.config) });
    else await connection(direct);
    await useByDefault(direct.key);
  });
}

const organization = await part(t(`The organisation ${s.organization}`, `Organisaatio ${s.organization}`), ['audit'], !state.organizationId, async () => {
  const rows = await api.audit.get('/api/v1/platform/organizations');
  const found = (rows.items ?? rows).find((o) => o.name === s.organization);
  const id = found?.id ?? (await api.audit.post('/api/v1/platform/organizations', { name: s.organization, businessId: null, industry: null, language: l })).id;
  remember({ organizationId: id });
});
const org = `/api/v1/organizations/${state.organizationId}`;

const toAudit = {
  key: 'auditConnection', name: NAME.audit, kind: 'security-audit',
  config: { baseUrl: 'http://proxy:8081' },
  credential: async () => {
    const old = remover('auditToken', api.audit, (x) => `${org}/import-tokens/${x}`);
    const made = await api.audit.post(`${org}/import-tokens`, { name: `AI Workflow Toolkit ${stamp()}`, days: 365 });
    remember({ auditToken: made.id });
    return { secret: made.token, old };
  },
};
const audit = organization && (await part(t('The workflows may send findings to the audit application', 'Työnkulut saavat lähettää havaintoja katselmussovellukseen'), ['workflows', 'audit'], stale(toAudit), () => connection(toAudit)));

// ---- The guidelines and the workflow

const text = knowledge(l);
const collection = ai && (await part(text.name, ['workflows'], !state.collectionId || (s.example && !state.documents), async () => {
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

/** Gives a workflow its next version. The earlier ones stay in its history, where anybody who may edit can take one back. */
async function nextVersion(id, definition) {
  const w = api.workflows;
  const { revision } = await w.get(`/api/v1/workflows/${id}`);
  await w.put(`/api/v1/workflows/${id}/draft`, { revision, definition });
  await w.post(`/api/v1/workflows/${id}/publish`);
}
/** A workflow from a template of the application, with the choices that the template leaves open. */
async function fromTemplate(key, options, choices) {
  const made = await api.workflows.post(`/api/v1/templates/${key}/use`, { language: l, ...options });
  const { draft } = await api.workflows.get(`/api/v1/workflows/${made.id}`);
  for (const node of draft.nodes) Object.assign(node.config, choices[node.type]);
  return { id: made.id, definition: draft };
}
const signedTrigger = (id, name) => api.workflows.post(`/api/v1/workflows/${id}/triggers`, { kind: 'webhook', name, config: { auth: 'signature', input: { event: '{{ body }}' } } });

const ready = collection && audit && (await part(t(`The workflow ${names(l).workflow}`, `Työnkulku ${names(l).workflow}`), ['workflows', 'audit'], !state.workflowId || !state.published || !state.triggerId || renew, async () => {
  const w = api.workflows;
  const file = workflow(l, { audit: { id: state.auditConnection, name: NAME.audit }, collection: { id: state.collectionId, name: text.name } });
  if (!state.workflowId) {
    const { workflow: made, missing } = await w.post('/api/v1/workflows/import', file);
    if (missing.length > 0) throw new Error(t('the workflow does not find its connections', 'työnkulku ei löydä yhteyksiään'));
    remember({ workflowId: made.id, workflowForm: FORM });
  } else if (renew) {
    await nextVersion(state.workflowId, file.definition);
    // The weekly one follows below, also on the next start when this one is interrupted.
    remember({ workflowForm: FORM, published: true, weeklyPublished: false });
  }
  if (!state.published) {
    await w.post(`/api/v1/workflows/${state.workflowId}/publish`);
    remember({ published: true });
  }
  if (!state.triggerId) remember({ triggerId: (await signedTrigger(state.workflowId, names(l).trigger)).id });
}));

/** Lets the audit application tell a trigger of the workflows about one event. An organisation can have several webhooks. */
async function webhook(triggerId, name, events) {
  const url = `http://workflows:8530/hooks/${triggerId}`;
  const old = list(await api.audit.get(`${org}/webhooks`)).find((x) => x.url === url);
  const { secret } = await api.workflows.patch(`/api/v1/triggers/${triggerId}`, { newSecret: true });
  if (old) await api.audit.post(`${org}/webhooks/${old.id}/secret`, { secret });
  else await api.audit.post(`${org}/webhooks`, { name, url, enabled: true, assessmentCompleted: false, riskCritical: false, includeReport: false, ...events, secret });
}
const told = ready && (await part(t('The audit application tells the workflows when an assessment is completed', 'Katselmussovellus kertoo työnkuluille, kun katselmus valmistuu'), ['workflows', 'audit'], !state.webhook, async () => {
  await webhook(state.triggerId, names(l).webhooks.completed, { assessmentCompleted: true, includeReport: true });
  remember({ webhook: true });
}));

if (ready && (!earlier || asked)) {
  const critical = await part(t('The workflow for a critical risk', 'Työnkulku kriittiselle riskille'), ['workflows'], !state.criticalPublished || !state.criticalTrigger, async () => {
    const choices = { 'ai.rag': { collectionId: state.collectionId }, 'findings.send': { connectionId: state.auditConnection } };
    if (!state.criticalPublished) {
      const made = state.criticalId ? null : await fromTemplate('critical-risk', {}, choices);
      if (made) remember({ criticalId: made.id });
      const definition = made?.definition ?? (await api.workflows.get(`/api/v1/workflows/${state.criticalId}`)).draft;
      for (const node of definition.nodes) Object.assign(node.config, choices[node.type]);
      await nextVersion(state.criticalId, definition);
      remember({ criticalPublished: true });
    }
    if (!state.criticalTrigger) remember({ criticalTrigger: (await signedTrigger(state.criticalId, names(l).criticalTrigger)).id });
  });
  if (critical) {
    await part(t('The audit application tells the workflows when a risk becomes critical', 'Katselmussovellus kertoo työnkuluille, kun riskistä tulee kriittinen'), ['workflows', 'audit'], !state.criticalWebhook, async () => {
      // Only the risk goes, without a report.
      await webhook(state.criticalTrigger, names(l).webhooks.critical, { riskCritical: true });
      remember({ criticalWebhook: true });
    });
  }
}

// ---- The search of the workflows is measured by the quality application

const measured = collection && (await part(t('The quality application can measure the search of the workflows', 'Laatusovellus voi mitata työnkulkujen haun laatua'), ['workflows', 'quality'], !state.endpointId || soon(state.qualityUntil), async () => {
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

const toQuality = {
  key: 'qualityConnection', name: NAME.quality, kind: 'rag-quality',
  // The results have links that begin with this address, so it is the one that people use. Here it leads to the proxy. The
  // workflows do not trust a certificate that Caddy has made itself, and then the way is inside and the links do not open.
  config: { baseUrl: s.ownCertificate ? 'http://proxy:8083/quality' : s.url('quality') },
  credential: async () => {
    const old = remover('qualityToken', api.quality, (x) => `/api/v1/tokens/${x}`);
    const made = await api.quality.post('/api/v1/tokens', { name: `AI Workflow Toolkit ${stamp()}`, role: 'operator', days: 365 });
    remember({ qualityToken: made.id });
    return { secret: made.token, old };
  },
};
const measures = await part(t('The workflows may start measurements in the quality application', 'Työnkulut voivat käynnistää mittauksia laatusovelluksessa'), ['workflows', 'quality'], stale(toQuality), () => connection(toQuality));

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
      await part(t(`Example people: ${NAME[app]}`, `Esimerkkihenkilöt: ${NAME[app]}`), [app], !state.people?.includes(app), async () => {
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
    await part(t(`The assessment: ${a.title}`, `Katselmus: ${a.title}`), ['audit'], !state.answered || (!waiting && !state.completed), async () => {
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
      await part(t('The assessment is told to the workflows', 'Katselmus kerrotaan työnkuluille'), ['audit', 'workflows'], true, async () => {
        const path = `${org}/assessments/${state.assessmentId}/status`;
        for (const status of ['inProgress', 'inReview', 'completed']) await api.audit.post(path, { status });
        remember({ sent: true });
      });
    }
  }

  await part(t('Test questions for the search', 'Testikysymykset haulle'), ['quality'], !state.datasetId, async () => {
    const d = dataset(l);
    const all = (await api.quality.get('/api/v1/datasets')).items ?? [];
    const made = all.find((x) => x.name === d.dataset.name) ?? (await api.quality.post('/api/v1/datasets/import', d));
    remember({ datasetId: made.id ?? made.dataset?.id });
  });
  if (measured && state.datasetId) {
    await part(names(l).run, ['quality', 'workflows'], !state.runId, async () => {
      const run = await api.quality.post('/api/v1/runs', { datasetId: state.datasetId, endpointId: state.endpointId, label: names(l).run, kValues: [1, 3] });
      remember({ runId: run.id });
    });
  }
  if (measured && state.runId && (!earlier || asked)) {
    await part(t('The first measurement is the approved baseline', 'Ensimmäinen mittaus on hyväksytty perustaso'), ['quality'], !state.baseline, async () => {
      const q = api.quality;
      const pair = `datasetId=${state.datasetId}&endpointId=${state.endpointId}`;
      // What a person has approved already is not changed.
      if (list(await q.get(`/api/v1/baselines?${pair}`)).length === 0) {
        await until(t('the measurement is not ready', 'mittaus ei ole valmis'), 300, async () => (await q.get(`/api/v1/runs/${state.runId}`)).status === 'completed');
        await q.put(`/api/v1/datasets/${state.datasetId}/criteria/${state.endpointId}`, CRITERIA);
        await q.post('/api/v1/baselines', { runId: state.runId, comment: names(l).baseline });
      }
      remember({ baseline: true });
    });
  }
  if (measures && measured && audit && state.datasetId) {
    await part(t('The workflow that measures the search every week', 'Työnkulku, joka mittaa haun laadun joka viikko'), ['workflows', 'quality', 'audit'], !state.weeklyPublished, async () => {
      const w = api.workflows;
      const made = await fromTemplate('search-quality', { timeZone: process.env.WB_TIME_ZONE || 'Europe/Helsinki' }, {
        'quality.measure': { connectionId: state.qualityConnection, datasetId: state.datasetId, endpointId: state.endpointId },
        'findings.send': { connectionId: state.auditConnection },
      });
      if (state.weeklyId) {
        // Only the definition is needed: the workflow that is there keeps its schedule and its history.
        await w.patch(`/api/v1/workflows/${made.id}`, { archived: true });
        await w.call('DELETE', `/api/v1/workflows/${made.id}`);
      } else remember({ weeklyId: made.id });
      await nextVersion(state.weeklyId, made.definition);
      remember({ weeklyPublished: true });
    });
  }
}
page();
if (changes === 0) say(t('Everything has already been connected.', 'Kaikki on jo yhdistetty.'));
if (earlier && !asked) {
  say(t('There are newer workflows: a decision about each proposal, and a workflow for critical risks. Yours go on as they are.', 'Uusia työnkulkuja on saatavilla: päätös jokaisesta ehdotuksesta erikseen ja työnkulku kriittisille riskeille. Nykyiset toimivat ennallaan.'));
  say(t('  Take them into use with ./workbench.sh start --new-workflows. What you have changed stays in the version history of the workflow.', '  Ota ne käyttöön komennolla ./workbench.sh start --new-workflows. Omat muutoksesi jäävät työnkulun versiohistoriaan.'));
}
process.exitCode = problems > 0 ? 1 : 0;
