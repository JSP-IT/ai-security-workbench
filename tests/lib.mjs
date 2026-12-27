import { readFileSync } from 'node:fs';
import { Client } from '../setup/http.mjs';
import { CLIENT_IDS } from '../setup/names.mjs';

const file = process.env.WB_ENV_FILE ?? new URL('../.env', import.meta.url);
/** The settings of the running workbench. */
export const env = Object.fromEntries(readFileSync(file, 'utf8').split('\n').map((line) => /^(WB_\w+)='(.*)'$/.exec(line)).filter(Boolean).map((m) => [m[1], m[2]]));
export const apps = env.WB_APPS.split(',');
export const home = `http://${env.WB_DOMAIN}:8540`;
export const address = (app) => `http://${app}.${env.WB_DOMAIN}:8540`;

const PATHS = { workflows: '/api/v1/auth/login', cluster: '/api/v1/auth/login', quality: '/api/v1/session', audit: '/api/v1/sign-in' };
/** Signs in to the sign-in of the application itself. */
export async function as(app, email, password = env.WB_EXAMPLE_PASSWORD) {
  const client = new Client(address(app), { headers: { 'x-requested-with': CLIENT_IDS[app] } });
  await client.post(PATHS[app], { email, password });
  return client;
}
export const admin = (app) => as(app, env.WB_ADMIN_EMAIL, env.WB_ADMIN_PASSWORD);
export const list = (answer) => answer.items ?? answer;
