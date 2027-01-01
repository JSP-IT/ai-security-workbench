// The example case from one end to the other, in a workbench that has just been started with --mock and the example.
// It decides the waiting approval, so it runs once for each installation: node --test tests/example.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assessment, knowledge } from '../example/texts.mjs';
import { HttpError, until, wait } from '../setup/http.mjs';
import { address, admin, as, env, list } from './lib.mjs';

const gaps = Object.entries(assessment(env.WB_LANGUAGE).answers).filter(([, [result]]) => result === 'notMet' || result === 'partial');
const MARK = 'By a person';
const RISK = { en: 'Remote access lacks two-step sign-in', fi: 'Etäyhteydestä puuttuu kaksivaiheinen kirjautuminen' }[env.WB_LANGUAGE];

const workflows = await as('workflows', 'user@example.com');
const audit = await as('audit', 'auditor@example.com');
const org = `/api/v1/organizations/${list(await audit.get('/api/v1/me')).organizations[0].id}`;
const administrator = await admin('audit');
let run;
let approval;

/** What the webhook of an event has sent: assessmentCompleted or riskCritical. */
async function deliveries(event) {
  const [webhook, ...others] = list(await administrator.get(`${org}/webhooks`)).filter((w) => w[event]);
  assert.equal(others.length, 0, 'one webhook for each event');
  return list(await administrator.get(`${org}/webhooks/${webhook.id}/deliveries`));
}
const delivered = (event) => until('the message has not gone', 30, async () => {
  const all = await deliveries(event);
  return all.length > 0 && all.every((d) => d.status !== 'pending') && all;
});
const pending = async () => list(await workflows.get('/api/v1/approvals'));
const status = (id, wanted) => until(`the run has not ended as ${wanted}`, 60, async () => (await workflows.get(`/api/v1/runs/${id}`)).status === wanted);

test('1: a completed assessment starts the workflow with a signed message', async () => {
  const assessments = list(await audit.get(`${org}/assessments`));
  assert.equal(assessments.length, 1);
  assert.equal(assessments[0].status, 'completed');
  const sent = await delivered('assessmentCompleted');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].event, 'assessment.completed');
  assert.equal(sent[0].status, 'delivered');
  assert.equal(sent[0].reportLeftOut, false);
  assert.equal((await deliveries('riskCritical')).length, 0);
  const runs = list(await workflows.get('/api/v1/runs'));
  assert.equal(runs.length, 1);
  assert.equal(runs[0].source, 'webhook');
});

test('2: the workflow goes through every gap, and the texts are one job of the cluster', async () => {
  const { id } = await until('nothing waits for a decision', 90, async () => (await pending()).find((a) => a.runId));
  approval = await workflows.get(`/api/v1/approvals/${id}`);
  run = await workflows.get(`/api/v1/runs/${approval.runId}`);
  const output = (step) => run.steps.find((s) => (s.nodeId ?? s.node) === step)?.output;
  assert.equal(output('gaps').list.length, gaps.length);
  assert.equal(output('proposals').items.length, gaps.length);
  assert.deepEqual(approval.items.map((i) => i.data.code).sort(), gaps.map(([code]) => code).sort());
  const remote = approval.items.find((i) => i.data.code === 'MFA-2').data;
  assert.equal(remote.title, RISK);
  assert.equal(remote.severity, 'high', 'by the rule');
  assert.ok(remote.detail && remote.guideline && remote.observation);
  const jobs = list(await (await admin('cluster')).get('/api/v1/jobs?limit=200')).filter((j) => /inference/.test(j.name));
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].itemCount, gaps.length);
});

/** The decisions: one proposal is corrected, one rejected and the rest approved as they are. */
const decisions = (change = {}) => approval.items.map(({ index, data }) => ({
  index,
  decision: data.code === 'AWA-2' ? 'rejected' : 'approved',
  ...(data.code === 'IAM-2' ? { data: { detail: `${data.detail} ${MARK}`, ...change } } : {}),
}));
const refused = (code) => (err) => err instanceof HttpError && err.status === code;

