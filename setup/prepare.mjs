// Runs before the agent and Keycloak start, and writes the files that they read. Each file belongs only to its reader.
import { chownSync, renameSync, writeFileSync } from 'node:fs';
import { agentSettings } from './agent.mjs';
import { settings } from './names.mjs';
import { realm } from './realm.mjs';

const s = settings();
const write = (path, value, [user, group]) => {
  writeFileSync(`${path}.new`, JSON.stringify(value, null, 2), { mode: 0o400 });
  chownSync(`${path}.new`, user, group);
  renameSync(`${path}.new`, path);
};
write('/out/agent/agent.yaml', agentSettings(s), [65532, 65532]);
const secret = (app) => process.env[`WB_${app.toUpperCase()}_CLIENT_SECRET`];
write('/out/realm/workbench-realm.json', realm(s, { workflows: secret('workflows'), cluster: secret('cluster'), quality: secret('quality'), audit: secret('audit') }), [1000, 0]);
