import { describe, expect, it } from 'vitest';

import { ConfigError } from './app-config';
import { describeStartupError } from './describe-startup-error';

describe('describeStartupError', () => {
  it('shows the code and system call but never the message', () => {
    const error = Object.assign(new Error('querySrv ECONNREFUSED _mongodb._tcp.secret.example'), {
      code: 'ECONNREFUSED',
      syscall: 'querySrv',
    });
    expect(describeStartupError(error)).toBe('Error ECONNREFUSED querySrv');
  });

  it('shows our own configuration message in full', () => {
    expect(describeStartupError(new ConfigError(['PORT is wrong']))).toBe('Invalid configuration: PORT is wrong');
  });
});