test('3: only a person who may decide does so, on each proposal', async () => {
  const decide = `/api/v1/approvals/${approval.id}/decide`;
  const reader = await as('workflows', 'viewer@example.com');
  await assert.rejects(reader.post(decide, { decision: 'approved', items: decisions() }), refused(403));
  await assert.rejects(workflows.post(decide, { decision: 'approved', items: decisions({ severity: 'low' }) }), refused(400), 'the severity comes from the assessment');
  await assert.rejects(workflows.post(decide, { decision: 'approved', items: decisions().slice(1) }), refused(400), 'no proposal is left without a decision');
  assert.equal(list(await audit.get(`${org}/imports`)).length, 0, 'nothing is sent before the decision');
  await workflows.post(decide, { decision: 'approved', items: decisions() });
  await status(run.id, 'succeeded');
});

test('4: the approved findings wait for a decision in the audit application', async () => {
  const imports = list(await audit.get(`${org}/imports`));
  assert.equal(imports.length, 1);
  const { findings } = await audit.get(`${org}/imports/${imports[0].id}`);
  assert.equal(findings.length, gaps.length - 1);
  assert.ok(findings.every((f) => f.status === 'new'));
  const remote = findings.find((f) => f.title === RISK);
  assert.equal(remote.severity, 'high', 'by the rule');
  assert.ok(remote.detail.length > 60, 'the proposal is there');
  const title = (code) => approval.items.find((i) => i.data.code === code).data.title;
  assert.deepEqual(findings.filter((f) => f.detail.includes(MARK)).map((f) => f.title), [title('IAM-2')], 'as the person corrected it');
  assert.ok(!findings.some((f) => f.title === title('AWA-2')), 'what was rejected is not sent');
  assert.equal(list(await audit.get(`${org}/risks`)).length, 0, 'nothing became a risk by itself');
});

test('it does not go round: what comes back starts nothing', async () => {
  await wait(8000);
  assert.equal(list(await workflows.get('/api/v1/runs')).length, 1);
  assert.equal((await deliveries('assessmentCompleted')).length, 1);
  assert.equal((await deliveries('riskCritical')).length, 0);
});

test('a critical risk starts its own workflow, which changes nothing in the risk', async () => {
  const title = { en: 'Nobody can restore the customer register', fi: 'Kukaan ei osaa palauttaa asiakasrekisteriä' }[env.WB_LANGUAGE];
  const make = (likelihood) => audit.post(`${org}/risks`, { title: `${title} ${likelihood}`, likelihood, impact: 5 });
  const risk = async (id) => audit.get(`${org}/risks/${id}`);
  await make(2);
  const { id } = await make(5);
  const before = await risk(id);
  assert.equal(before.severity, 'critical');
  const [message, ...more] = await delivered('riskCritical');
  assert.equal(more.length, 0, 'the smaller risk is not told');
  assert.equal(message.status, 'delivered');

  const [{ id: waiting }] = await until('nothing waits for a decision', 90, async () => {
    const found = (await pending()).filter((a) => a.title.includes(title));
    return found.length > 0 && found;
  });
  const asked = await workflows.get(`/api/v1/approvals/${waiting}`);
  assert.ok(asked.items.length > 0);
  const imports = async () => list(await audit.get(`${org}/imports`));
  const had = (await imports()).map((i) => i.id);
  await workflows.post(`/api/v1/approvals/${waiting}/decide`, {
    decision: 'approved', items: asked.items.map(({ index }) => (index === 0 ? { index, decision: 'approved', data: { title: MARK } } : { index, decision: 'rejected' })),
  });
  await status(asked.runId, 'succeeded');
  const [made, ...others] = (await imports()).filter((i) => !had.includes(i.id));
  assert.equal(others.length, 0);
  const { findings } = await audit.get(`${org}/imports/${made.id}`);
  assert.equal(findings.length, 1);
  assert.deepEqual([findings[0].severity, findings[0].status], ['medium', 'new']);
  assert.match(findings[0].detail, new RegExp(MARK));
  assert.deepEqual(await risk(id), before, 'the risk is as it was');

  await wait(4000);
  assert.equal((await deliveries('riskCritical')).length, 1, 'what comes back starts nothing');
});

