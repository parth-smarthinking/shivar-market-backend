import { Body, Controller, Get, HttpCode, Patch, Post, Res } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { z } from 'zod';
import { Me, Public, SESSION_COOKIE, type Principal } from '../common/auth.js';
import { ApiError, IDENTITIES, NOW, audit, parse, sha, token } from '../common/core.js';
import { PrismaService } from '../common/prisma.service.js';

const OTP = () => process.env.DEMO_OTP ?? '123456';
const SESSION_MIN = 8 * 60;

@ApiTags('identity')
@Controller()
export class AuthController {
  constructor(private prisma: PrismaService) {}

  @Public()
  @Get('auth/identities')
  @ApiOperation({ summary: 'Demo-only: list the fictional test identities shown on S03' })
  async identities() {
    const users = await this.prisma.db.user.findMany({
      where: { code: { in: [...IDENTITIES] } },
      include: { memberships: true },
      orderBy: { code: 'asc' },
    });
    const order: string[] = [...IDENTITIES];
    return {
      data: users
        .sort((a, b) => order.indexOf(a.code) - order.indexOf(b.code))
        .map((u) => ({
          code: u.code, nameEn: u.nameEn, nameMr: u.nameMr, phoneMasked: u.phoneMasked, color: u.color,
          roles: [...new Set(u.memberships.filter((m) => m.state === 'active').map((m) => m.role))],
          villages: [...new Set(u.memberships.filter((m) => m.state === 'active').map((m) => m.villageCode))],
        })),
    };
  }

  @Public()
  @Post('auth/challenges')
  @ApiOperation({ summary: 'Start phone verification. Never reveals whether an account exists.' })
  async challenge(@Body() body: unknown) {
    const { user, phone } = parse(z.object({ user: z.string().max(8).optional(), phone: z.string().max(20).optional() }), body);
    const u = user
      ? await this.prisma.db.user.findUnique({ where: { code: user.toUpperCase() } })
      : phone ? await this.prisma.db.user.findUnique({ where: { phoneLookup: sha(phone.replace(/\s/g, '')) } }) : null;
    const id = crypto.randomUUID();
    const expiresAt = new Date(Date.now() + 5 * 60000);
    // Always answer the same way; an unknown phone simply cannot verify.
    await this.prisma.db.challenge.create({ data: { id, userId: u?.id ?? 'none', codeHash: sha(id + OTP()), expiresAt } });
    return { data: { challengeId: id, expiresAt, resendAfterSeconds: 30, demoHint: 'Use 123456' } };
  }

