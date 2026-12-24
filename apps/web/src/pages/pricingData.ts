import {
  FREE_SONGS_PER_WEEK,
  PLUS_SONGS_PER_WEEK,
  TEACHER_TOOLS_CATALOG,
} from '../../../../packages/shared/src/teacherTools';

/** Classroom only opens for school and academy admins (toolsRegistry allowedRoles and the API both check). */
const ORG_ADMIN_TOOL_IDS = new Set(['classroom']);

export const AI_TOOL_COUNT = TEACHER_TOOLS_CATALOG.length;

/** Tools a Teacher, Student or Parent Basic account can open. */
export const FREE_TOOL_COUNT = TEACHER_TOOLS_CATALOG.filter(
  (tool) => tool.requiredPlan === 'free' && !ORG_ADMIN_TOOL_IDS.has(tool.id),
).length;

const TEACHER_PRO_TOOL_COUNT = TEACHER_TOOLS_CATALOG.filter(
  (tool) => tool.requiredPlan !== 'center_pro' && !ORG_ADMIN_TOOL_IDS.has(tool.id),
).length;

export function songsPerWeek(count: number): string {
  return `${count} educational song${count === 1 ? '' : 's'} per week`;
}

export interface PlanPrice {
  monthly: number | string;
  annualMonthly: number | string;
}

export interface PricingPlan {
  id: string;
  badge: string;
  title: string;
  roleCategory: 'Students' | 'Teachers' | 'Tutor Centers' | 'Schools' | 'Parents' | 'Enterprise';
  isPro?: boolean;
  priceUSD: PlanPrice;
  description: string;
  buttonText: string;
  buttonVariant: 'cyan' | 'purple' | 'emerald' | 'amber' | 'slate';
  href: string;
  features: string[];
}

export type PriceCurrency = 'USD';

export const PRICE_CURRENCIES: PriceCurrency[] = ['USD'];

/** Shown in prerendered HTML and before the visitor's currency is known; crawlers see one stable currency. */
export const DEFAULT_CURRENCY: PriceCurrency = 'USD';

export function planPrice(plan: PricingPlan, _currency: PriceCurrency = 'USD'): PlanPrice {
  return plan.priceUSD;
}

/** Yearly total for annual billing: twelve times the per-month annual price, which is what checkout charges. */
export function planYearlyTotal(plan: PricingPlan, currency: PriceCurrency): number | string {
  const base = planPrice(plan, currency).annualMonthly;
  if (typeof base === 'string') return base;
  return Math.round(base * 12 * 100) / 100;
}

