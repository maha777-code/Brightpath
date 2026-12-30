import {
  USD_PLAN_PRICES,
  tokenPlanKeyFor,
  usdChargeCents,
  type CheckoutPlanId,
} from '@brightpath/shared';

const PAID_PLANS = new Set([
  'student_pro',
  'teacher_pro',
  'pro',
  'family_plan',
  'tutor_center_pro',
  'center_pro',
  'school_enterprise',
]);

const CHECKOUT_BY_TOKEN_KEY: Record<string, CheckoutPlanId> = {
  student: 'student-pro',
  parent: 'parent-pro',
  teacher: 'teacher-pro',
  tutor_center: 'tutor-center',
  school: 'school',
  district: 'school-pro',
};

export type OwnerBillingKind = 'paid' | 'trial' | 'unpaid';

export function checkoutPlanIdFor(input: {
  role?: string | null;
  planType?: string | null;
  orgType?: string | null;
  checkoutPlanId?: string | null;
  maxLicenses?: number | null;
}): CheckoutPlanId | null {
  const planId = String(input.checkoutPlanId ?? '');
  if (planId in USD_PLAN_PRICES) return planId as CheckoutPlanId;
  return CHECKOUT_BY_TOKEN_KEY[tokenPlanKeyFor(input)] ?? null;
}

export function ownerBillingKind(input: {
  planType?: string | null;
  subscriptionStatus?: string | null;
  grantKind?: string | null;
  dodoStatus?: string | null;
}): OwnerBillingKind {
  const status = String(input.subscriptionStatus ?? '');
  const planType = String(input.planType ?? '');
  if (
    input.dodoStatus === 'active' ||
    (status === 'active' && PAID_PLANS.has(planType)) ||
    input.grantKind === 'monthly'
  ) {
    return 'paid';
  }
  if (status === 'trialing' || input.grantKind === 'trial') return 'trial';
  return 'unpaid';
}

export function amountPaidCents(input: {
  billingKind: OwnerBillingKind;
  amountCents?: number | null;
  checkoutPlanId?: string | null;
  billingInterval?: string | null;
}): number | null {
  if (input.billingKind !== 'paid') return null;
  if (typeof input.amountCents === 'number' && input.amountCents > 0) return input.amountCents;
  const planId = input.checkoutPlanId;
  if (!planId || !(planId in USD_PLAN_PRICES)) return null;
  const cycle = input.billingInterval === 'yearly' || input.billingInterval === 'annual' ? 'annual' : 'monthly';
  return usdChargeCents(planId as keyof typeof USD_PLAN_PRICES, cycle);
}
