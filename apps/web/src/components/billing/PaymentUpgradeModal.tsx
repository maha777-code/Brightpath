import { useState } from 'react';
import { Loader2, X } from 'lucide-react';
import { api } from '@/lib/api';
import type { PlanType } from '@brightpath/shared';

type Interval = 'monthly' | 'annual';
type BillablePlan = Extract<
  PlanType,
  'teacher_pro' | 'tutor_center_pro' | 'family_plan' | 'school_enterprise' | 'student_pro'
>;

const CHECKOUT_PLAN: Record<BillablePlan, string> = {
  student_pro: 'student-pro',
  teacher_pro: 'teacher-pro',
  family_plan: 'parent-pro',
  tutor_center_pro: 'tutor-center',
  school_enterprise: 'school',
};

export function PaymentUpgradeModal({
  open,
  onClose,
  defaultPlan = 'teacher_pro',
}: {
  open: boolean;
  onClose: () => void;
  defaultPlan?: BillablePlan;
}) {
  const [planType, setPlanType] = useState<BillablePlan>(defaultPlan);
  const [interval, setInterval] = useState<Interval>('monthly');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (!open) return null;

  const startCheckout = async () => {
    setBusy(true);
    setError('');
    try {
      const { checkoutUrl } = await api.createDodoCheckout({
        planId: CHECKOUT_PLAN[planType],
        currency: 'USD',
        interval,
      });
      window.location.assign(checkoutUrl);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Checkout could not be started.');
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="w-full max-w-md rounded-3xl bg-white p-5 shadow-xl">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-extrabold text-slate-800">Upgrade plan</h2>
          <button type="button" onClick={onClose} className="rounded-lg p-2 hover:bg-slate-100">
            <X className="h-5 w-5" />
          </button>
        </div>

        <label className="mb-3 block text-xs font-bold text-slate-500">
          Plan
          <select
            className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-semibold"
            value={planType}
            onChange={(e) => setPlanType(e.target.value as BillablePlan)}
          >
            <option value="student_pro">Student Pro — $5 / month</option>
            <option value="teacher_pro">Teacher Pro — $10 / month</option>
            <option value="family_plan">Parent Pro — $10 / month</option>
            <option value="tutor_center_pro">Tutor Center — $79 / month</option>
            <option value="school_enterprise">School Campus — $249 / month</option>
          </select>
        </label>

        <div className="mb-4 flex rounded-xl bg-slate-100 p-1">
          {(['monthly', 'annual'] as const).map((i) => (
            <button
              key={i}
              type="button"
              onClick={() => setInterval(i)}
              className={[
                'flex-1 rounded-lg py-2 text-sm font-bold',
                interval === i ? 'bg-white shadow-sm text-indigo-700' : 'text-slate-500',
              ].join(' ')}
            >
              {i === 'monthly' ? 'Monthly' : 'Annual'}
            </button>
          ))}
        </div>

        {error && <p className="mb-3 text-sm font-semibold text-rose-600">{error}</p>}

        <button
          type="button"
          disabled={busy}
          onClick={() => void startCheckout()}
          className="w-full rounded-xl bg-cyan-600 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-60"
        >
          {busy ? <Loader2 className="mx-auto h-4 w-4 animate-spin" /> : 'Continue to USD checkout'}
        </button>
      </div>
    </div>
  );
}
