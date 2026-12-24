import {
  TOKEN_PLAN_GRANTS,
  TOKEN_WARN_RATIO,
  TRIAL_DAYS,
  fixedTokenCostForPath,
  isPlatformOwner,
  tokenPlanKeyFor,
  tokensForModelUsage,
  type TokenPlanKey,
} from '@brightpath/shared';
import { prisma } from './prisma.js';
import { currentModelTokens } from './usageMeter.js';

const PAID_PLANS = new Set(['student_pro', 'teacher_pro', 'pro', 'family_plan', 'tutor_center_pro', 'center_pro', 'school_enterprise']);

export interface TokenBalanceView {
  balance: number;
  grantAmount: number;
  grantKind: 'trial' | 'monthly';
  planKey: TokenPlanKey;
  trialEndsAt: string | null;
  periodEndsAt: string | null;
  dailyCap: number | null;
  dailyUsed: number;
  warn: boolean;
  exhausted: boolean;
}

function dayKey(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 86_400_000);
}

function isPaid(planType: string | null | undefined, status: string | null | undefined): boolean {
  return status === 'active' && PAID_PLANS.has(String(planType ?? ''));
}

async function loadOwner(platformUserId: string) {
  const user = await prisma.platformUser.findUnique({
    where: { id: platformUserId },
    include: { organization: true },
  });
  if (!user) return null;
  return user;
}

function planKeyForUser(user: NonNullable<Awaited<ReturnType<typeof loadOwner>>>, checkoutPlanId?: string | null): TokenPlanKey {
  return tokenPlanKeyFor({
    role: user.role,
    planType: user.organization?.planType ?? user.planType,
    orgType: user.organization?.type,
    checkoutPlanId,
    maxLicenses: user.organization?.maxLicenses,
  });
}

async function writeGrant(walletId: string, input: {
  planKey: TokenPlanKey;
  grantKind: 'trial' | 'monthly';
  grantAmount: number;
  trialEndsAt: Date | null;
  periodEndsAt: Date | null;
  reason: string;
}) {
  return prisma.$transaction(async (tx) => {
    const wallet = await tx.tokenWallet.update({
      where: { id: walletId },
      data: {
        planKey: input.planKey,
        grantKind: input.grantKind,
        grantAmount: input.grantAmount,
        balance: input.grantAmount,
        trialEndsAt: input.trialEndsAt,
        periodEndsAt: input.periodEndsAt,
        dailyUsed: 0,
        dailyKey: dayKey(),
      },
    });
    await tx.tokenLedger.create({
      data: {
        walletId,
        delta: input.grantAmount,
        balanceAfter: input.grantAmount,
        reason: input.reason,
      },
    });
    return wallet;
  });
}

export async function ensureTokenWallet(platformUserId: string, checkoutPlanId?: string | null) {
  const user = await loadOwner(platformUserId);
  if (!user) return null;

  const organizationId = user.organizationId;
  const existing = organizationId
    ? await prisma.tokenWallet.findUnique({ where: { organizationId } })
    : await prisma.tokenWallet.findUnique({ where: { platformUserId } });

  const planKey = planKeyForUser(user, checkoutPlanId);
  const grant = TOKEN_PLAN_GRANTS[planKey];
  const paid = isPaid(user.organization?.planType ?? user.planType, user.organization?.subscriptionStatus ?? user.subscriptionStatus);

  if (!existing) {
    const now = new Date();
    try {
      const created = await prisma.tokenWallet.create({
        data: organizationId
          ? {
              organizationId,
              planKey,
              grantKind: paid ? 'monthly' : 'trial',
              grantAmount: paid ? grant.monthlyTokens : grant.trialTokens,
              balance: paid ? grant.monthlyTokens : grant.trialTokens,
              trialEndsAt: paid ? null : addDays(now, TRIAL_DAYS),
              periodEndsAt: paid ? addDays(now, 30) : addDays(now, TRIAL_DAYS),
              dailyKey: dayKey(now),
            }
          : {
              platformUserId,
              planKey,
              grantKind: paid ? 'monthly' : 'trial',
              grantAmount: paid ? grant.monthlyTokens : grant.trialTokens,
              balance: paid ? grant.monthlyTokens : grant.trialTokens,
              trialEndsAt: paid ? null : addDays(now, TRIAL_DAYS),
              periodEndsAt: paid ? addDays(now, 30) : addDays(now, TRIAL_DAYS),
              dailyKey: dayKey(now),
            },
      });
      await prisma.tokenLedger.create({
        data: {
          walletId: created.id,
          delta: created.balance,
          balanceAfter: created.balance,
          reason: paid ? 'monthly_grant' : 'trial_grant',
        },
      });
      if (!paid) {
        await markTrialing(user.id, organizationId);
      }
      return created;
    } catch (err) {
      const raced = organizationId
        ? await prisma.tokenWallet.findUnique({ where: { organizationId } })
        : await prisma.tokenWallet.findUnique({ where: { platformUserId } });
      if (raced) return raced;
      throw err;
    }
  }

  if (existing.grantKind === 'trial' && existing.trialEndsAt && existing.trialEndsAt.getTime() <= Date.now() && !paid) {
    if (existing.balance !== 0) {
      await prisma.tokenWallet.update({
        where: { id: existing.id },
        data: { balance: 0 },
      });
      await prisma.tokenLedger.create({
        data: {
          walletId: existing.id,
          delta: -existing.balance,
          balanceAfter: 0,
          reason: 'trial_expired',
        },
      });
    }
    return { ...existing, balance: 0 };
  }

  if (paid && existing.grantKind !== 'monthly') {
    return writeGrant(existing.id, {
      planKey,
      grantKind: 'monthly',
      grantAmount: grant.monthlyTokens,
      trialEndsAt: null,
      periodEndsAt: addDays(new Date(), 30),
      reason: 'monthly_grant',
    });
  }

  if (paid && existing.periodEndsAt && existing.periodEndsAt.getTime() <= Date.now()) {
    return writeGrant(existing.id, {
      planKey,
      grantKind: 'monthly',
      grantAmount: grant.monthlyTokens,
      trialEndsAt: null,
      periodEndsAt: addDays(new Date(), 30),
      reason: 'monthly_renewal',
    });
  }

  const today = dayKey();
  if (existing.dailyKey !== today) {
    return prisma.tokenWallet.update({
      where: { id: existing.id },
      data: { dailyUsed: 0, dailyKey: today },
    });
  }

  return existing;
}

