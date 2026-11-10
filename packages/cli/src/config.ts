import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

export interface CliConfig {
  url: string;
  cert?: string;
  key?: string;
  ca?: string;
}

export const DEFAULT_URL = 'http://127.0.0.1:8080';

export function configPath(env = process.env): string {
  const base = env.XDG_CONFIG_HOME || join(homedir(), '.config');
  return env.WCTODO_CONFIG || join(base, 'wctodo', 'config.json');
}

const expandHome = (p: string) => (p.startsWith('~/') ? join(homedir(), p.slice(2)) : resolve(p));

/** Precedence: command-line flags, then WCTODO_* env vars, then the config file, then defaults. */
export function loadConfig(flags: Partial<CliConfig>, env = process.env): CliConfig {
  const path = configPath(env);
  let file: Partial<CliConfig> = {};
  if (existsSync(path)) {
    try {
      file = JSON.parse(readFileSync(path, 'utf8')) as Partial<CliConfig>;
    } catch (err) {
      throw new Error(`Could not read ${path}: ${(err as Error).message}`, { cause: err });
    }
  }
  const pick = (k: keyof CliConfig) =>
    flags[k] || env[`WCTODO_${k.toUpperCase()}`] || file[k] || undefined;
  const cert = pick('cert');
  const key = pick('key');
  const ca = pick('ca');
  if (Boolean(cert) !== Boolean(key)) {
    throw new Error('Client certificate and key must be configured together (cert + key)');
  }
  return {
    url: (pick('url') ?? DEFAULT_URL).replace(/\/+$/, ''),
    cert: cert && expandHome(cert),
    key: key && expandHome(key),
    ca: ca && expandHome(ca),
  };
}
