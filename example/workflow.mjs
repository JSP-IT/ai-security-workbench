// The workflow of the example, in the format that AI Workflow Toolkit exports and imports. It starts when an assessment is
// completed, looks up a guideline for every gap, asks the model for a proposal, lets a person correct and approve them and
// sends what was approved back as findings. How serious a gap is comes from the assessment by a rule, never from the model.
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
  // The person gets the proposals as one text, where each begins with a heading: ## MFA-2 Remote access lacks two-step sign-in
  const written = '"## " + it.code + " " + it.title + "\\n" + trim(replace(it.more + "\\n\\n" + trim(steps.proposals.items[index].text), "## ", ""))';
  // After the approval each part of the text is one finding again. Its code tells what the assessment says about it. A
  // part that the person took away is not sent, and one that they added goes as medium.
  const first = 'first(split(trim(it), "\\n"))';
  const known = `steps.text.gaps[first(split(${first}, " "))]`;
  const finding = [
    `severity: ${known}.severity ?? "medium"`,
    `code: ${known}.code ?? ""`,
    `title: trim(slice(${first}, length(${known}.code ?? "")))`,
    'detail: trim(join(slice(split(trim(it), "\\n"), 1), "\\n"))',
    `category: ${known}.category ?? ""`,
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
        node('text', 'data.transform', t('Write them for reading', 'Kirjoita luettavaksi'), 6, 0, {
          values: {
            proposals: `{{ join(map(steps.gaps.list, ${written}), "\\n\\n") }}`,
            gaps: '{{ parseJson("{" + join(map(steps.gaps.list, json(it.code) + ":" + json(it)), ",") + "}") }}',
          },
          labels: { proposals: t('Proposals', 'Ehdotukset'), gaps: t('Gaps by their codes', 'Puutteet koodeittain') },
        }),
        node('approval', 'human.approval', t('A person decides', 'Ihminen päättää'), 7, 0, {
          title: t('Proposals from: {{ steps.gaps.title }}', 'Ehdotukset katselmuksesta: {{ steps.gaps.title }}'),
          instructions: t(
            'The AI has written a proposal for {{ length(steps.gaps.list) }} gaps. The most serious: {{ join(map(filter(steps.gaps.list, it.severity == "high"), it.code)) || "none" }}. Read the proposals and correct what is wrong. Each one begins with a ## heading. Take a whole part away if it should not be sent. When you approve, the rest go to the audit application as an import, where each one still waits for a decision. Nothing is sent when you reject.',
            'Tekoäly on kirjoittanut ehdotuksen {{ length(steps.gaps.list) }} puutteeseen. Vakavimmat: {{ join(map(filter(steps.gaps.list, it.severity == "high"), it.code)) || "ei yhtään" }}. Lue ehdotukset ja korjaa, mikä on väärin. Jokainen alkaa ##-otsikolla. Jos jotakin ei pidä lähettää, poista koko kohta. Kun hyväksyt, loput menevät katselmussovellukseen tuontina, ja jokainen odottaa siellä vielä päätöstä. Jos hylkäät, mitään ei lähetetä.',
          ),
          data: { proposals: '{{ steps.text.proposals }}' },
          labels: { proposals: t('Proposals', 'Ehdotukset') },
          editable: true,
          role: 'operator',
          onTimeout: 'reject',
        }),
        node('findings', 'data.transform', t('Pick up what was approved', 'Poimi hyväksytyt'), 8, -0.4, {
          values: { list: `{{ map(filter(split("\\n" + steps.approval.data.proposals, "\\n## "), trim(it) != ""), { ${finding} }) }}` },
          labels: { list: t('Approved proposals', 'Hyväksytyt ehdotukset') },
        }),
        node('left', 'flow.condition', t('Is there anything to send?', 'Onko lähetettävää?'), 9, -0.4, { condition: 'length(steps.findings.list) > 0' }),
        node('send', 'findings.send', t('Send to the audit application', 'Lähetä katselmussovellukseen'), 10, -0.8, {
          connectionId: refs.audit.id,
          title: t('Proposals from: {{ steps.gaps.title }}', 'Ehdotukset katselmuksesta: {{ steps.gaps.title }}'),
          findings: 'steps.findings.list',
          source: 'AI Workflow Toolkit',
        }, { maxAttempts: 3, backoffSeconds: 30, timeoutSeconds: 60 }),
        node('sent', 'flow.output', t('Sent', 'Lähetetty'), 11, -0.8, {
          values: { count: '{{ steps.send.count }}', importId: '{{ steps.send.importId }}' },
          labels: { count: t('Findings sent', 'Lähetettyjä havaintoja'), importId: t('Import in the audit application', 'Tuonti katselmussovelluksessa') },
        }),
        node('declined', 'notify', t('Tell about the rejection', 'Ilmoita hylkäyksestä'), 8, 0.7, {
          title: t('The proposals were rejected: {{ steps.gaps.title }}', 'Ehdotukset hylättiin: {{ steps.gaps.title }}'),
          message: '{{ steps.approval.comment }}',
          role: 'operator',
        }),
        node('rejected', 'flow.output', t('Rejected', 'Hylätty'), 9, 0.7, said(t('A person rejected the proposals. Nothing was sent.', 'Ihminen hylkäsi ehdotukset. Mitään ei lähetetty.'))),
        node('nothing', 'flow.output', t('Nothing to send', 'Ei lähetettävää'), 10, 0.1, said(t('The person took every proposal away. Nothing was sent.', 'Ihminen poisti kaikki ehdotukset. Mitään ei lähetetty.'))),
        node('none', 'flow.output', t('No gaps', 'Ei puutteita'), 4, 1, said(t('The assessment had no gaps.', 'Katselmuksessa ei ollut puutteita.'))),
        node('other', 'flow.output', t('Another message', 'Muu viesti'), 2, 1, said(t('The message had no completed assessment.', 'Viestissä ei ollut valmistunutta katselmusta.'))),
      ],
      edges: [
        edge('start', 'assessment'), edge('assessment', 'gaps', 'true'), edge('assessment', 'other', 'false'),
        edge('gaps', 'any'), edge('any', 'guidelines', 'true'), edge('any', 'none', 'false'),
        edge('guidelines', 'proposals'), edge('proposals', 'text'), edge('text', 'approval'),
        edge('approval', 'findings', 'approved'), edge('approval', 'declined', 'rejected'), edge('declined', 'rejected'),
        edge('findings', 'left'), edge('left', 'send', 'true'), edge('left', 'nothing', 'false'), edge('send', 'sent'),
      ],
      variables: [{ name: 'categories', value: CATEGORIES }],
    },
    requires: [
      { kind: 'connection', id: refs.audit.id, name: refs.audit.name },
      { kind: 'collection', id: refs.collection.id, name: refs.collection.name },
    ],
  };
}
