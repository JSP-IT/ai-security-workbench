// The workflow of the example, in the format that AI Workflow Toolkit exports and imports. It starts when an assessment is
// completed, looks up a guideline for every gap, asks the model for a proposal, waits for a person and sends what was
// approved back as findings. How serious a gap is comes from the assessment by a rule, never from the model.
import { names } from './texts.mjs';

/** The categories that both applications know. */
const CATEGORIES = [
  'iam', 'mfa', 'backup-recovery', 'update-management', 'endpoint-security', 'data-retention', 'encryption', 'admin-privileges', 'logging-monitoring', 'incident-response', 'supply-chain',
  'business-continuity', 'awareness',
];

/** @param refs {audit, collection}: the connection and the collection of this installation, as { id, name } */
export function workflow(l, refs) {
  const t = (en, fi) => (l === 'fi' ? fi : en);
  const gap = [
    'code: it.code',
    'category: contains(vars.categories, it.categoryKey) ? it.categoryKey : ""',
    'severity: it.result == "notMet" ? (it.weight >= 3 ? "high" : "medium") : (it.weight >= 3 ? "medium" : "low")',
    'title: trim(coalesce(first(split(it.notes, "\\n")), it.title))',
    'control: it.title',
    'more: join(slice(split(it.notes, "\\n"), 1), " ")',
  ].join(', ');
  const node = (id, type, name, column, row, config, settings) => ({
    id, type, name, position: { x: column * 260, y: 200 + row * 150 }, config, ...(settings ? { settings } : {}),
  });
  const edge = (source, target, output = 'out') => ({ id: `${source}:${output}-${target}`, source, output, target });
  const said = (text) => ({ values: { result: text }, labels: { result: t('Result', 'Tulos') } });
  return {
    format: 'ai-workflow',
    version: 1,
    name: names(l).workflow,
    description: t(
      'Goes through the gaps of a completed security assessment, proposes a correction for each and sends the ones that a person approves back as findings.',
      'Käy läpi valmistuneen tietoturvakatselmuksen puutteet, ehdottaa jokaiseen korjausta ja lähettää ihmisen hyväksymät ehdotukset takaisin havaintoina.',
    ),
    tags: [t('security', 'tietoturva'), t('example', 'esimerkki')],
    definition: {
      nodes: [
        node('start', 'start', t('An assessment is completed', 'Katselmus valmistuu'), 0, 0, { inputs: [{ name: 'event', label: t('Message from the audit application', 'Viesti katselmussovelluksesta'), type: 'json', required: true }] }),
        node('assessment', 'flow.condition', t('Is there a report?', 'Onko mukana raportti?'), 1, 0, { condition: 'input.event.event == "assessment.completed" && !isEmpty(input.event.report)' }),
        node('gaps', 'data.transform', t('Pick out the gaps', 'Poimi puutteet'), 2, 0, {
          values: {
            title: '{{ input.event.report.assessment.title }}',
            list: `{{ map(filter(input.event.report.assessment.controls, it.result == "notMet" || it.result == "partial"), { ${gap} }) }}`,
          },
          labels: { title: t('Assessment', 'Katselmus'), list: t('Gaps', 'Puutteet') },
        }),
        node('any', 'flow.condition', t('Are there gaps?', 'Onko puutteita?'), 3, 0, { condition: 'length(steps.gaps.list) > 0' }),
        node('guidelines', 'ai.rag', t('Find the guideline', 'Etsi ohje'), 4, 0, { source: 'collection', collectionId: refs.collection.id, question: '{{ item.title }}', topK: 1 }, { forEach: 'steps.gaps.list', maxAttempts: 3, backoffSeconds: 5, timeoutSeconds: 120 }),
        node('proposals', 'ai.generate', t('Propose a correction', 'Ehdota korjausta'), 5, 0, {
          connectionId: 'default',
          model: '',
          system: t(
            'You help a small company to correct gaps in its information security. Answer in English with two short sentences: first what to do, then how to see that it has been done. Follow the guideline when it fits the gap. Do not invent people, products or numbers, and do not repeat the gap.',
            'Autat pientä yritystä korjaamaan tietoturvan puutteita. Vastaa suomeksi kahdella lyhyellä virkkeellä: kerro ensin, mitä pitää tehdä, ja sitten, mistä näkee, että asia on kunnossa. Noudata ohjetta, kun se sopii puutteeseen. Älä keksi henkilöitä, tuotteita tai lukuja äläkä toista puutetta.',
          ),
          prompt: t(
            'The requirement: {{ item.control }}\nThe gap: {{ item.title }}. {{ item.more }}\n\nThe guideline of the company:\n{{ steps.guidelines.items[index].context }}',
            'Vaatimus: {{ item.control }}\nPuute: {{ item.title }}. {{ item.more }}\n\nYrityksen ohje:\n{{ steps.guidelines.items[index].context }}',
          ),
          temperature: 0.2,
          maxTokens: 200,
        }, { forEach: 'steps.gaps.list', maxAttempts: 3, backoffSeconds: 10, timeoutSeconds: 900 }),
        node('findings', 'data.transform', t('Make the list', 'Tee luettelo'), 6, 0, {
          values: { list: '{{ map(steps.gaps.list, { severity: it.severity, code: it.code, title: it.title, detail: trim(it.more + "\\n\\n" + trim(steps.proposals.items[index].text)), category: it.category }) }}' },
          labels: { list: t('Proposals', 'Ehdotukset') },
        }),
        node('approval', 'human.approval', t('A person decides', 'Ihminen päättää'), 7, 0, {
          title: t('Proposals from: {{ steps.gaps.title }}', 'Ehdotukset katselmuksesta: {{ steps.gaps.title }}'),
          instructions: t(
            'The AI has written a proposal for {{ length(steps.findings.list) }} gaps. Read them. When you approve, they go to the audit application as an import, where each one still waits for a decision. Nothing is sent when you reject.',
            'Tekoäly on kirjoittanut ehdotuksen {{ length(steps.findings.list) }} puutteeseen. Lue ne. Kun hyväksyt, ehdotukset menevät katselmussovellukseen tuontina, ja jokainen odottaa siellä vielä päätöstä. Jos hylkäät, mitään ei lähetetä.',
          ),
          data: { proposals: '{{ map(steps.findings.list, { severity: it.severity, title: it.title, detail: it.detail }) }}' },
          labels: { proposals: t('Proposals', 'Ehdotukset'), severity: t('Severity', 'Vakavuus'), title: t('Gap', 'Puute'), detail: t('More and the proposal', 'Lisätiedot ja ehdotus') },
          editable: false,
          role: 'operator',
          onTimeout: 'reject',
        }),
        node('send', 'findings.send', t('Send to the audit application', 'Lähetä katselmussovellukseen'), 8, -0.4, {
          connectionId: refs.audit.id,
          title: t('Proposals from: {{ steps.gaps.title }}', 'Ehdotukset katselmuksesta: {{ steps.gaps.title }}'),
          findings: 'steps.findings.list',
          source: 'AI Workflow Toolkit',
        }, { maxAttempts: 3, backoffSeconds: 30, timeoutSeconds: 60 }),
        node('sent', 'flow.output', t('Sent', 'Lähetetty'), 9, -0.4, {
          values: { count: '{{ steps.send.count }}', importId: '{{ steps.send.importId }}' },
          labels: { count: t('Findings sent', 'Lähetettyjä havaintoja'), importId: t('Import in the audit application', 'Tuonti katselmussovelluksessa') },
        }),
        node('rejected', 'flow.output', t('Rejected', 'Hylätty'), 8, 0.7, said(t('A person rejected the proposals. Nothing was sent.', 'Ihminen hylkäsi ehdotukset. Mitään ei lähetetty.'))),
        node('none', 'flow.output', t('No gaps', 'Ei puutteita'), 4, 1, said(t('The assessment had no gaps.', 'Katselmuksessa ei ollut puutteita.'))),
        node('other', 'flow.output', t('Another message', 'Muu viesti'), 2, 1, said(t('The message had no completed assessment.', 'Viestissä ei ollut valmistunutta katselmusta.'))),
      ],
      edges: [
        edge('start', 'assessment'), edge('assessment', 'gaps', 'true'), edge('assessment', 'other', 'false'),
        edge('gaps', 'any'), edge('any', 'guidelines', 'true'), edge('any', 'none', 'false'),
        edge('guidelines', 'proposals'), edge('proposals', 'findings'), edge('findings', 'approval'),
        edge('approval', 'send', 'approved'), edge('approval', 'rejected', 'rejected'), edge('send', 'sent'),
      ],
      variables: [{ name: 'categories', value: CATEGORIES }],
    },
    requires: [
      { kind: 'connection', id: refs.audit.id, name: refs.audit.name },
      { kind: 'collection', id: refs.collection.id, name: refs.collection.name },
    ],
  };
}