test('the quality application measured the same guidelines', async () => {
  const quality = await as('quality', 'viewer@example.com');
  const measured = await until('the measurement is not ready', 60, async () => list(await quality.get('/api/v1/runs')).find((r) => r.status === 'completed'));
  assert.equal(measured.summary.questionCount, 8);
  assert.equal(measured.summary.errors, 0);
  // With the mock model the numbers mean nothing. Here it matters that they were made.
  assert.ok(measured.summary.retrieval.hitRate[3] > 0);
});

test('the first measurement is the baseline that somebody has approved', async () => {
  const quality = await admin('quality');
  const [baseline, ...others] = list(await quality.get('/api/v1/baselines'));
  assert.equal(others.length, 0);
  const [first] = list(await quality.get('/api/v1/runs')).slice(-1);
  assert.equal(baseline.runId, first.id);
  assert.ok(baseline.comment.length > 20, 'it tells who approved it and why');
  assert.equal((await quality.get(`/api/v1/datasets/${first.datasetId}/criteria/${first.endpointId}`)).criteria.criticalQuestions, true);
});

test('the weekly workflow compares the search with the baseline, and asks a person when it has got worse', async () => {
  const [weekly] = list(await workflows.get('/api/v1/workflows')).filter((w) => w.nodeTypes.includes('quality.measure'));
  const start = async () => (await workflows.post(`/api/v1/workflows/${weekly.id}/runs`, {})).id;
  const measured = (r) => r.steps.find((x) => (x.nodeId ?? x.node) === 'measure').output;

  const same = await start();
  await status(same, 'succeeded');
  const first = measured(await workflows.get(`/api/v1/runs/${same}`));
  assert.deepEqual([first.questions, first.errors, first.compared, first.verdict, first.regressed], [8, 0, true, 'passed', 0]);
  assert.ok(first.url.startsWith(`${address('quality')}/`), 'a person can open the link');

  // All guidelines but one go away, so the search finds less.
  const editor = await admin('workflows');
  const collection = list(await editor.get('/api/v1/collections')).find((c) => c.name === knowledge(env.WB_LANGUAGE).name);
  const sources = `/api/v1/collections/${collection.id}/sources`;
  const gone = knowledge(env.WB_LANGUAGE).documents.slice(1);
  const imports = async () => list(await audit.get(`${org}/imports`));
  try {
    for (const d of gone) await editor.call('DELETE', `${sources}?source=${encodeURIComponent(d.name)}`);
    const worse = await start();
    const { id } = await until('nobody is asked', 90, async () => (await pending()).find((a) => a.runId === worse));
    const asked = await workflows.get(`/api/v1/approvals/${id}`);
    const second = measured(await workflows.get(`/api/v1/runs/${worse}`));
    assert.equal(second.verdict, 'failed');
    assert.ok(second.notMet.length > 0 && second.regressed > 0);
    assert.equal(asked.items.length, second.notMet.length + second.regressed);
    const had = (await imports()).map((i) => i.id);
    await workflows.post(`/api/v1/approvals/${id}/decide`, { decision: 'approved', items: asked.items.map(({ index }) => ({ index, decision: index < 2 ? 'approved' : 'rejected' })) });
    await status(worse, 'succeeded');
    const [made] = (await imports()).filter((i) => !had.includes(i.id));
    const { findings } = await audit.get(`${org}/imports/${made.id}`);
    assert.deepEqual(findings.map((f) => f.title).sort(), asked.items.slice(0, 2).map((i) => i.data.title).sort(), 'only what was approved');
  } finally {
    for (const d of gone) await editor.post(sources, { source: d.name, text: d.text });
  }
});
