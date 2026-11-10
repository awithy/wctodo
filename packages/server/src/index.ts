import { buildApp } from './app';
import { loadConfig } from './config';
import { openDatabase } from './db';
import { Notifier } from './notifier';
import { createNtfySender } from './ntfy';
import { TodoRepo } from './repo';

const config = loadConfig();
const db = openDatabase(config.dbPath);
const repo = new TodoRepo(db);
const send = config.ntfy ? createNtfySender(config.ntfy) : null;

const app = await buildApp({
  repo,
  send,
  webDist: config.webDist,
  logger: { level: process.env.LOG_LEVEL ?? 'info' },
  settings: {
    notifyBeforeHours: config.notifyBeforeHours,
    notifyEveryHours: config.notifyEveryHours,
    notificationsEnabled: send !== null,
  },
});

let notifier: Notifier | undefined;
if (send) {
  notifier = new Notifier(repo, send, {
    notifyBeforeHours: config.notifyBeforeHours,
    notifyEveryHours: config.notifyEveryHours,
    publicUrl: config.publicUrl,
    log: app.log,
  });
  notifier.start(config.notifyCheckSeconds);
  app.log.info({ topic: config.ntfy!.topic, url: config.ntfy!.url }, 'notifications enabled');
} else {
  app.log.warn('NTFY_TOPIC not set: notifications disabled');
}

const shutdown = async (signal: string) => {
  app.log.info({ signal }, 'shutting down');
  notifier?.stop();
  await app.close();
  db.close();
  process.exit(0);
};
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));

await app.listen({ host: config.host, port: config.port });
