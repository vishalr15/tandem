import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { createApp, WEB_DIR } from './app.js';
import { loadConfig } from './config.js';
import { oauthConfigFromEnv, signInEmailsFromEnv } from './oauth.js';

const config = loadConfig();
const oauth = oauthConfigFromEnv();
const signInEmails = signInEmailsFromEnv();
const app = createApp({
  dbPath: config.dbPath,
  publicUrl: config.publicUrl,
  oauth,
  signInEmails,
  contactEmail: process.env.CONTACT_EMAIL?.trim() || null,
  agentIdleHours: config.agentIdleHours,
  pluginMarketplace: config.pluginMarketplace,
});
const port = await app.listen(config.port, config.host);

console.log(`Tandem is listening on http://${config.host}:${port}`);
console.log(`database: ${config.dbPath}`);
if (!existsSync(join(WEB_DIR, 'index.html'))) {
  console.log(`\nThe web page is not built, so browsers get "Not found". Run: npm run build`);
}
console.log(`sign-in providers: ${Object.keys(oauth).join(', ') || 'none (invite links only)'}`);
if (signInEmails.length) console.log(`new accounts by sign-in: ${signInEmails.length} allowed email addresses`);

const setup = app.svc.ensureSetupInvite();
if (setup) {
  console.log('\nNobody has joined yet. Open this link once to create the first person and room:');
  console.log(`  ${config.baseUrl}/join#${setup}\n`);
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    void app.close().then(() => process.exit(0));
  });
}
