import { ConflictException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';

export interface IdempotentExecuteParams<T> {
  userId: string;
  key?: string;
  method: string;
  path: string;
  payload: unknown;
  handler: () => Promise<T>;
}

@Injectable()
export class IdempotencyService {
  constructor(private readonly prisma: PrismaService) {}

  hashPayload(payload: unknown): string {
    return createHash('sha256')
      .update(JSON.stringify(payload ?? {}))
      .digest('hex');
  }

  async execute<T extends Record<string, any>>(
    params: IdempotentExecuteParams<T>,
  ): Promise<T & { idempotencyReplay?: boolean }> {
    const trimmedKey = params.key?.trim();
    if (!trimmedKey) {
      const res = await params.handler();
      return { ...res, idempotencyReplay: false };
    }

    const requestHash = this.hashPayload({
      method: params.method,
      path: params.path,
      payload: params.payload,
    });

    const existing = await this.prisma.idempotencyRecord.findUnique({
      where: {
        userId_key: {
          userId: params.userId,
          key: trimmedKey,
        },
      },
    });

    if (existing) {
      if (existing.requestHash !== requestHash) {
        throw new ConflictException(
          'Idempotency-Key was already used with a different request payload or endpoint',
        );
      }
      return {
        ...(existing.responseBody as T),
        idempotencyReplay: true,
      };
    }

    const result = await params.handler();

    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
    await this.prisma.idempotencyRecord.create({
      data: {
        userId: params.userId,
        key: trimmedKey,
        method: params.method,
        path: params.path,
        requestHash,
        statusCode: 201,
        responseBody: JSON.parse(JSON.stringify(result)) as Prisma.InputJsonValue,
        expiresAt,
      },
    });

    return {
      ...result,
      idempotencyReplay: false,
    };
  }
}
