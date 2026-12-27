// The choice of language and appearance. It runs before the first paint. This page is the only one that makes the cookie; the
// applications read it and write it again when somebody chooses in them.
'use strict';
const Preferences = (() => {
  const NAME = 'workbench_preferences';
  const LANGUAGES = ['en', 'fi'];
  const THEMES = ['system', 'light', 'dark'];

  function read() {
    const found = document.cookie.split('; ').find((c) => c.startsWith(`${NAME}=`));
    const values = new URLSearchParams(found ? found.slice(NAME.length + 1) : '');
    const [language, theme] = [values.get('language'), values.get('theme')];
    return { language: LANGUAGES.includes(language) ? language : null, theme: THEMES.includes(theme) ? theme : null };
  }

  function write(next) {
    const domain = location.hostname;
    const value = new URLSearchParams({ language: next.language, theme: next.theme, domain });
    document.cookie = `${NAME}=${value}; Domain=${domain}; Path=/; Max-Age=31536000; SameSite=Lax${location.protocol === 'https:' ? '; Secure' : ''}`;
  }

  const ofBrowser = () => navigator.languages.map((l) => l.slice(0, 2).toLowerCase()).find((l) => LANGUAGES.includes(l)) ?? 'en';
  let now = {};
  /** Takes what the cookie says into use, and completes it. */
  function refresh() {
    const saved = read();
    const next = { language: saved.language ?? now.language ?? ofBrowser(), theme: saved.theme ?? now.theme ?? 'system' };
    if (!saved.language || !saved.theme) write(next);
    const changed = next.language !== now.language || next.theme !== now.theme;
    now = next;
    document.documentElement.lang = now.language;
    if (now.theme === 'system') delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = now.theme;
    return changed;
  }
  refresh();
  return { get: () => now, refresh, set(change) { write({ ...now, ...change }); refresh(); } };
})();
