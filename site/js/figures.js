// The figures of the applications on the start page. The browser asks each application for its own summary with the session
// that the person has there, so everyone sees only what the application would show them. Nothing is stored here or on the
// server. An application that has no summary, or where nobody is signed in, is left without figures.
'use strict';
const Figures = (() => {
  // What the page can tell about. Anything else that an application may add later is left out.
  const LABELS = {
    'approvals.pending': ['Approvals waiting for you', 'Odottaa hyväksyntääsi'],
    'runs.active': ['Workflows running', 'Työnkulkuja käynnissä'],
    'runs.failed': ['Failed workflows, 7 days', 'Epäonnistuneita työnkulkuja, 7 päivää'],
    'nodes.online': ['Computers online', 'Tietokoneita käytettävissä'],
    'jobs.open': ['Jobs waiting or running', 'Töitä jonossa tai käynnissä'],
    'jobs.failed': ['Failed jobs, 24 hours', 'Epäonnistuneita töitä, 24 tuntia'],
    'enrollments.waiting': ['Computers asking to join', 'Tietokoneita pyytää liittymistä'],
    'runs.running': ['Measurements running', 'Mittauksia käynnissä'],
    'quality.hit': ['Right source found, latest measurement', 'Oikea lähde löytyi, viimeisin mittaus'],
    'questions.regressed': ['Questions that got worse', 'Huonontuneita kysymyksiä'],
    'verdict.failed': ['Measurements that missed the criteria', 'Mittauksia, jotka eivät täytä ehtoja'],
    'risks.critical': ['Critical risks', 'Kriittisiä riskejä'],
    'risks.open': ['Open risks', 'Avoimia riskejä'],
    'actions.overdue': ['Corrections that are late', 'Myöhässä olevia korjauksia'],
    'findings.new': ['Findings to decide on', 'Päätöstä odottavia havaintoja'],
    'webhooks.failed': ['Messages that were not delivered, 7 days', 'Perille menemättömiä viestejä, 7 päivää'],
  };
  // The most urgent first.
  const ORDER = ['risks.critical', 'actions.overdue', 'approvals.pending', 'verdict.failed', 'questions.regressed', 'webhooks.failed', 'runs.failed', 'jobs.failed', 'nodes.online', 'enrollments.waiting'];
  const DAY = 86_400_000;
  /** A key that ends sooner than this is told. The setup renews its own keys long before. */
  const KEY_DAYS = 30;
  const BACKUP_DAYS = 7;
  const PAUSE = 55_000;

  const answers = {};
  const asked = {};
  let backup = null;

  const isPath = (p) => typeof p === 'string' && /^\/(?!\/)/.test(p);
  const isDay = (d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d));
  const daysTo = (day) => (Date.parse(day) - Date.now()) / DAY;

  /** An answer comes from another program, so only what has the right form is taken. */
  function understand(body) {
    if (body?.version !== 1 || !Array.isArray(body.items)) return { state: 'none' };
    return {
      state: 'known',
      items: body.items.filter((i) => Object.hasOwn(LABELS, i?.key) && Number.isFinite(i.value) && isPath(i.path)),
      // Only administrators get the list of keys.
      keys: Array.isArray(body.keys) ? body.keys.filter((k) => typeof k?.name === 'string' && isDay(k.expiresOn) && isPath(k.path)) : null,
    };
  }

  /** Asks an application, at most once in a minute unless `now`. */
  async function ask(app, base, now) {
    if (!now && Date.now() - (asked[app] ?? 0) < PAUSE) return;
    asked[app] = Date.now();
    const r = await fetch(`${base}/api/v1/summary`, { credentials: 'include', cache: 'no-store', signal: AbortSignal.timeout(10_000) }).catch(() => null);
    if (r?.status === 401) answers[app] = { state: 'signed-out' };
    // One bad answer does not take away what is known.
    else if (r?.ok) answers[app] = understand(await r.json().catch(() => null));
    else answers[app] ??= { state: 'none' };
  }
  const forget = (app) => {
    delete answers[app];
    delete asked[app];
  };

  async function askBackup() {
    const r = await fetch('/backup.json', { cache: 'no-store' }).catch(() => null);
    const found = r?.status === 200 ? await r.json().catch(() => null) : null;
    backup = isDay(found?.on) ? found.on : null;
  }

  // ---- Showing

  const number = (language, value, unit) => new Intl.NumberFormat(language === 'fi' ? 'fi-FI' : 'en-GB', unit === 'percent' ? { style: 'percent', maximumFractionDigits: 1 } : {}).format(unit === 'percent' ? value / 100 : value);
  const day = (language, value) => new Intl.DateTimeFormat(language === 'fi' ? 'fi-FI' : 'en-GB', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(value));
  const words = (language, item) => ({
    label: LABELS[item.key][language === 'fi' ? 1 : 0],
    value: number(language, item.value, item.unit) + (Number.isFinite(item.of) ? ` / ${number(language, item.of)}` : ''),
  });

  /** Changes a list without making again the rows that stay, so that the focus of the keyboard stays too. */
  function fill(list, rows) {
    const old = new Map([...list.children].map((li) => [li.dataset.key, li]));
    const wanted = rows.map((row) => {
      const li = old.get(row.key) ?? document.createElement('li');
      const key = JSON.stringify(row);
      if (li.dataset.is === key) return li;
      li.dataset.key = row.key;
      li.dataset.is = key;
      li.classList.toggle('attention', Boolean(row.attention));
      const where = row.href ? (li.querySelector('a') ?? document.createElement('a')) : document.createElement('span');
      if (row.href) where.href = row.href;
      const parts = [['what', row.label], ['value', row.value], ['where', row.app]].filter(([, text]) => text).map(([name, text]) => {
        const part = document.createElement('span');
        part.className = name;
        part.textContent = text;
        return part;
      });
      where.replaceChildren(...parts.flatMap((part, i) => (i ? [' ', part] : [part])));
      if (li.firstChild !== where) li.replaceChildren(where);
      return li;
    });
    for (const li of [...list.children]) if (!wanted.includes(li)) li.remove();
    wanted.forEach((li, i) => list.children[i] !== li && list.insertBefore(li, list.children[i] ?? null));
    list.hidden = rows.length === 0;
  }

  /** @param setup.base gives the address of an application, setup.name its name in the language. */
  function show({ apps, language, base, name, say, example }) {
    const urgent = [];
    for (const app of apps) {
      const { state, items = [], keys } = answers[app] ?? {};
      const card = document.querySelector(`.card[data-app="${app}"]`);
      fill(card.querySelector('.figures'), items.map((i) => ({ key: i.key, href: base(app) + i.path, attention: i.attention, ...words(language, i) })));
      card.querySelector('.signed-out').hidden = state !== 'signed-out';
      for (const i of items) if (i.attention) urgent.push({ key: `${app} ${i.key}`, rank: ORDER.indexOf(i.key), href: base(app) + i.path, app: name(app), ...words(language, i) });
      for (const k of keys ?? []) {
        if (daysTo(k.expiresOn) > KEY_DAYS) continue;
        urgent.push({ key: `${app} key ${k.name}`, rank: 50, href: base(app) + k.path, app: name(app), label: (language === 'fi' ? `Avain ${k.name} päättyy` : `The key ${k.name} ends on`), value: day(language, k.expiresOn) });
      }
    }
    const known = apps.filter((a) => answers[a]?.state === 'known');
    const administrator = known.some((a) => answers[a].keys);
    if (administrator && backup && daysTo(backup) < -BACKUP_DAYS) urgent.push({ key: 'backup', rank: 60, label: language === 'fi' ? 'Viimeisin varmuuskopio on vanha:' : 'The latest backup is old:', value: day(language, backup) });
    // Who only tries the example needs no backup.
    if (administrator && !backup && !example) urgent.push({ key: 'backup', rank: 60, label: language === 'fi' ? 'Varmuuskopiota ei ole vielä tehty. Komento:' : 'There is no backup yet. The command:', value: './workbench.sh backup' });
    urgent.sort((a, b) => (a.rank < 0 ? 40 : a.rank) - (b.rank < 0 ? 40 : b.rank));
    fill(document.getElementById('urgent'), urgent);

    const signedOut = apps.some((a) => answers[a]?.state === 'signed-out');
    document.getElementById('now').hidden = known.length === 0 && !signedOut;
    const line = document.getElementById('now-state');
    line.hidden = urgent.length > 0 && !signedOut;
    say(line, known.length === 0 ? 'now.signed-out' : signedOut ? 'now.partly' : 'now.quiet');
    document.getElementById('now-keys').hidden = !urgent.some((u) => u.rank === 50);
  }
  return { ask, askBackup, forget, show };
})();