export function formatMoney(value: number, _currency: PriceCurrency = 'USD'): string {
  const digits = Number.isInteger(value) ? 0 : 2;
  return `$${value.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
}

/** "Free", "Custom", or a formatted amount. */
export function formatPlanAmount(value: number | string, currency: PriceCurrency): string {
  if (typeof value === 'string') return value;
  return value === 0 ? 'Free' : formatMoney(value, currency);
}

/** USD price for copy every visitor sees, e.g. "$10". */
export function formatAllCurrencies(plan: PricingPlan, period: keyof PlanPrice): string {
  return formatPlanAmount(plan.priceUSD[period], 'USD');
}

export const PRICING_FILTERS = ['All Plans', 'Students', 'Teachers', 'Tutor Centers', 'Schools', 'Parents'] as const;

export const PRICING_PLANS: PricingPlan[] = [
  {
    id: 'student-free',
    badge: 'STUDENT',
    title: 'Student Basic',
    roleCategory: 'Students',
    priceUSD: { monthly: 0, annualMonthly: 0 },
    description: '7-day free trial with 120 MindVault tokens for study help, quizzes, and homework.',
    buttonText: 'Start 7-day trial',
    buttonVariant: 'cyan',
    href: '/register',
    features: [
      'Sharada chatbot (Basic tier)',
      'Quizzes & Homework helper',
      `${FREE_TOOL_COUNT} AI tools`,
      'Standard response speed',
    ],
  },
  {
    id: 'student-pro',
    badge: 'STUDENT PRO',
    title: 'Student Pro',
    roleCategory: 'Students',
    isPro: true,
    priceUSD: { monthly: 5, annualMonthly: 5 },
    description: 'Study assistance with 400 MindVault tokens each month after a 7-day trial.',
    buttonText: 'Upgrade Student Pro',
    buttonVariant: 'cyan',
    href: '/register',
    features: [
      '400 MindVault tokens each month',
      'Sharada AI tutor chats within the monthly token grant',
      'Full study history & PDF export',
      'Priority AI speed',
    ],
  },
  {
    id: 'teacher-free',
    badge: 'TEACHER',
    title: 'Teacher Basic',
    roleCategory: 'Teachers',
    priceUSD: { monthly: 0, annualMonthly: 0 },
    description: '7-day free trial with 250 MindVault tokens for lesson plans, quizzes, and worksheets.',
    buttonText: 'Start 7-day trial',
    buttonVariant: 'purple',
    href: '/register',
    features: [
      `${FREE_TOOL_COUNT} AI teacher tools (all except Curriculum & Textbook Studio and Classroom)`,
      'Lesson plans, quizzes, worksheets & slides',
      songsPerWeek(FREE_SONGS_PER_WEEK),
      'Sharada assistant (Standard speed)',
      'No training on your or your students’ data',
    ],
  },
  {
    id: 'teacher-pro',
    badge: 'TEACHER PRO',
    title: 'Teacher Pro',
    roleCategory: 'Teachers',
    isPro: true,
    priceUSD: { monthly: 10, annualMonthly: 10 },
    description: 'The full educator toolkit with 800 MindVault tokens each month.',
    buttonText: 'Upgrade Teacher Pro',
    buttonVariant: 'purple',
    href: '/register',
    features: [
      '800 MindVault tokens each month for lesson plans, quizzes, and other AI jobs',
      `${TEACHER_PRO_TOOL_COUNT} AI tools, including Curriculum & Textbook Studio`,
      'Textbook & syllabus PDFs up to 80 MB',
      songsPerWeek(PLUS_SONGS_PER_WEEK),
      'Class writing feedback & rubric generator',
      'Print-ready PDF export',
    ],
  },
  {
    id: 'parent-free',
    badge: 'PARENT',
    title: 'Parent Basic',
    roleCategory: 'Parents',
    priceUSD: { monthly: 0, annualMonthly: 0 },
    description: '7-day free trial with 150 MindVault tokens for progress checks and practice sets.',
    buttonText: 'Start 7-day trial',
    buttonVariant: 'amber',
    href: '/register',
    features: [
      'Basic child progress overview',
      `${FREE_TOOL_COUNT} AI tools, including the quiz generator`,
      'Sharada parent assistant',
      'Safe learning environment',
    ],
  },
  {
    id: 'parent-pro',
    badge: 'PARENT PRO',
    title: 'Parent Pro',
    roleCategory: 'Parents',
    isPro: true,
    priceUSD: { monthly: 10, annualMonthly: 10 },
    description: 'Family study tools with 700 MindVault tokens each month.',
    buttonText: 'Upgrade Parent Pro',
    buttonVariant: 'amber',
    href: '/register',
    features: [
      'Multi-child activity tracking',
      '700 MindVault tokens each month',
      'Weekly weakness & improvement reports',
      'Custom tutor prompts & study plans',
      'Priority support',
    ],
  },
  {
    id: 'tutor-center',
    badge: 'TUTOR CENTER',
    title: 'Tutor Center',
    roleCategory: 'Tutor Centers',
    priceUSD: { monthly: 79, annualMonthly: 79 },
    description: 'Built for coaching institutes and learning centers with multiple instructors.',
    buttonText: 'Launch Academy Plan',
    buttonVariant: 'emerald',
    href: '/register',
    features: [
      '7-day trial with 800 shared tokens',
      '6,000 MindVault tokens each month',
      'Up to 50 tutor and student accounts',
      'Centralized student analytics',
      'Batch quiz & test generation',
      'Custom center branding on exported sheets',
      `All ${AI_TOOL_COUNT} AI tools, with Classroom on the academy admin account`,
    ],
  },
  {
    id: 'school',
    badge: 'SCHOOL',
    title: 'School Campus',
    roleCategory: 'Schools',
    priceUSD: { monthly: 249, annualMonthly: 249 },
    description: 'Complete campus deployment with admin controls and role-based privacy for every user.',
    buttonText: 'Deploy to School',
    buttonVariant: 'cyan',
    href: '/contact',
    features: [
      '7-day trial with 2,000 shared tokens',
      '25,000 MindVault tokens each month',
      'Up to 200 teacher and student accounts',
      'Admin dashboard & analytics',
      'Class and parent invite codes',
      'No training on student data',
      'Dedicated staff training session',
    ],
  },
  {
    id: 'school-pro',
    badge: 'SCHOOL PRO',
    title: 'District / Large Campus',
    roleCategory: 'Schools',
    isPro: true,
    priceUSD: { monthly: 499, annualMonthly: 499 },
    description: 'Full enterprise license for entire school districts, networks, and colleges.',
    buttonText: 'Upgrade District Pro',
    buttonVariant: 'purple',
    href: '/contact',
    features: [
      '7-day trial with 4,000 shared tokens',
      '60,000 MindVault tokens each month',
      'Unlimited Teacher & Student licenses',
      'Custom curriculum mapping & AI alignment',
      'Custom school branding',
      'Dedicated Customer Success Manager',
      'Custom AI safety & policy guardrails',
    ],
  },
  {
    id: 'customization',
    badge: 'ENTERPRISE',
    title: 'Custom Enterprise',
    roleCategory: 'Enterprise',
    isPro: true,
    priceUSD: { monthly: 'Custom', annualMonthly: 'Custom' },
    description: 'Custom rollouts and bespoke educational tools for large school networks.',
    buttonText: 'Contact Sales / Custom Quote',
    buttonVariant: 'slate',
    href: '/contact',
    features: [
      'Custom tools built around your curriculum',
      'Full white-labeling',
      'Custom integrations, scoped with your team',
      'Dedicated security review & support agreement',
    ],
  },
];

export const buttonVariantClass: Record<PricingPlan['buttonVariant'], string> = {
  purple: 'border-transparent bg-purple-600 text-white hover:bg-purple-500',
  emerald: 'border-transparent bg-emerald-500 text-slate-950 hover:bg-emerald-400',
  amber: 'border-transparent bg-amber-500 text-slate-950 hover:bg-amber-400',
  slate: 'border-slate-700 bg-slate-800 text-white hover:bg-slate-700',
  cyan: 'border-transparent bg-cyan-500 text-slate-950 hover:bg-cyan-400',
};
