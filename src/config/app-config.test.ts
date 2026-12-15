import { describe, expect, it } from 'vitest';

import { ConfigError, loadConfig } from './app-config';

const uri = 'mongodb://localhost:27017';

describe('loadConfig', () => {
  it('fills in development defaults', () => {
    expect(loadConfig({ MONGODB_URI: uri })).toEqual({
      nodeEnv: 'development',
      host: '0.0.0.0',
      port: 3002,
      mongodbUri: uri,
      mongodbDb: 'manadent',
      corsOrigins: ['http://localhost:8081'],
      dnsServers: [],
      trustProxyHops: 0,
    });
  });

  it('reads a list of origins', () => {
    const config = loadConfig({ MONGODB_URI: uri, CORS_ORIGINS: 'https://a.example, https://b.example' });
    expect(config.corsOrigins).toEqual(['https://a.example', 'https://b.example']);
  });

  it('reads DNS servers and refuses anything that is not an IP address', () => {
    expect(loadConfig({ MONGODB_URI: uri, DNS_SERVERS: '9.9.9.9, 1.1.1.1' }).dnsServers).toEqual(['9.9.9.9', '1.1.1.1']);
    expect(() => loadConfig({ MONGODB_URI: uri, DNS_SERVERS: 'dns.example' })).toThrow(ConfigError);
  });

  it('requires a database address', () => {
    expect(() => loadConfig({})).toThrow(ConfigError);
  });

  it('lets production also allow the local web app', () => {
    const config = loadConfig({
      NODE_ENV: 'production',
      MONGODB_URI: uri,
      CORS_ORIGINS: 'https://app.example, http://localhost:8081',
    });
    expect(config.corsOrigins).toEqual(['https://app.example', 'http://localhost:8081']);
  });

  it.each(['', 'http://a.example', 'http://localhost', 'http://localhost.evil.example:8081', '*', 'https://a.example/path'])('refuses %j as production origins', (origins) => {
    expect(() => loadConfig({ NODE_ENV: 'production', MONGODB_URI: uri, CORS_ORIGINS: origins })).toThrow(ConfigError);
  });

  it('never repeats a value in the error message', () => {
    expect(() => loadConfig({ MONGODB_URI: 'user:hunter2@host' })).toThrow(expect.not.stringContaining('hunter2'));
  });
});