async function markTrialing(userId: string, organizationId: string | null) {
  await prisma.platformUser.update({
    where: { id: userId },
    data: { subscriptionStatus: 'trialing' },
  });
  if (organizationId) {
    await prisma.organization.update({
      where: { id: organizationId },
      data: { subscriptionStatus: 'trialing' },
    });
  }
}

export async function startTrialForUser(platformUserId: string) {
  return ensureTokenWallet(platformUserId);
}

export async function replaceWithMonthlyAllowance(platformUserId: string, checkoutPlanId?: string | null) {
  const wallet = await ensureTokenWallet(platformUserId, checkoutPlanId);
  if (!wallet) return null;
  const user = await loadOwner(platformUserId);
  if (!user) return wallet;
  const planKey = planKeyForUser(user, checkoutPlanId);
  const grant = TOKEN_PLAN_GRANTS[planKey];
  return writeGrant(wallet.id, {
    planKey,
    grantKind: 'monthly',
    grantAmount: grant.monthlyTokens,
    trialEndsAt: null,
    periodEndsAt: addDays(new Date(), 30),
    reason: 'monthly_grant',
  });
}

export async function readTokenBalance(platformUserId: string): Promise<TokenBalanceView | null> {
  const wallet = await ensureTokenWallet(platformUserId);
  if (!wallet) return null;
  const grant = TOKEN_PLAN_GRANTS[wallet.planKey as TokenPlanKey] ?? TOKEN_PLAN_GRANTS.teacher;
  const dailyCap = wallet.grantKind === 'trial' ? grant.trialDailyCap : null;
  return {
    balance: wallet.balance,
    grantAmount: wallet.grantAmount,
    grantKind: wallet.grantKind === 'monthly' ? 'monthly' : 'trial',
    planKey: (wallet.planKey as TokenPlanKey) ?? 'teacher',
    trialEndsAt: wallet.trialEndsAt?.toISOString() ?? null,
    periodEndsAt: wallet.periodEndsAt?.toISOString() ?? null,
    dailyCap,
    dailyUsed: wallet.dailyUsed,
    warn: wallet.grantAmount > 0 && wallet.balance / wallet.grantAmount <= TOKEN_WARN_RATIO,
    exhausted: wallet.balance <= 0,
  };
}

export async function assertCanStartAiJob(platformUserId: string, path: string, role?: string | null, email?: string | null) {
  if (isPlatformOwner(role, email)) return { ok: true as const };
  const view = await readTokenBalance(platformUserId);
  if (!view) return { ok: false as const, status: 401, error: 'Sign in to use MindVault AI.', code: 'AUTH_REQUIRED' };
  if (view.exhausted) {
    return {
      ok: false as const,
      status: 402,
      error: 'Your MindVault tokens are used up. Choose a plan to continue.',
      code: 'TOKENS_EXHAUSTED',
    };
  }
  const fixed = fixedTokenCostForPath(path);
  if (fixed && view.balance < fixed) {
    return {
      ok: false as const,
      status: 402,
      error: `This job needs ${fixed} tokens and you have ${view.balance} left. Choose a plan to continue.`,
      code: 'TOKENS_EXHAUSTED',
    };
  }
  if (view.dailyCap != null && view.dailyUsed >= view.dailyCap) {
    return {
      ok: false as const,
      status: 429,
      error: `Today's trial limit of ${view.dailyCap} tokens is used. Try again tomorrow or choose a plan.`,
      code: 'TRIAL_DAILY_CAP',
    };
  }
  return { ok: true as const, view };
}

export async function settleAiJob(platformUserId: string, path: string, jobKey: string, role?: string | null, email?: string | null) {
  if (isPlatformOwner(role, email)) return null;
  const wallet = await ensureTokenWallet(platformUserId);
  if (!wallet) return null;

  const existing = await prisma.tokenLedger.findUnique({ where: { jobKey } });
  if (existing) return existing;

  const fixed = fixedTokenCostForPath(path);
  const cost = fixed ?? tokensForModelUsage(currentModelTokens());
  const nextBalance = Math.max(0, wallet.balance - cost);
  const today = dayKey();
  const dailyUsed = (wallet.dailyKey === today ? wallet.dailyUsed : 0) + cost;

  return prisma.$transaction(async (tx) => {
    const updated = await tx.tokenWallet.update({
      where: { id: wallet.id },
      data: { balance: nextBalance, dailyUsed, dailyKey: today },
    });
    return tx.tokenLedger.create({
      data: {
        walletId: wallet.id,
        delta: -Math.min(cost, wallet.balance),
        balanceAfter: updated.balance,
        reason: fixed ? `fixed:${path}` : 'model_usage',
        jobKey,
      },
    });
  });
}
