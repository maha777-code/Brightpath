import type { AppRole, PlanType } from './rbac.js';

/** Locked MindVault token catalog. 1 token = 1,000 model tokens. */
export const TRIAL_DAYS = 7;
export const TOKEN_WARN_RATIO = 0.2;
export const MODEL_TOKENS_PER_CREDIT = 1000;

export type TokenPlanKey = 'student' | 'parent' | 'teacher' | 'tutor_center' | 'school' | 'district';

export interface TokenPlanGrant {
  key: TokenPlanKey;
  trialTokens: number;
  monthlyTokens: number;
  /** Null means the shared org pool has no daily trial cap. */
  trialDailyCap: number | null;
  priceUsdMonthly: number;
}

export const TOKEN_PLAN_GRANTS: Record<TokenPlanKey, TokenPlanGrant> = {
  student: { key: 'student', trialTokens: 120, monthlyTokens: 400, trialDailyCap: 25, priceUsdMonthly: 5 },
  parent: { key: 'parent', trialTokens: 150, monthlyTokens: 700, trialDailyCap: 30, priceUsdMonthly: 10 },
  teacher: { key: 'teacher', trialTokens: 250, monthlyTokens: 800, trialDailyCap: 50, priceUsdMonthly: 10 },
  tutor_center: { key: 'tutor_center', trialTokens: 800, monthlyTokens: 6000, trialDailyCap: null, priceUsdMonthly: 79 },
  school: { key: 'school', trialTokens: 2000, monthlyTokens: 25000, trialDailyCap: null, priceUsdMonthly: 249 },
  district: { key: 'district', trialTokens: 4000, monthlyTokens: 60000, trialDailyCap: null, priceUsdMonthly: 499 },
};

export const FIXED_TOKEN_COSTS = {
  song_lyrics: 4,
  song_audio: 20,
  podcast_audio: 15,
  lesson_video: 40,
} as const;

export type FixedTokenJob = keyof typeof FIXED_TOKEN_COSTS;

export const USD_PLAN_PRICES = {
  'student-pro': { monthly: 5, annualMonthly: 5 },
  'parent-pro': { monthly: 10, annualMonthly: 10 },
  'teacher-pro': { monthly: 10, annualMonthly: 10 },
  'tutor-center': { monthly: 79, annualMonthly: 79 },
  'tutor-center-pro': { monthly: 79, annualMonthly: 79 },
  school: { monthly: 249, annualMonthly: 249 },
  'school-pro': { monthly: 499, annualMonthly: 499 },
} as const;

export function usdChargeCents(planId: keyof typeof USD_PLAN_PRICES, cycle: 'monthly' | 'annual'): number {
  const price = USD_PLAN_PRICES[planId];
  return (cycle === 'annual' ? price.annualMonthly * 12 : price.monthly) * 100;
}

export function tokenPlanKeyFor(input: {
  role?: AppRole | string | null;
  planType?: PlanType | string | null;
  orgType?: string | null;
  checkoutPlanId?: string | null;
  maxLicenses?: number | null;
}): TokenPlanKey {
  const planId = String(input.checkoutPlanId ?? '');
  if (planId === 'school-pro') return 'district';
  if (planId === 'school') return 'school';
  if (planId === 'tutor-center' || planId === 'tutor-center-pro') return 'tutor_center';
  if (planId === 'student-pro') return 'student';
  if (planId === 'parent-pro') return 'parent';
  if (planId === 'teacher-pro') return 'teacher';

  const plan = String(input.planType ?? '');
  if (input.orgType === 'tutor_center' || input.role === 'center_admin' || plan === 'tutor_center_pro' || plan === 'center_pro') {
    return 'tutor_center';
  }
  if (input.orgType === 'school' || input.role === 'org_admin' || plan === 'school_enterprise') {
    return (input.maxLicenses ?? 0) >= 100_000 ? 'district' : 'school';
  }
  if (input.role === 'student' || plan.startsWith('student')) return 'student';
  if (input.role === 'parent' || plan === 'parent_free' || plan === 'family_plan') return 'parent';
  return 'teacher';
}

export function tokensForModelUsage(modelTokens: number): number {
  if (!Number.isFinite(modelTokens) || modelTokens <= 0) return 1;
  return Math.max(1, Math.ceil(modelTokens / MODEL_TOKENS_PER_CREDIT));
}

export function fixedTokenCostForPath(path: string): number | null {
  if (path.includes('/songs/generate-lyrics')) return FIXED_TOKEN_COSTS.song_lyrics;
  if (path.includes('/songs/render-audio')) return FIXED_TOKEN_COSTS.song_audio;
  if (path.includes('/podcast') && (path.includes('audio') || path.includes('render'))) return FIXED_TOKEN_COSTS.podcast_audio;
  if (path.includes('/gamified-video') || path.includes('/video/generate') || path.includes('/lesson-video')) {
    return FIXED_TOKEN_COSTS.lesson_video;
  }
  return null;
}
