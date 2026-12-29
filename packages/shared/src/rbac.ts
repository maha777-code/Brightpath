/** Multi-tenant RBAC, plans, and feature gating */

import type { AiToolPlan } from './teacherTools.js';

export type AppRole = 'org_admin' | 'center_admin' | 'teacher' | 'parent' | 'student';

/** Signup segments (same as AppRole for new accounts). */
export type SignupRole = AppRole;

/** Legacy JWT roles still accepted for older sessions. */
export type LegacyUserRole = 'parent' | 'student' | 'teacher';

export type UserRole = AppRole | LegacyUserRole;

export type OrgType = 'school' | 'tutor_center';

export type PlanType =
  | 'free'
  | 'teacher_free'
  | 'teacher_pro'
  | 'tutor_center_pro'
  | 'school_enterprise'
  | 'family_plan'
  | 'parent_free'
  | 'student_free'
  | 'student_pro';

export type FeatureName =
  | 'pdf_upload'
  | 'rag_indexing'
  | 'doubt_override'
  | 'video_explainers'
  | 'gamified_activities'
  | 'bulk_csv'
  | 'custom_branding'
  | 'unlimited_ai_doubts'
  | 'multi_tutor'
  | 'school_analytics';

export const DEFAULT_PLAN_FOR_ROLE: Record<AppRole, PlanType> = {
  org_admin: 'school_enterprise',
  center_admin: 'tutor_center_pro',
  teacher: 'teacher_free',
  parent: 'parent_free',
  student: 'student_free',
};

export const HOME_PATH_FOR_ROLE: Record<AppRole, string> = {
  org_admin: '/home',
  center_admin: '/home',
  teacher: '/home',
  parent: '/home',
  student: '/student/dashboard',
};

export function homePathForRole(role: string | null | undefined): string {
  if (role === 'org_admin') return HOME_PATH_FOR_ROLE.org_admin;
  if (role === 'center_admin') return HOME_PATH_FOR_ROLE.center_admin;
  if (role === 'teacher') return HOME_PATH_FOR_ROLE.teacher;
  if (role === 'parent') return HOME_PATH_FOR_ROLE.parent;
  if (role === 'student') return HOME_PATH_FOR_ROLE.student;
  return '/login';
}

export function isAppRole(role: string | null | undefined): role is AppRole {
  return (
    role === 'org_admin' ||
    role === 'center_admin' ||
    role === 'teacher' ||
    role === 'parent' ||
    role === 'student'
  );
}

/** Normalize legacy JWT roles onto AppRole. */
export function toAppRole(role: string | null | undefined): AppRole | null {
  if (isAppRole(role)) return role;
  return null;
}

export interface FeatureLimits {
  pdfUploadMb: number;
  pdfUploadCount: number | null; // null = unlimited
  aiDoubtsPerDay: number | null; // null = unlimited
  features: FeatureName[];
}

const TEACHER_FREE_FEATURES: FeatureName[] = ['pdf_upload'];
const TEACHER_PRO_FEATURES: FeatureName[] = [
  'pdf_upload',
  'rag_indexing',
  'doubt_override',
  'video_explainers',
  'gamified_activities',
];
const ORG_FEATURES: FeatureName[] = [
  ...TEACHER_PRO_FEATURES,
  'bulk_csv',
  'custom_branding',
  'multi_tutor',
  'school_analytics',
  'unlimited_ai_doubts',
];
const STUDENT_FREE_FEATURES: FeatureName[] = ['pdf_upload'];
const STUDENT_PRO_FEATURES: FeatureName[] = [
  'video_explainers',
  'gamified_activities',
  'unlimited_ai_doubts',
];
const PARENT_FEATURES: FeatureName[] = ['video_explainers'];

export const PLAN_LIMITS: Record<PlanType, FeatureLimits> = {
  free: { pdfUploadMb: 20, pdfUploadCount: 1, aiDoubtsPerDay: 5, features: TEACHER_FREE_FEATURES },
  teacher_free: {
    pdfUploadMb: 20,
    pdfUploadCount: 1,
    aiDoubtsPerDay: 5,
    features: TEACHER_FREE_FEATURES,
  },
  teacher_pro: {
    pdfUploadMb: 80,
    pdfUploadCount: null,
    aiDoubtsPerDay: null,
    features: TEACHER_PRO_FEATURES,
  },
  tutor_center_pro: {
    pdfUploadMb: 80,
    pdfUploadCount: null,
    aiDoubtsPerDay: null,
    features: [...TEACHER_PRO_FEATURES, 'multi_tutor', 'bulk_csv', 'custom_branding'],
  },
  school_enterprise: {
    pdfUploadMb: 80,
    pdfUploadCount: null,
    aiDoubtsPerDay: null,
    features: ORG_FEATURES,
  },
  family_plan: {
    pdfUploadMb: 20,
    pdfUploadCount: 0,
    aiDoubtsPerDay: null,
    features: [...PARENT_FEATURES, 'unlimited_ai_doubts', 'video_explainers', 'gamified_activities'],
  },
  parent_free: {
    pdfUploadMb: 20,
    pdfUploadCount: 0,
    aiDoubtsPerDay: 5,
    features: PARENT_FEATURES,
  },
  student_free: {
    pdfUploadMb: 20,
    pdfUploadCount: 0,
    aiDoubtsPerDay: 5,
    features: STUDENT_FREE_FEATURES,
  },
  student_pro: {
    pdfUploadMb: 20,
    pdfUploadCount: 0,
    aiDoubtsPerDay: null,
    features: STUDENT_PRO_FEATURES,
  },
};

