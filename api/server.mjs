import { createApp } from './app.mjs';
import { database } from './db.mjs';

const production = process.env.NODE_ENV === 'production';
const config = {
  production,
  webOrigin: process.env.WEB_ORIGIN || 'http://127.0.0.1:3000',
  delivery: process.env.CONTACT_DELIVERY || 'webhook',
  contactSecret: process.env.CONTACT_SECRET,
  webhookUrl: process.env.CONTACT_WEBHOOK_URL,
  webhookToken: process.env.CONTACT_WEBHOOK_TOKEN,
};

if (!['development', 'webhook'].includes(config.delivery)) throw new Error('Choose a supported CONTACT_DELIVERY option.');
if (config.contactSecret && config.contactSecret.length < 32) throw new Error('CONTACT_SECRET must contain at least 32 characters.');
if (production && (config.delivery !== 'webhook' || !config.contactSecret || !config.webhookToken ||
    !config.webhookUrl?.startsWith('https://') || !config.webOrigin.startsWith('https://'))) {
  throw new Error('Production requires an HTTPS portal and verification webhook, a webhook token, and CONTACT_SECRET.');
}

const pool = database();
const app = createApp(pool, config);
const host = process.env.API_HOST || '127.0.0.1';
const port = Number(process.env.API_PORT || 4000);
const server = app.listen(port, host, () => console.log(`Parish API listening at http://${host}:${port}`));

for (const signal of ['SIGTERM', 'SIGINT']) {
  process.once(signal, () => server.close(() => pool.end()));
}
