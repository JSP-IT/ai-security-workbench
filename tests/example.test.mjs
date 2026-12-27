// The example case from one end to the other, in a workbench that has just been started with --mock and the example.
// It decides the waiting approval, so it runs once for each installation: node --test tests/example.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assessment } from '../example/texts.mjs';
import { HttpError, until, wait } from '../setup/http.mjs';
import { admin, as, env, list } from './lib.mjs';

const gaps = Object.entries(assessment(env.WB_LANGUAGE).answers).filter(([, [result]]) => result === 'notMet' || result === 'partial');
const RISK = { en: 'Remote access lacks two-step sign-in', fi: 'Etäyhteydestä puuttuu kaksivaiheinen kirjautuminen' }[env.WB_LANGUAGE];

const workflows = await as('workflows', 'user@example.com');
const audit = await as('audit', 'auditor@example.com');
const org = `/api/v1/organizations/${list(await audit.get('/api/v1/me')).organizations[0].id}`;
let run;
let approval;

test('1: a completed assessment starts the workflow with a signed message', async () => {
  const assessments = list(await audit.get(`${org}/assessments`));
  assert.equal(assessments.length, 1);
  assert.equal(assessments[0].status, 'completed');
  const deliveries = list(await (await admin('audit')).get(`${org}/webhook/deliveries`));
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
  const findings = output('findings').list;
  const remote = findings.find((f) => f.code === 'MFA-2');
  assert.deepEqual([remote.title, remote.severity, remote.category], [RISK, 'high', 'mfa']);
  assert.ok(remote.detail.length > 60, 'the proposal is there');
  const jobs = list(await (await admin('cluster')).get('/api/v1/jobs?limit=200')).filter((j) => /inference/.test(j.name));
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].itemCount, gaps.length);
});

test('3: only a person who may decide can approve', async () => {
  const reader = await as('workflows', 'viewer@example.com');
  await assert.rejects(reader.post(`/api/v1/approvals/${approval.id}/decide`, { decision: 'approved' }), (err) => err instanceof HttpError && err.status === 403);
  assert.equal(list(await audit.get(`${org}/imports`)).length, 0, 'nothing is sent before the decision');
  await workflows.post(`/api/v1/approvals/${approval.id}/decide`, { decision: 'approved', comment: '' });
  await until('the run has not succeeded', 60, async () => (await workflows.get(`/api/v1/runs/${run.id}`)).status === 'succeeded');
});

test('4: the approved findings wait for a decision in the audit application', async () => {
  const imports = list(await audit.get(`${org}/imports`));
  assert.equal(imports.length, 1);
  const { findings } = await audit.get(`${org}/imports/${imports[0].id}`);
  assert.equal(findings.length, gaps.length);
  assert.ok(findings.every((f) => f.status === 'new'));
  assert.ok(findings.some((f) => f.title === RISK && f.severity === 'high'));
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
