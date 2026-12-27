// The names and addresses of the workbench, from the environment that compose.yaml gives.
const env = process.env;

export const APPS = ['workflows', 'cluster', 'quality', 'audit'];
export const CLIENT_IDS = { workflows: 'ai-workflow-toolkit', cluster: 'distributed-ai-framework', quality: 'rag-quality-studio', audit: 'security-audit-toolkit' };

/** The levels, from the least rights to the most, with their roles in each application. */
export const LEVELS = {
  viewer: { workflows: 'viewer', cluster: 'viewer', quality: 'viewer', audit: 'viewer' },
  auditor: { workflows: 'auditor', cluster: 'auditor', quality: 'auditor', audit: 'auditor' },
  operator: { workflows: 'operator', cluster: 'operator', quality: 'operator', audit: 'contributor' },
  admin: { workflows: 'admin', cluster: 'admin', quality: 'admin', audit: 'admin' },
};

export const GROUPS = {
  en: { viewer: 'Readers', auditor: 'Auditors', operator: 'Users', admin: 'Administrators' },
  fi: { viewer: 'Lukijat', auditor: 'Auditoijat', operator: 'Käyttäjät', admin: 'Ylläpitäjät' },
};

export const EXAMPLE_PEOPLE = {
  viewer: { first: 'Leena', last: { en: 'Reader', fi: 'Lukija' }, email: 'viewer@example.com' },
  auditor: { first: 'Aaro', last: { en: 'Auditor', fi: 'Auditoija' }, email: 'auditor@example.com' },
  operator: { first: 'Kaisa', last: { en: 'User', fi: 'Käyttäjä' }, email: 'user@example.com' },
};
export const ADMIN_NAME = { first: 'Yrjö', last: { en: 'Administrator', fi: 'Ylläpitäjä' } };

/** Ollama calls a model without a version `latest`, and the cluster offers it with that whole name. */
const whole = (model = '') => (!model || model.split('/').at(-1).includes(':') ? model : `${model}:latest`);

export function settings(e = env) {
  const language = e.WB_LANGUAGE === 'fi' ? 'fi' : 'en';
  const url = (name) => `${e.WB_URL_SCHEME}://${name ? `${name}.` : ''}${e.WB_DOMAIN}${e.WB_URL_PORT ?? ''}`;
  const local = (e.WB_DOMAIN ?? '').endsWith('.localhost');
  return {
    language,
    url,
    local,
    /** Names that no public authority gives a certificate to: Caddy makes it itself. */
    ownCertificate: !local && /\.(internal|home\.arpa|local)$/.test(e.WB_DOMAIN ?? ''),
    domain: e.WB_DOMAIN,
    example: e.WB_EXAMPLE === 'true',
    organization: e.WB_ORGANIZATION ?? '',
    shared: e.WB_SIGN_IN !== 'separate',
    apps: APPS.filter((a) => (e.WB_APPS ?? '').split(',').map((x) => x.trim()).includes(a)),
    admin: { email: e.WB_ADMIN_EMAIL, password: e.WB_ADMIN_PASSWORD, name: `${ADMIN_NAME.first} ${ADMIN_NAME.last[language]}` },
    examplePassword: e.WB_EXAMPLE_PASSWORD,
    model: {
      source: e.WB_MODEL_SOURCE,
      ollamaUrl: e.WB_MODEL_SOURCE === 'external' ? e.WB_OLLAMA_URL : 'http://ollama:11434',
      text: e.WB_MODEL_SOURCE === 'mock' ? 'mock-text' : whole(e.WB_MODEL),
      embedding: e.WB_MODEL_SOURCE === 'mock' ? 'mock-embed' : whole(e.WB_EMBEDDING_MODEL),
    },
  };
}
