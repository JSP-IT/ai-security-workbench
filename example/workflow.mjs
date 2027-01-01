// The workflow of the example, in the format that AI Workflow Toolkit exports and imports. It starts when an assessment is
// completed, looks up a guideline for every gap, asks the model for a proposal, lets a person correct each one and decide on it, and
// sends the approved ones back as findings. How serious a gap is comes from the assessment by a rule, never from the model.
import { names } from './texts.mjs';

/** The categories that both applications know. */
const CATEGORIES = [
  'iam', 'mfa', 'backup-recovery', 'update-management', 'endpoint-security', 'data-retention', 'encryption', 'admin-privileges', 'logging-monitoring', 'incident-response', 'supply-chain',
  'business-continuity', 'awareness',
];

/** Grows when the workflow changes, so that the setup can offer the new one to those who have the old one. */
export const FORM = 2;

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
  // What a person decides on. Only the title and the proposal can be corrected. The code, the severity and the category come from
  // the assessment and stay as they are, so an approved proposal always belongs to the gap that it was made for.
  const proposal = [
    'title: it.title',
    'code: it.code',
    'severity: it.severity',
    'control: it.control',
    'observation: it.more',
    'guideline: steps.guidelines.items[index].context',
    'detail: trim(steps.proposals.items[index].text)',
    'category: it.category',
  ].join(', ');
  const finding = ['severity: it.severity', 'code: it.code', 'title: it.title', 'detail: trim((it.observation ?? "") + "\\n\\n" + it.detail)', 'category: it.category'].join(', ');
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
            'You help a small company to correct gaps in its information security. Answer in English with exactly two short sentences in plain language. The first one tells what to do. The second one begins with "This is in order when" and tells how to see it. Write no introduction. Follow the guideline of the company when it fits the gap, but do not mention the guideline. Do not invent people, products or numbers, and do not repeat the gap.',
            'Autat pientä yritystä korjaamaan tietoturvan puutteita. Vastaa suomeksi täsmälleen kahdella lyhyellä virkkeellä ja selvällä yleiskielellä. Ensimmäinen virke on kehotus: mitä pitää tehdä. Toinen virke alkaa sanoilla "Asia on kunnossa, kun" ja kertoo, mistä sen näkee. Älä kirjoita johdantoa. Noudata yrityksen ohjetta, kun se sopii puutteeseen, mutta älä mainitse ohjetta. Älä keksi henkilöitä, tuotteita tai lukuja äläkä toista puutetta.',
          ),
          prompt: t(
            'The requirement: {{ item.control }}\nThe gap: {{ item.title }}. {{ item.more }}\n\nThe guideline of the company:\n{{ steps.guidelines.items[index].context }}',
            'Vaatimus: {{ item.control }}\nPuute: {{ item.title }}. {{ item.more }}\n\nYrityksen ohje:\n{{ steps.guidelines.items[index].context }}',
          ),
          temperature: 0.2,
          maxTokens: 200,
        }, { forEach: 'steps.gaps.list', maxAttempts: 3, backoffSeconds: 10, timeoutSeconds: 900 }),
        node('approval', 'human.approval', t('A person decides on each one', 'Ihminen päättää jokaisesta'), 6, 0, {
          title: t('Proposals from: {{ steps.gaps.title }}', 'Ehdotukset katselmuksesta: {{ steps.gaps.title }}'),
          instructions: t(
            'The AI has written a proposal for each gap of the assessment. Correct what is wrong, and approve or reject each one. The approved ones go to the audit application as an import, where each still waits for a decision. Nothing is sent when you reject them all.',
            'Tekoäly on kirjoittanut ehdotuksen jokaiseen katselmuksen puutteeseen. Korjaa, mikä on väärin, ja hyväksy tai hylkää jokainen erikseen. Hyväksytyt menevät katselmussovellukseen tuontina, ja jokainen odottaa siellä vielä päätöstä. Jos hylkäät kaikki, mitään ei lähetetä.',
          ),
          data: {},
          items: `map(steps.gaps.list, { ${proposal} })`,
          itemFields: [
            { name: 'title', label: t('Gap', 'Puute'), editable: true },
            { name: 'detail', label: t('Proposal of the AI', 'Tekoälyn ehdotus'), editable: true },
            { name: 'severity', label: t('Severity, from the assessment', 'Vakavuus katselmuksesta') },
            { name: 'control', label: t('Requirement', 'Vaatimus') },
            { name: 'observation', label: t('What was seen', 'Havainto') },
            { name: 'guideline', label: t('Guideline and its source', 'Ohje ja sen lähde') },
            { name: 'code', label: t('Code of the requirement', 'Vaatimuksen koodi') },
            { name: 'category', label: t('Category', 'Luokka') },
          ],
          role: 'operator',
          onTimeout: 'reject',
        }),
        node('send', 'findings.send', t('Send the approved ones', 'Lähetä hyväksytyt'), 7, -0.4, {
          connectionId: refs.audit.id,
          title: t('Proposals from: {{ steps.gaps.title }}', 'Ehdotukset katselmuksesta: {{ steps.gaps.title }}'),
          findings: `map(steps.approval.approvedItems, { ${finding} })`,
          source: 'AI Workflow Toolkit',
        }, { maxAttempts: 3, backoffSeconds: 30, timeoutSeconds: 60 }),
        node('sent', 'flow.output', t('Sent', 'Lähetetty'), 8, -0.4, {
          values: { count: '{{ steps.send.count }}', rejected: '{{ length(steps.approval.rejectedItems) }}', importId: '{{ steps.send.importId }}' },
          labels: { count: t('Findings sent', 'Lähetettyjä havaintoja'), rejected: t('Rejected proposals', 'Hylättyjä ehdotuksia'), importId: t('Import in the audit application', 'Tuonti katselmussovelluksessa') },
        }),
        node('declined', 'notify', t('Tell about the rejection', 'Ilmoita hylkäyksestä'), 7, 0.7, {
          title: t('The proposals were rejected: {{ steps.gaps.title }}', 'Ehdotukset hylättiin: {{ steps.gaps.title }}'),
          message: '{{ steps.approval.comment }}',
          role: 'operator',
        }),
        node('rejected', 'flow.output', t('Rejected', 'Hylätty'), 8, 0.7, said(t('A person rejected every proposal. Nothing was sent.', 'Ihminen hylkäsi kaikki ehdotukset. Mitään ei lähetetty.'))),
        node('none', 'flow.output', t('No gaps', 'Ei puutteita'), 4, 1, said(t('The assessment had no gaps.', 'Katselmuksessa ei ollut puutteita.'))),
        node('other', 'flow.output', t('Another message', 'Muu viesti'), 2, 1, said(t('The message had no completed assessment.', 'Viestissä ei ollut valmistunutta katselmusta.'))),
      ],
      edges: [
        edge('start', 'assessment'), edge('assessment', 'gaps', 'true'), edge('assessment', 'other', 'false'),
        edge('gaps', 'any'), edge('any', 'guidelines', 'true'), edge('any', 'none', 'false'),
        edge('guidelines', 'proposals'), edge('proposals', 'approval'),
        edge('approval', 'send', 'approved'), edge('approval', 'declined', 'rejected'), edge('declined', 'rejected'),
        edge('send', 'sent'),
      ],
      variables: [{ name: 'categories', value: CATEGORIES }],
    },
    requires: [
      { kind: 'connection', id: refs.audit.id, name: refs.audit.name },
      { kind: 'collection', id: refs.collection.id, name: refs.collection.name },
    ],
  };
}
