import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3';
import { PrismaClient } from '../generated/prisma/client.js';

export type Tx = Omit<
  PrismaClient,
  '$connect' | '$disconnect' | '$on' | '$transaction' | '$extends'
>;

export function createPrisma(url = process.env.DATABASE_URL ?? 'file:./dev.db') {
  const adapter = new PrismaBetterSqlite3({ url });
  return new PrismaClient({ adapter });
}

@Injectable()
export class PrismaService implements OnModuleInit, OnModuleDestroy {
  readonly db = createPrisma();
  async onModuleInit() {
    await this.db.$connect();
  }
  async onModuleDestroy() {
    await this.db.$disconnect();
  }
}
