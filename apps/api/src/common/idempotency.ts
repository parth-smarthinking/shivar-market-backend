import { ApiError, sha } from './core.js';
import type { Tx } from './prisma.service.js';
import { PrismaService } from './prisma.service.js';

/**
 * Replay the prior outcome for the same actor, route, key and payload. A different payload
 * returns 409 (BRD API-01). The work and the receipt commit in one transaction.
 */
export async function idempotent<T>(
  prisma: PrismaService,
  actorId: string,
  route: string,
  key: string | undefined,
  payload: unknown,
  work: (tx: Tx) => Promise<T>,
): Promise<T & { replayed?: boolean }> {
  if (!key || key.length < 8 || key.length > 100) throw new ApiError(400, 'IDEMPOTENCY_KEY_REQUIRED');
  const hash = sha(JSON.stringify(payload));
  return prisma.db.$transaction(async (tx) => {
    const prior = await tx.idempotencyKey.findUnique({ where: { actorId_route_key: { actorId, route, key } } });
    if (prior) {
      if (prior.hash !== hash) throw new ApiError(409, 'IDEMPOTENCY_MISMATCH');
      return { ...(JSON.parse(prior.body) as T), replayed: true };
    }
    const result = await work(tx);
    await tx.idempotencyKey.create({ data: { actorId, route, key, hash, status: 201, body: JSON.stringify(result) } });
    return result as T & { replayed?: boolean };
  });
}
