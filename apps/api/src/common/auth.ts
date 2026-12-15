import {
  CanActivate,
  ExecutionContext,
  Injectable,
  SetMetadata,
  createParamDecorator,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { ApiError, NOW, sha } from './core.js';
import { PrismaService } from './prisma.service.js';

export type Role = 'farmer' | 'buyer' | 'gp' | 'admin';
export interface Principal {
  sessionId: string;
  userId: string;
  code: string;
  role: Role;
  village: string;
  nameEn: string;
  nameMr: string;
}
export const SESSION_COOKIE = 'shivar_session';
export const ROLES = 'roles';
export const PUBLIC = 'public';
/** Restrict a route to signed-in users with one of these active roles. Empty = any signed-in user. */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES, roles);
export const Public = () => SetMetadata(PUBLIC, true);
export const Me = createParamDecorator(
  (_: unknown, ctx: ExecutionContext) => ctx.switchToHttp().getRequest().principal as Principal,
);

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private reflector: Reflector,
    private prisma: PrismaService,
  ) {}

  async canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest<Request & { principal?: Principal }>();
    const isPublic = this.reflector.getAllAndOverride<boolean>(PUBLIC, [ctx.getHandler(), ctx.getClass()]);
    const raw = req.cookies?.[SESSION_COOKIE];
    if (raw) {
      const s = await this.prisma.db.session.findUnique({ where: { tokenHash: sha(raw) }, include: { user: true } });
      if (s && !s.revokedAt && s.expiresAt > new Date()) {
        req.principal = {
          sessionId: s.id,
          userId: s.userId,
          code: s.user.code,
          role: s.role as Role,
          village: s.village,
          nameEn: s.user.nameEn,
          nameMr: s.user.nameMr,
        };
        // CSRF: every state change must echo the session's token (BRD API-01)
        if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.headers['x-csrf-token'] !== s.csrf) {
          throw new ApiError(403, 'CSRF');
        }
      }
    }
    if (isPublic) return true;
    if (!req.principal) throw new ApiError(401, 'UNAUTHENTICATED');
    const roles = this.reflector.getAllAndOverride<Role[]>(ROLES, [ctx.getHandler(), ctx.getClass()]);
    if (roles?.length && !roles.includes(req.principal.role)) throw new ApiError(403, 'ROLE_NOT_ALLOWED');
    void NOW;
    return true;
  }
}
