import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AuthGuard } from './common/auth.js';
import { PrismaService } from './common/prisma.service.js';
import { AuthController } from './modules/auth.controller.js';
import { PortalController } from './modules/portal.controller.js';
import { PublicController } from './modules/public.controller.js';
import { StaffController } from './modules/staff.controller.js';
import { TradeController } from './modules/trade.controller.js';

@Module({
  controllers: [PublicController, PortalController, AuthController, TradeController, StaffController],
  providers: [PrismaService, { provide: APP_GUARD, useClass: AuthGuard }],
})
export class AppModule {}
