import { beforeEach, describe, expect, it } from 'vitest';

import { fakeClock, InMemorySessionRepository } from '../test-support/fakes';
import { IDLE_LIMIT_MS, MAX_AGE_MS, SessionService } from './session-service';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

describe('SessionService', () => {
  let repository: InMemorySessionRepository;
  let clock: ReturnType<typeof fakeClock>;
  let service: SessionService;

  beforeEach(() => {
    repository = new InMemorySessionRepository();
    clock = fakeClock();
    service = new SessionService(repository, clock.now);
  });

  it('starts a session with a random token and stores only its hash', async () => {
    const first = await service.start('user-1');
    const second = await service.start('user-1');
    expect(first).toMatch(/^[\w-]{43}$/);
    expect(first).not.toBe(second);
    const [stored] = [...repository.sessions.values()];
    expect(stored?.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify([...repository.sessions.values()])).not.toContain(first);
    expect(stored?.expiresAt).toEqual(new Date(clock.now().getTime() + IDLE_LIMIT_MS));
  });

  it('resolves a live token to its user', async () => {
    const token = await service.start('user-1');
    expect(await service.resolve(token)).toBe('user-1');
  });

  it('does not resolve an unknown token', async () => {
    expect(await service.resolve('nope')).toBeNull();
  });

  it('expires a session after the idle limit', async () => {
    const token = await service.start('user-1');
    clock.advance(IDLE_LIMIT_MS);
    expect(await service.resolve(token)).toBeNull();
  });

  it('does not write on every request, but renews the session after an hour', async () => {
    const token = await service.start('user-1');
    const [{ lastUsedAt: started } = { lastUsedAt: new Date(0) }] = repository.sessions.values();

    clock.advance(HOUR_MS - 1);
    await service.resolve(token);
    expect([...repository.sessions.values()][0]?.lastUsedAt).toEqual(started);

    clock.advance(1);
    await service.resolve(token);
    const renewed = [...repository.sessions.values()][0];
    expect(renewed?.lastUsedAt).toEqual(clock.now());
    expect(renewed?.expiresAt).toEqual(new Date(clock.now().getTime() + IDLE_LIMIT_MS));
  });

  it('ends every session after the maximum age, however often it is used', async () => {
    const token = await service.start('user-1');
    const createdAt = clock.now();
    for (let day = 10; day <= 80; day += 10) {
      clock.advance(10 * DAY_MS);
      expect(await service.resolve(token)).toBe('user-1');
    }
    expect([...repository.sessions.values()][0]?.expiresAt).toEqual(new Date(createdAt.getTime() + MAX_AGE_MS));
    clock.advance(10 * DAY_MS);
    expect(await service.resolve(token)).toBeNull();
  });

  it('ends a session', async () => {
    const token = await service.start('user-1');
    await service.end(token);
    expect(await service.resolve(token)).toBeNull();
  });
});
