import { isIP } from 'node:net';

export type NodeEnv = 'development' | 'test' | 'production';

export type AppConfig = {
  nodeEnv: NodeEnv;
  host: string;
  port: number;
  mongodbUri: string;
  mongodbDb: string;
  /** Web origins allowed to call the API. The Android app sends no `Origin`, so it needs no entry. */
  corsOrigins: readonly string[];
  /** How many proxies stand in front of the server; 0 when clients connect directly. */
  trustProxyHops: number;
  /** Overrides the DNS servers Node uses; empty keeps the system's. For PCs where Node picks a dead one. */
  dnsServers: readonly string[];
};

/** The Expo app expects the API here. */
const DEFAULT_PORT = 3002;
/** Expo's web dev server. */
const DEV_ORIGINS: readonly string[] = ['http://localhost:8081'];

/** Names the settings that are wrong, never their values: they may be secrets and this gets logged. */
export class ConfigError extends Error {
  public override name: string = 'ConfigError';

  public constructor(public readonly problems: readonly string[]) {
    super(`Invalid configuration: ${problems.join('; ')}`);
  }
}

function isNodeEnv(value: string): value is NodeEnv {
  return value === 'development' || value === 'test' || value === 'production';
}

/** A bare origin: scheme, host and port, with no path or trailing slash. */
/** In production only https, or the developer's own computer (to try the web app against the hosted API). */
function isProductionOrigin(value: string): boolean {
  return value.startsWith('https://') || /^http:\/\/localhost:\d+$/.test(value);
}

function isOrigin(value: string): boolean {
  return URL.canParse(value) && new URL(value).origin === value;
}

export function loadConfig(env: Readonly<Record<string, string | undefined>>): AppConfig {
  const problems: string[] = [];

  const nodeEnv = env.NODE_ENV || 'development';
  if (!isNodeEnv(nodeEnv)) problems.push('NODE_ENV must be development, test or production');

  const port = env.PORT ? Number(env.PORT) : DEFAULT_PORT;
  if (!Number.isInteger(port) || port < 1 || port > 65535) problems.push('PORT must be a number from 1 to 65535');

  const mongodbUri = env.MONGODB_URI ?? '';
  if (!/^mongodb(\+srv)?:\/\//.test(mongodbUri)) {
    problems.push('MONGODB_URI is required and must start with mongodb:// or mongodb+srv://');
  }

  const listed = (env.CORS_ORIGINS ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  if (!listed.every(isOrigin)) problems.push('CORS_ORIGINS must be a comma-separated list of origins without a path');
  if (nodeEnv === 'production' && (listed.length === 0 || !listed.every(isProductionOrigin))) {
    problems.push('CORS_ORIGINS is required in production and every origin must use https:// (or be http://localhost:<port>)');
  }

  const trustProxyHops = env.TRUST_PROXY_HOPS ? Number(env.TRUST_PROXY_HOPS) : 0;
  if (!Number.isInteger(trustProxyHops) || trustProxyHops < 0) problems.push('TRUST_PROXY_HOPS must be 0 or a whole number');

  const dnsServers = (env.DNS_SERVERS ?? '')
    .split(',')
    .map((server) => server.trim())
    .filter(Boolean);
  if (!dnsServers.every((server) => isIP(server) !== 0)) problems.push('DNS_SERVERS must be a comma-separated list of IP addresses');

  if (problems.length > 0 || !isNodeEnv(nodeEnv)) throw new ConfigError(problems);

  return {
    nodeEnv,
    host: env.HOST || '0.0.0.0',
    port,
    mongodbUri,
    mongodbDb: env.MONGODB_DB || 'manadent',
    corsOrigins: listed.length > 0 ? listed : DEV_ORIGINS,
    dnsServers,
    trustProxyHops,
  };
}