/** During the 7-day trial, accounts use the single paid package for their category. */
export function planTypeForAccess(
  planType: PlanType | string | null | undefined,
  subscriptionStatus?: string | null,
): PlanType | string {
  if (subscriptionStatus !== 'trialing') return planType ?? 'free';
  switch (planType) {
    case 'student_free':
    case 'student_pro':
      return 'student_pro';
    case 'parent_free':
    case 'family_plan':
      return 'family_plan';
    case 'free':
    case 'teacher_free':
    case 'teacher_pro':
    case 'pro':
      return 'teacher_pro';
    case 'center_pro':
    case 'tutor_center_pro':
      return 'tutor_center_pro';
    case 'school_enterprise':
      return 'school_enterprise';
    default:
      return planType ?? 'free';
  }
}

export function getPlanLimits(
  planType: PlanType | string | null | undefined,
  subscriptionStatus?: string | null,
): FeatureLimits {
  const effective = planTypeForAccess(planType, subscriptionStatus);
  if (effective && effective in PLAN_LIMITS) return PLAN_LIMITS[effective as PlanType];
  return PLAN_LIMITS.free;
}

const PRO_PLANS = new Set<string>([
  'teacher_pro',
  'student_pro',
  'tutor_center_pro',
  'school_enterprise',
  'family_plan',
]);

export function isOwnerAccess(role: string | null | undefined): boolean {
  return role === 'org_admin' || role === 'owner' || role === 'super_admin';
}

/** Primary platform owner inbox (MindVault founder). */
export const PLATFORM_OWNER_EMAIL = 'founder@mindvault.academy';

/** Emails that get full platform-owner access (every AI tool, owner overview). */
export const PLATFORM_OWNER_EMAILS = new Set([
  'founder@mindvault.academy',
  'owner@mindvault.academy',
]);

export function isPlatformOwner(role?: string | null, email?: string | null): boolean {
  const normalized = role?.trim().toUpperCase().replace(/-/g, '_');
  if (normalized === 'OWNER' || normalized === 'SUPER_ADMIN') return true;
  return Boolean(email && PLATFORM_OWNER_EMAILS.has(email.trim().toLowerCase()));
}

/** Subscription gate for the AI tools library. The platform owner bypasses plan locks. */
export function hasAiToolAccess(input: {
  role?: string | null;
  email?: string | null;
  planType?: string | null;
  subscriptionStatus?: string | null;
  requiredPlan: AiToolPlan;
}): boolean {
  if (isPlatformOwner(input.role, input.email)) return true;
  if (input.requiredPlan === 'free') return true;
  const plan = planTypeForAccess(input.planType, input.subscriptionStatus);
  const center =
    plan === 'tutor_center_pro' ||
    plan === 'school_enterprise' ||
    plan === 'academy' ||
    input.role === 'center_admin' ||
    input.role === 'academy';
  if (input.requiredPlan === 'pro') return PRO_PLANS.has(plan) || center;
  return center;
}

export function hasFeatureAccess(
  planType: PlanType | string | null | undefined,
  feature: FeatureName,
  subscriptionStatus?: string | null,
): boolean {
  return getPlanLimits(planType, subscriptionStatus).features.includes(feature);
}

export function maxPdfBytes(
  planType: PlanType | string | null | undefined,
  subscriptionStatus?: string | null,
): number {
  return getPlanLimits(planType, subscriptionStatus).pdfUploadMb * 1024 * 1024;
}

export function maxPdfCount(
  planType: PlanType | string | null | undefined,
  subscriptionStatus?: string | null,
): number | null {
  return getPlanLimits(planType, subscriptionStatus).pdfUploadCount;
}

export interface PlatformUserPublic {
  id: string;
  email: string;
  name: string | null;
  role: AppRole;
  planType: PlanType;
  organizationId: string | null;
  teacherId: string | null;
  parentProfileId: string | null;
  parentLinkCode: string | null;
  createdAt: string;
  subscriptionStatus?: 'active' | 'past_due' | 'canceled' | 'trialing' | 'inactive';
}

export interface OrganizationPublic {
  id: string;
  name: string;
  type: OrgType;
  logoUrl: string | null;
  planType: PlanType;
  maxLicenses: number;
  adminUserId: string | null;
  subscriptionStatus?: 'active' | 'past_due' | 'canceled' | 'trialing' | 'inactive';
  primaryColor?: string;
  primaryHoverColor?: string;
  accentColor?: string;
  billingInterval?: string | null;
}

export const STRIPE_PLAN_PRICES: Record<
  string,
  { monthlyEnv: string; yearlyEnv: string; label: string }
> = {
  teacher_pro: {
    monthlyEnv: 'STRIPE_PRICE_TEACHER_PRO_MONTHLY',
    yearlyEnv: 'STRIPE_PRICE_TEACHER_PRO_YEARLY',
    label: 'Teacher',
  },
  tutor_center_pro: {
    monthlyEnv: 'STRIPE_PRICE_CENTER_PRO_MONTHLY',
    yearlyEnv: 'STRIPE_PRICE_CENTER_PRO_YEARLY',
    label: 'Tutor Center',
  },
  family_plan: {
    monthlyEnv: 'STRIPE_PRICE_FAMILY_MONTHLY',
    yearlyEnv: 'STRIPE_PRICE_FAMILY_YEARLY',
    label: 'Family Plan',
  },
  school_enterprise: {
    monthlyEnv: 'STRIPE_PRICE_SCHOOL_MONTHLY',
    yearlyEnv: 'STRIPE_PRICE_SCHOOL_YEARLY',
    label: 'School Enterprise',
  },
};

export function isSubscriptionActive(
  status: string | null | undefined,
): boolean {
  return status === 'active' || status === 'trialing' || !status;
}

export interface ClassBatchPublic {
  id: string;
  name: string;
  inviteCode: string;
  teacherId: string;
  organizationId: string | null;
}
