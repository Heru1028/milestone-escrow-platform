import { ConflictException } from '@nestjs/common';
import { IdempotencyService } from './idempotency.service';

describe('IdempotencyService', () => {
  let service: IdempotencyService;
  let store: Map<string, any>;
  let mockPrisma: any;

  beforeEach(() => {
    store = new Map();
    mockPrisma = {
      idempotencyRecord: {
        findUnique: jest.fn(({ where }) => {
          const k = `${where.userId_key.userId}:${where.userId_key.key}`;
          return Promise.resolve(store.get(k) ?? null);
        }),
        create: jest.fn(({ data }) => {
          const k = `${data.userId}:${data.key}`;
          store.set(k, data);
          return Promise.resolve(data);
        }),
      },
    };
    service = new IdempotencyService(mockPrisma);
  });

  it('executes handler once and replays cached response on duplicate Idempotency-Key', async () => {
    const handler = jest.fn().mockResolvedValue({ milestoneId: 'ms-1', charged: 100000 });

    const first = await service.execute({
      userId: 'user-1',
      key: 'idem-abc-123',
      method: 'POST',
      path: '/api/milestones/ms-1/fund',
      payload: { milestoneId: 'ms-1' },
      handler,
    });

    const second = await service.execute({
      userId: 'user-1',
      key: 'idem-abc-123',
      method: 'POST',
      path: '/api/milestones/ms-1/fund',
      payload: { milestoneId: 'ms-1' },
      handler,
    });

    expect(handler).toHaveBeenCalledTimes(1);
    expect(first.idempotencyReplay).toBe(false);
    expect(second.idempotencyReplay).toBe(true);
    expect(second.charged).toBe(100000);
  });

  it('throws 409 Conflict if the same Idempotency-Key is reused with a different payload', async () => {
    const handler = jest.fn().mockResolvedValue({ ok: true });

    await service.execute({
      userId: 'user-1',
      key: 'idem-xyz-999',
      method: 'POST',
      path: '/api/milestones/ms-1/fund',
      payload: { milestoneId: 'ms-1' },
      handler,
    });

    await expect(
      service.execute({
        userId: 'user-1',
        key: 'idem-xyz-999',
        method: 'POST',
        path: '/api/milestones/ms-2/fund',
        payload: { milestoneId: 'ms-2' },
        handler,
      }),
    ).rejects.toThrow(ConflictException);
  });
});