  @Public()
  @Post('auth/verify')
  @ApiOperation({ summary: 'Verify the code and issue a session cookie plus CSRF token' })
  async verify(@Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    const { challengeId, code, acceptTerms } = parse(
      z.object({ challengeId: z.string().uuid(), code: z.string().min(4).max(8), acceptTerms: z.boolean() }),
      body,
    );
    const db = this.prisma.db;
    const c = await db.challenge.findUnique({ where: { id: challengeId } });
    if (!c || c.usedAt || c.expiresAt < new Date() || c.attempts >= 5) throw new ApiError(401, 'CHALLENGE_EXPIRED');
    const digits = code.replace(/[०-९]/g, (d) => String('०१२३४५६७८९'.indexOf(d)));
    if (sha(challengeId + digits) !== c.codeHash || c.userId === 'none') {
      await db.challenge.update({ where: { id: c.id }, data: { attempts: { increment: 1 } } });
      throw new ApiError(401, 'WRONG_CODE', { attemptsLeft: Math.max(0, 4 - c.attempts) });
    }
    if (!acceptTerms) throw new ApiError(422, 'TERMS_REQUIRED', { field: 'acceptTerms' });
    await db.challenge.update({ where: { id: c.id }, data: { usedAt: new Date() } });
    const user = await db.user.findUniqueOrThrow({ where: { id: c.userId }, include: { memberships: true } });
    const grant = user.memberships
      .filter((m) => m.state === 'active')
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())[0]; // oldest grant = home role and village
    if (!grant) throw new ApiError(403, 'APPROVAL_PENDING');
    const raw = token();
    const csrf = token();
    const village = grant.villageCode === '*' ? 'PIM' : grant.villageCode;
    await db.session.create({
      data: { tokenHash: sha(raw), csrf, userId: user.id, role: grant.role, village, expiresAt: new Date(Date.now() + SESSION_MIN * 60000) },
    });
    await audit(db, user.code, 'session.start', user.code, village, null, `Signed in as ${grant.role}`);
    res.cookie(SESSION_COOKIE, raw, { httpOnly: true, sameSite: 'lax', path: '/', maxAge: SESSION_MIN * 60000 });
    return { data: await this.profile(user.id, grant.role, village, csrf) };
  }

  @Get('me')
  async me(@Me() p: Principal) {
    const s = await this.prisma.db.session.findUniqueOrThrow({ where: { id: p.sessionId } });
    return { data: await this.profile(p.userId, p.role, p.village, s.csrf) };
  }

  @Patch('me')
  @ApiOperation({ summary: 'Switch active village or role among existing grants. Never grants roles.' })
  async patchMe(@Me() p: Principal, @Body() body: unknown) {
    const { village, role, locale } = parse(
      z.object({ village: z.string().optional(), role: z.enum(['farmer', 'buyer', 'gp', 'admin']).optional(), locale: z.enum(['mr-IN', 'en-IN']).optional() }),
      body,
    );
    const db = this.prisma.db;
    const grants = await db.membership.findMany({ where: { userId: p.userId, state: 'active' } });
    const nr = role ?? p.role;
    const nv = village ?? p.village;
    const ok = grants.some((g) => g.role === nr && (g.villageCode === nv || g.villageCode === '*'));
    if (!ok) throw new ApiError(403, 'NO_GRANT');
    const s = await db.session.update({ where: { id: p.sessionId }, data: { role: nr, village: nv } });
    if (locale) await db.user.update({ where: { id: p.userId }, data: { locale } });
    return { data: await this.profile(p.userId, nr, nv, s.csrf) };
  }

  @Patch('me/consents')
  @ApiOperation({ summary: 'Give or withdraw the privacy notice and assisted-use consents' })
  async consents(@Me() p: Principal, @Body() body: unknown) {
    const b = parse(z.object({ purpose: z.enum(['notice', 'assist']), granted: z.boolean() }), body);
    await this.prisma.db.user.update({ where: { id: p.userId }, data: b.purpose === 'notice' ? { privacyNotice: b.granted } : { allowAssist: b.granted } });
    await audit(this.prisma.db, p.code, 'consent.change', b.purpose, p.village, null, `Consent ${b.purpose} ${b.granted ? 'granted' : 'withdrawn'}`);
    return { data: b };
  }

  @Post('auth/logout')
  @HttpCode(204)
  async logout(@Me() p: Principal, @Res({ passthrough: true }) res: Response) {
    await this.prisma.db.session.update({ where: { id: p.sessionId }, data: { revokedAt: new Date() } });
    await this.prisma.db.consent.updateMany({ where: { actorId: p.userId, usedAt: null }, data: { usedAt: new Date() } });
    await audit(this.prisma.db, p.code, 'session.end', p.code, p.village, null, 'Signed out');
    res.clearCookie(SESSION_COOKIE, { path: '/' });
  }

  private async profile(userId: string, role: string, village: string, csrf: string) {
    const u = await this.prisma.db.user.findUniqueOrThrow({ where: { id: userId }, include: { memberships: true } });
    return {
      user: { code: u.code, nameEn: u.nameEn, nameMr: u.nameMr, phoneMasked: u.phoneMasked, locale: u.locale, color: u.color },
      role, village, csrf,
      grants: u.memberships.filter((m) => m.state === 'active').map((m) => ({ role: m.role, village: m.villageCode })),
      clock: NOW().toISOString(),
    };
  }
}
