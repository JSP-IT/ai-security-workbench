// The start page: texts in the chosen language, the addresses and the state of the applications, and the example.
'use strict';
(() => {
  const APPS = ['workflows', 'cluster', 'quality', 'audit'];
  // Texts that are not in the page before they are needed.
  const ENGLISH = {
    up: 'Running',
    down: 'Does not answer right now',
    out: 'Not in this installation',
    'signin.separate': 'Each application has its own sign-in.',
    'signin.example': 'The example people have the same sign-in in all of them.',
    email: 'Email',
    password: 'Password',
    command: 'Show the sign-in with',
    'now.signed-out': 'Open an application and sign in. Its figures then come here.',
    'now.partly': 'You are not signed in to every application, so something may be missing here.',
  };
  for (const e of document.querySelectorAll('[data-t]')) ENGLISH[e.dataset.t] ??= e.textContent.trim();

  let setup = { apps: APPS, links: {}, people: [] };
  const text = (key) => (Preferences.get().language === 'fi' ? FINNISH : ENGLISH)[key] ?? ENGLISH[key];
  const say = (element, key) => {
    element.dataset.t = key;
    if (element.textContent !== text(key)) element.textContent = text(key);
  };
  function texts() {
    for (const e of document.querySelectorAll('[data-t]')) say(e, e.dataset.t);
    // Guides that are in both languages.
    for (const a of document.querySelectorAll('[data-fi]')) {
      a.dataset.en ??= a.href;
      a.href = a.dataset[Preferences.get().language];
    }
    document.title = text('name');
    document.getElementById('language').value = Preferences.get().language;
    document.getElementById('theme').value = Preferences.get().theme;
    figures();
  }

  const figures = () => Figures.show({ apps: setup.apps, language: Preferences.get().language, base, name: text, say, example: setup.example });

  const base = (app) => `${location.protocol}//${app}.${location.host}`;
  /** With one sign-in for all, the link goes through it, so that nobody sees the sign-in page of an application. */
  const address = (app, path = '/') => base(app) + (setup.signIn === 'shared' ? `/auth/oidc/login?next=${encodeURIComponent(path)}` : path);

  async function check(app, now) {
    const card = document.querySelector(`[data-app="${app}"]`);
    let state = 'out';
    if (setup.apps.includes(app)) {
      const answer = await fetch(`/status/${app}`, { cache: 'no-store' }).catch(() => null);
      state = answer?.ok ? 'up' : 'down';
    }
    const line = card.querySelector('.state');
    line.dataset.state = state;
    say(line, state);
    const open = card.querySelector('[data-open]');
    // An application that is down can still be tried. One that is not here has nothing to open.
    open.hidden = state === 'out';
    if (state === 'up') await Figures.ask(app, base(app), now);
    else Figures.forget(app);
    figures();
  }

  function field(name, value) {
    const row = document.createElement('div');
    const label = document.createElement('dt');
    const content = document.createElement('dd');
    say(label, name);
    content.textContent = value;
    row.append(label, content);
    return row;
  }

  function show() {
    for (const app of APPS) document.querySelector(`[data-open="${app}"]`).href = address(app);
    document.getElementById('example').hidden = !setup.example;
    document.getElementById('mock').hidden = !setup.mock;
    for (const link of document.querySelectorAll('[data-go]')) {
      const path = setup.links[link.dataset.go];
      // What an application that is left out would show is told, but there is nothing to open.
      if (path) link.href = address(link.dataset.appLink, path);
      else link.removeAttribute('href');
      link.closest('li').classList.toggle('missing', !path);
      // An installation from an earlier version may not have this workflow.
      if ('only' in link.closest('li').dataset) link.closest('li').hidden = !path;
    }
    const way = document.getElementById('sign-in-way');
    say(way, setup.signIn === 'separate' ? 'signin.separate' : 'signin.shared');
    if (setup.signIn === 'separate' && setup.example) {
      const more = document.createElement('span');
      say(more, 'signin.example');
      way.after(more);
      more.className = 'lead';
    }
    for (const person of setup.people ?? []) {
      const list = document.createElement('dl');
      list.append(field('email', person.email));
      if (setup.password) list.append(field('password', setup.password));
      document.querySelector(`[data-level="${person.level}"]`).append(list);
    }
    const how = document.createElement('p');
    how.className = 'command';
    const lead = document.createElement('span');
    say(lead, 'command');
    const code = document.createElement('code');
    code.textContent = './workbench.sh sign-in';
    how.append(lead, ' ', code);
    document.querySelector('[data-level="admin"]').append(how);
  }

  document.getElementById('language').addEventListener('change', (e) => { Preferences.set({ language: e.target.value }); texts(); });
  document.getElementById('theme').addEventListener('change', (e) => { Preferences.set({ theme: e.target.value }); texts(); });
  /** `now`: a person came back, maybe after signing in, so the figures are asked at once. */
  const again = (now) => {
    if (document.visibilityState !== 'visible') return;
    if (Preferences.refresh()) texts();
    if (now) Figures.askBackup().then(figures);
    for (const app of APPS) check(app, now);
  };
  window.addEventListener('focus', () => again(true));
  document.addEventListener('visibilitychange', () => again(true));
  setInterval(() => again(false), 30_000);

  texts();
  fetch('/workbench.json', { cache: 'no-store' })
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null)
    .then((found) => {
      if (found) setup = found;
      show();
      again(true);
    });
})();
