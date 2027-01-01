// The example company in both languages. The company, its people and its problems are invented.
import { readFileSync } from 'node:fs';

const both = (l) => (en, fi) => (l === 'fi' ? fi : en);

/** The result of the assessment: what is not listed is in order. */
export function assessment(l) {
  const t = both(l);
  return {
    template: t('Security baseline for a small business', 'Pienyrityksen tietoturvan perustaso'),
    title: t('Yearly security assessment', 'Vuosittainen tietoturvakatselmus'),
    scope: t('Office, remote work and cloud services', 'Toimisto, etätyö ja pilvipalvelut'),
    summary: t(
      'The basics are in good order. Remote work and old accounts need attention first.',
      'Perusasiat ovat kunnossa. Ensin on korjattava etäyhteydet ja vanhat tunnukset.',
    ),
    // The first line of a note is the finding in one sentence. The rest tells more.
    answers: {
      'MFA-2': ['notMet', t(
        'Remote access lacks two-step sign-in\nThe VPN asks only for a password. Twelve people use it every day.',
        'Etäyhteydestä puuttuu kaksivaiheinen kirjautuminen\nVPN kysyy vain salasanan. Sitä käyttää päivittäin kaksitoista ihmistä.',
      )],
      'IAM-2': ['partial', t(
        'Two former employees still have an account\nThe accounts were left open in the customer register in spring.',
        'Kahdella entisellä työntekijällä on yhä tunnus\nTunnukset jäivät keväällä auki asiakasrekisteriin.',
      )],
      'BAC-3': ['notMet', t(
        'Restoring a backup has never been tried\nThe backups are made every night, but nobody has restored one.',
        'Varmuuskopion palautusta ei ole koskaan kokeiltu\nKopiot otetaan joka yö, mutta kukaan ei ole palauttanut yhtäkään.',
      )],
      'UPD-3': ['partial', t(
        'One computer in the warehouse has an operating system without updates\nIt runs the label printer and is in the same network as the office.',
        'Varaston yhden tietokoneen käyttöjärjestelmään ei enää tule päivityksiä\nKone ohjaa tarratulostinta ja on samassa verkossa kuin toimisto.',
      )],
      'AWA-2': ['partial', t(
        'Half of the staff has not practised recognising phishing',
        'Puolet henkilöstöstä ei ole harjoitellut tietojenkalastelun tunnistamista',
      )],
      'SUP-2': ['notApplicable', t('The company does not make software.', 'Yritys ei tee ohjelmistoja.')],
    },
  };
}

const DOCUMENTS = {
  en: { remote: 'remote-work.md', signIn: 'sign-in.md', backups: 'backups.md', updates: 'updates.md', accounts: 'accounts.md', incidents: 'incidents.md', training: 'training.md', suppliers: 'suppliers.md' },
  fi: { remote: 'etatyo.md', signIn: 'kirjautuminen.md', backups: 'varmuuskopiot.md', updates: 'paivitykset.md', accounts: 'kayttajatunnukset.md', incidents: 'poikkeamat.md', training: 'koulutus.md', suppliers: 'toimittajat.md' },
};

export function knowledge(l) {
  const t = both(l);
  return {
    name: t('Security guidelines of the company', 'Yrityksen tietoturvaohjeet'),
    description: t('Short guidelines that the workflow uses when it proposes corrections.', 'Lyhyet ohjeet, joita työnkulku käyttää ehdottaessaan korjauksia.'),
    documents: Object.values(DOCUMENTS[l]).map((name) => ({ name, text: readFileSync(new URL(`${l}/knowledge/${name}`, import.meta.url), 'utf8') })),
  };
}

/** Questions whose right source is known, for measuring how well the search finds it. */
export function dataset(l) {
  const t = both(l);
  const d = DOCUMENTS[l];
  const question = (ref, text, sources, referenceAnswer, critical = false) => ({
    ref, text, kind: sources.length > 0 ? 'answerable' : 'abstain', expectedSources: sources.map(([name, grade]) => ({ id: `${name}#1`, grade })), referenceAnswer, tags: [], notes: '', critical,
  });
  return {
    format: 'rag-quality-studio-dataset',
    formatVersion: 1,
    dataset: {
      name: t('Security guidelines: test questions', 'Tietoturvaohjeet: testikysymykset'),
      description: t('Does the search find the right guideline?', 'Löytääkö haku oikean ohjeen?'),
      language: l,
    },
    questions: [
      question('q1', t('Does remote access need two-step sign-in?', 'Tarvitaanko etäyhteyteen kaksivaiheinen kirjautuminen?'), [[d.remote, 3], [d.signIn, 2]], t('Yes. A VPN connection without the second step is not allowed.', 'Kyllä. VPN-yhteyttä ilman toista vaihetta ei sallita.'), true),
      question('q2', t('How long must a password be?', 'Kuinka pitkä salasanan pitää olla?'), [[d.signIn, 3]], t('At least 14 characters.', 'Vähintään 14 merkkiä.')),
      question('q3', t('How often is restoring a backup tried?', 'Kuinka usein varmuuskopion palautusta kokeillaan?'), [[d.backups, 3]], t('Twice a year, in March and in September.', 'Kahdesti vuodessa, maalis- ja syyskuussa.')),
      question('q4', t('What is done with a computer that no longer gets updates?', 'Mitä tehdään tietokoneelle, johon ei enää tule päivityksiä?'), [[d.updates, 3]], t('It is taken out of the network within 30 days.', 'Se poistetaan verkosta 30 päivän kuluessa.')),
      question('q5', t('When is the account of a person who leaves closed?', 'Milloin lähtevän työntekijän tunnus suljetaan?'), [[d.accounts, 3]], t('On the last working day at 16.', 'Viimeisenä työpäivänä kello 16.')),
      question('q6', t('I clicked a link in a suspicious message. What do I do?', 'Napsautin epäilyttävän viestin linkkiä. Mitä teen?'), [[d.incidents, 3]], t('Tell the IT support at once and disconnect the computer from the network.', 'Kerro heti IT-tukeen ja irrota tietokone verkosta.')),
      question('q7', t('How does the staff practise recognising phishing?', 'Miten henkilöstö harjoittelee tietojenkalastelun tunnistamista?'), [[d.training, 3], [d.incidents, 1]], t('With a harmless practice message four times a year.', 'Vaarattomalla harjoitusviestillä neljä kertaa vuodessa.')),
      question('q8', t('How long may the account of a supplier work at a time?', 'Kuinka kauan toimittajan tunnus voi olla voimassa kerrallaan?'), [[d.suppliers, 3]], t('At most six months.', 'Enintään kuusi kuukautta.')),
    ],
  };
}

export const names = (l) => {
  const t = both(l);
  return {
    workflow: t('From assessment to proposals', 'Katselmuksesta korjausehdotuksiksi'),
    trigger: t('An assessment is completed', 'Katselmus valmistuu'),
    endpoint: t('Security guidelines in AI Workflow Toolkit', 'Tietoturvaohjeet Tekoälytyönkuluissa'),
    run: t('First measurement', 'Ensimmäinen mittaus'),
    baseline: t('Approved by the setup of the example, so that the next measurements have something to be compared with.', 'Esimerkin asennus hyväksyi tämän, jotta seuraavilla mittauksilla on vertailukohta.'),
    criticalTrigger: t('A risk becomes critical', 'Riskistä tulee kriittinen'),
    webhooks: { completed: t('Completed assessments to the workflows', 'Valmiit katselmukset työnkuluille'), critical: t('Critical risks to the workflows', 'Kriittiset riskit työnkuluille') },
  };
};
