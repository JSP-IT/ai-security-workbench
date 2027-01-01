import { readFileSync } from 'node:fs';
import { Client } from '../setup/http.mjs';
import { CLIENT_IDS } from '../setup/names.mjs';
import { throughKeycloak } from '../setup/sign-in.mjs';

const file = process.env.WB_ENV_FILE ?? new URL('../.env', import.meta.url);
/** The settings of the running workbench. */
export const env = Object.fromEntries(readFileSync(file, 'utf8').split('\n').map((line) => /^(WB_\w+)='(.*)'$/.exec(line)).filter(Boolean).map((m) => [m[1], m[2]]));
export const apps = env.WB_APPS.split(',');
export const home = `http://${env.WB_DOMAIN}:8540`;
export const address = (app) => `http://${app}.${env.WB_DOMAIN}:8540`;
export const shared = env.WB_SIGN_IN !== 'separate';

const PATHS = { workflows: '/api/v1/auth/login', cluster: '/api/v1/auth/login', quality: '/api/v1/session', audit: '/api/v1/sign-in' };
/** Signs in to an application: through Keycloak, or with the sign-in of the application itself. */
export async function as(app, email, password = env.WB_EXAMPLE_PASSWORD) {
  if (shared) return throughKeycloak(app, { url: address }, {}, { email, password });
  const client = new Client(address(app), { headers: { 'x-requested-with': CLIENT_IDS[app] } });
  await client.post(PATHS[app], { email, password });
  return client;
}

const ASKS = { workflows: '/api/v1/collections', cluster: '/api/v1/nodes', quality: '/api/v1/datasets', audit: '/api/v1/me' };
const signedIn = {};
/** The administrator. One sign-in is used as long as it is valid: the applications limit how often somebody may sign in. */
export async function admin(app) {
  const still = signedIn[app] && (await signedIn[app].get(ASKS[app]).then(() => true, () => false));
  if (!still) signedIn[app] = await as(app, env.WB_ADMIN_EMAIL, env.WB_ADMIN_PASSWORD);
  return signedIn[app];
}
export const list = (answer) => answer.items ?? answer;
