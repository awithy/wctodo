import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const optionalString = z
  .string()
  .optional()
  .transform((s) => (s?.trim() ? s.trim() : undefined));

const envSchema = z.object({
  HOST: z.string().default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65535).default(8080),
  DB_PATH: z.string().default('./data/wctodo.db'),
  WEB_DIST: optionalString,
  NTFY_URL: z.url().default('https://ntfy.sh'),
  NTFY_TOPIC: optionalString,
  NTFY_TOKEN: optionalString,
  NOTIFY_BEFORE_HOURS: z.coerce.number().min(0).default(24),
  NOTIFY_EVERY_HOURS: z.coerce.number().min(0).default(4),
  NOTIFY_CHECK_SECONDS: z.coerce.number().min(5).default(60),
  PUBLIC_URL: optionalString,
});

export interface Config {
  host: string;
  port: number;
  dbPath: string;
  webDist: string;
  ntfy: { url: string; topic: string; token?: string } | null;
  notifyBeforeHours: number;
  notifyEveryHours: number;
  notifyCheckSeconds: number;
  publicUrl?: string;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    throw new Error(`Invalid configuration:\n${z.prettifyError(parsed.error)}`);
  }
  const e = parsed.data;
  // Works for both src/index.ts (dev) and dist/index.js (bundled): both sit one level below the package.
  const defaultWebDist = resolve(dirname(fileURLToPath(import.meta.url)), '../../web/dist');
  return {
    host: e.HOST,
    port: e.PORT,
    dbPath: e.DB_PATH,
    webDist: e.WEB_DIST ?? defaultWebDist,
    ntfy: e.NTFY_TOPIC
      ? { url: e.NTFY_URL.replace(/\/+$/, ''), topic: e.NTFY_TOPIC, token: e.NTFY_TOKEN }
      : null,
    notifyBeforeHours: e.NOTIFY_BEFORE_HOURS,
    notifyEveryHours: e.NOTIFY_EVERY_HOURS,
    notifyCheckSeconds: e.NOTIFY_CHECK_SECONDS,
    publicUrl: e.PUBLIC_URL?.replace(/\/+$/, ''),
  };
}
