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
let run;
let approval;
let proposals;

test('1: a completed assessment starts the workflow with a signed message', async () => {
  const assessments = list(await audit.get(`${org}/assessments`));
  assert.equal(assessments.length, 1);
  assert.equal(assessments[0].status, 'completed');
  const administrator = await admin('audit');
  const deliveries = await until('the message has not gone', 30, async () => {
    const all = list(await administrator.get(`${org}/webhook/deliveries`));
    return all[0]?.status !== 'pending' && all;
  });
  assert.equal(deliveries.length, 1);
  assert.equal(deliveries[0].event, 'assessment.completed');
  assert.equal(deliveries[0].status, 'delivered');
  assert.equal(deliveries[0].reportLeftOut, false);
  const runs = list(await workflows.get('/api/v1/runs'));
  assert.equal(runs.length, 1);
  assert.equal(runs[0].source, 'webhook');
});

test('2: the workflow goes through every gap, and the texts are one job of the cluster', async () => {
  approval = await until('nothing waits for a decision', 90, async () => list(await workflows.get('/api/v1/approvals')).find((a) => a.runId));
  run = await workflows.get(`/api/v1/runs/${approval.runId}`);
  const output = (id) => run.steps.find((s) => (s.nodeId ?? s.node) === id)?.output;
  assert.equal(output('gaps').list.length, gaps.length);
  assert.equal(output('proposals').items.length, gaps.length);
  proposals = output('text').proposals;
  assert.deepEqual(proposals.split('\n').filter((x) => x.startsWith('## ')).map((x) => x.split(' ')[1]).sort(), gaps.map(([code]) => code).sort());
  assert.ok(proposals.includes(`## MFA-2 ${RISK}\n`));
  const jobs = list(await (await admin('cluster')).get('/api/v1/jobs?limit=200')).filter((j) => /inference/.test(j.name));
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].itemCount, gaps.length);
});

test('3: only a person who may decide can approve', async () => {
  const reader = await as('workflows', 'viewer@example.com');
  await assert.rejects(reader.post(`/api/v1/approvals/${approval.id}/decide`, { decision: 'approved' }), (err) => err instanceof HttpError && err.status === 403);
  assert.equal(list(await audit.get(`${org}/imports`)).length, 0, 'nothing is sent before the decision');
  // One is corrected, one is taken away and one is added.
  const parts = `\n${proposals}`.split('\n## ').filter((x) => x && !x.startsWith('AWA-2 ')).map((x) => (x.startsWith('IAM-2 ') ? `${x.trim()} ${MARK}` : x.trim()));
  await workflows.post(`/api/v1/approvals/${approval.id}/decide`, { decision: 'approved', comment: '', data: { proposals: [...parts, MARK].map((x) => `## ${x}`).join('\n\n') } });
  await until('the run has not succeeded', 60, async () => (await workflows.get(`/api/v1/runs/${run.id}`)).status === 'succeeded');
});

test('4: the approved findings wait for a decision in the audit application', async () => {
  const imports = list(await audit.get(`${org}/imports`));
  assert.equal(imports.length, 1);
  const { findings } = await audit.get(`${org}/imports/${imports[0].id}`);
  assert.equal(findings.length, gaps.length);
  assert.ok(findings.every((f) => f.status === 'new'));
  const remote = findings.find((f) => f.title === RISK);
  assert.equal(remote.severity, 'high', 'by the rule');
  assert.ok(remote.detail.length > 60, 'the proposal is there');
  assert.equal(findings.filter((f) => f.detail.includes(MARK)).length, 1, 'as the person corrected it');
  assert.equal(findings.find((f) => f.title === MARK).severity, 'medium');
  assert.equal(list(await audit.get(`${org}/risks`)).length, 0, 'nothing became a risk by itself');
});

test('it does not go round: what comes back starts nothing', async () => {
  await wait(8000);
  assert.equal(list(await workflows.get('/api/v1/runs')).length, 1);
  assert.equal(list(await (await admin('audit')).get(`${org}/webhook/deliveries`)).length, 1);
});

test('the quality application measured the same guidelines', async () => {
  const quality = await as('quality', 'viewer@example.com');
  const measured = await until('the measurement is not ready', 60, async () => list(await quality.get('/api/v1/runs')).find((r) => r.status === 'completed'));
  assert.equal(measured.summary.questionCount, 8);
  assert.equal(measured.summary.errors, 0);
  // With the mock model the numbers mean nothing. Here it matters that they were made.
  assert.ok(measured.summary.retrieval.hitRate[3] > 0);
});

test('the weekly workflow measures the search, and asks a person when it has got worse', async () => {
  const [weekly] = list(await workflows.get('/api/v1/workflows')).filter((w) => w.nodeTypes.includes('quality.measure'));
  const run = async () => {
    const { id } = await workflows.post(`/api/v1/workflows/${weekly.id}/runs`, {});
    return () => workflows.get(`/api/v1/runs/${id}`);
  };
  const measured = (r) => r.steps.find((x) => (x.nodeId ?? x.node) === 'measure').output;

  const same = await run();
  const first = measured(await until('the first measurement has not ended', 90, async () => {
    const r = await same();
    return r.status === 'succeeded' && r;
  }));
  assert.deepEqual([first.questions, first.errors, first.compared, first.regressed], [8, 0, true, 0]);
  assert.ok(first.url.startsWith(`${address('quality')}/`), 'a person can open the link');

  // All guidelines but one go away, so the search finds less.
  const editor = await admin('workflows');
  const collection = list(await editor.get('/api/v1/collections')).find((c) => c.name === knowledge(env.WB_LANGUAGE).name);
  const sources = `/api/v1/collections/${collection.id}/sources`;
  const gone = knowledge(env.WB_LANGUAGE).documents.slice(1);
  try {
    for (const d of gone) await editor.call('DELETE', `${sources}?source=${encodeURIComponent(d.name)}`);
    const worse = await run();
    const waiting = await until('nobody is asked', 90, async () => list(await workflows.get('/api/v1/approvals')).find((a) => a.runId));
    const second = measured(await worse());
    assert.ok(second.regressed > 0 && second.regressions.length === second.regressed);
    assert.equal(list(await audit.get(`${org}/imports`)).length, 1, 'nothing is sent before the decision');
    await workflows.post(`/api/v1/approvals/${waiting.id}/decide`, { decision: 'approved', comment: '' });
    await until('the run has not succeeded', 60, async () => (await worse()).status === 'succeeded');
    const imports = list(await audit.get(`${org}/imports`));
    assert.equal(imports.length, 2);
    const all = await Promise.all(imports.map(async (i) => (await audit.get(`${org}/imports/${i.id}`)).findings.length));
    assert.ok(all.includes(second.regressed));
  } finally {
    for (const d of gone) await editor.post(sources, { source: d.name, text: d.text });
  }
});
