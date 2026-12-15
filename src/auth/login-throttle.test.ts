import { describe, expect, it } from 'vitest';

import { fakeClock } from '../test-support/fakes';
import { LoginThrottle, MAX_FAILURES, WINDOW_MS } from './login-throttle';

describe('LoginThrottle', () => {
  const setup = (): { clock: ReturnType<typeof fakeClock>; throttle: LoginThrottle } => {
    const clock = fakeClock();
    return { clock, throttle: new LoginThrottle(clock.now) };
  };

  it('allows the first attempts and then blocks with the seconds to wait', () => {
    const { throttle } = setup();
    for (let i = 0; i < MAX_FAILURES; i += 1) expect(throttle.register('a')).toBe(0);
    expect(throttle.register('a')).toBe(WINDOW_MS / 1000);
  });

  it('counts down the wait as time passes, rounding up', () => {
    const { clock, throttle } = setup();
    for (let i = 0; i < MAX_FAILURES; i += 1) throttle.register('a');
    clock.advance(WINDOW_MS - 1500);
    expect(throttle.register('a')).toBe(2);
  });

  it('allows attempts again when the window has ended', () => {
    const { clock, throttle } = setup();
    for (let i = 0; i < MAX_FAILURES; i += 1) throttle.register('a');
    clock.advance(WINDOW_MS);
    expect(throttle.register('a')).toBe(0);
  });

  it('tracks each client on its own', () => {
    const { throttle } = setup();
    for (let i = 0; i < MAX_FAILURES; i += 1) throttle.register('a');
    expect(throttle.register('a')).toBeGreaterThan(0);
    expect(throttle.register('b')).toBe(0);
  });

  it('forgets the failures of a client that logged in', () => {
    const { throttle } = setup();
    for (let i = 0; i < MAX_FAILURES; i += 1) throttle.register('a');
    throttle.clear('a');
    expect(throttle.register('a')).toBe(0);
  });
});
