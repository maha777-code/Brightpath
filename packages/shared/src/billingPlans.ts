import type { AppRole, PlanType } from './rbac.js';
import { USD_PLAN_PRICES, usdChargeCents } from './tokenBilling.js';

export type BillingCurrency = 'USD';

/** Checkout is USD only. */
export const CHECKOUT_CURRENCIES = ['USD'] as const;
export type CheckoutCurrency = (typeof CHECKOUT_CURRENCIES)[number];

export function productCurrencyFor(_currency: CheckoutCurrency): BillingCurrency {
  return 'USD';
}
export type BillingCycle = 'monthly' | 'annual';

export const CHECKOUT_PLAN_IDS = [
  'student-pro',
  'teacher-pro',
  'parent-pro',
  'tutor-center',
  'tutor-center-pro',
  'school',
  'school-pro',
] as const;

export type CheckoutPlanId = (typeof CHECKOUT_PLAN_IDS)[number];

export interface CheckoutPlan {
  id: CheckoutPlanId;
  title: string;
  /** Plan type granted once Dodo reports the subscription as active. */
  planType: PlanType;
  /** Account roles allowed to buy this plan. */
  roles: AppRole[];
  /** Organization plans are billed to the admin's school or center. */
  scope: 'user' | 'organization';
  /**
   * Minimum seats on activation; null means unlimited (stored as 100,000). The org keeps the larger of this and
   * its signup allotment (200 for schools, 50 for academies), so the advertised limits are 200 and 50.
   * Seats count every account in the org, plus pending invites. Only used for organization plans.
   */
  seats?: number | null;
}

export const CHECKOUT_PLANS: Record<CheckoutPlanId, CheckoutPlan> = {
  'student-pro': { id: 'student-pro', title: 'Student Pro', planType: 'student_pro', roles: ['student'], scope: 'user' },
  'teacher-pro': { id: 'teacher-pro', title: 'Teacher Pro', planType: 'teacher_pro', roles: ['teacher'], scope: 'user' },
  'parent-pro': { id: 'parent-pro', title: 'Parent Pro', planType: 'family_plan', roles: ['parent'], scope: 'user' },
  'tutor-center': {
    id: 'tutor-center',
    title: 'Tutor Center',
    planType: 'tutor_center_pro',
    roles: ['center_admin'],
    scope: 'organization',
    seats: 50,
  },
  'tutor-center-pro': {
    id: 'tutor-center-pro',
    title: 'Tutor Center',
    planType: 'tutor_center_pro',
    roles: ['center_admin'],
    scope: 'organization',
    seats: 50,
  },
  school: {
    id: 'school',
    title: 'School Campus',
    planType: 'school_enterprise',
    roles: ['org_admin'],
    scope: 'organization',
    seats: 200,
  },
  'school-pro': {
    id: 'school-pro',
    title: 'District / Large Campus',
    planType: 'school_enterprise',
    roles: ['org_admin'],
    scope: 'organization',
    seats: null,
  },
};

export { USD_PLAN_PRICES, usdChargeCents };

/** Server env var holding the Dodo product id, e.g. DODO_PRODUCT_TEACHER_PRO_USD_ANNUAL. */
export function dodoProductEnvKey(planId: CheckoutPlanId, currency: BillingCurrency, cycle: BillingCycle): string {
  return `DODO_PRODUCT_${planId.toUpperCase().replace(/-/g, '_')}_${currency}_${cycle.toUpperCase()}`;
}

export function isCheckoutPlanId(value: unknown): value is CheckoutPlanId {
  return typeof value === 'string' && (CHECKOUT_PLAN_IDS as readonly string[]).includes(value);
}
