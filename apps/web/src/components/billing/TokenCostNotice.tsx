import { Link } from 'react-router-dom';
import { useTokenBalance } from '@/lib/tokenBalance';

export function TokenCostNotice({
  cost,
  jobLabel,
}: {
  cost?: number;
  jobLabel?: string;
}) {
  const tokens = useTokenBalance();
  if (!tokens) return null;

  const tone = tokens.exhausted
    ? 'border-rose-300 bg-rose-50 text-rose-900'
    : tokens.warn
      ? 'border-amber-300 bg-amber-50 text-amber-950'
      : 'border-slate-200 bg-slate-50 text-slate-800';

  return (
    <div className={`rounded-xl border px-3 py-2 text-sm ${tone}`}>
      <p>
        {tokens.balance.toLocaleString('en-US')} of {tokens.grantAmount.toLocaleString('en-US')} tokens left
        {tokens.grantKind === 'trial' ? ' in this 7-day trial' : ' this month'}.
        {cost ? ` ${jobLabel ?? 'This job'} uses ${cost} tokens.` : ''}
      </p>
      {tokens.dailyCap != null ? (
        <p className="mt-1">
          Trial daily cap: {tokens.dailyUsed.toLocaleString('en-US')} of {tokens.dailyCap.toLocaleString('en-US')} tokens used today.
        </p>
      ) : null}
      {tokens.warn ? <p className="mt-1">You have 20% or less of this token grant remaining.</p> : null}
      {tokens.exhausted ? (
        <p className="mt-1">
          AI jobs are paused.{' '}
          <Link to="/pricing" className="font-semibold underline">
            Choose a plan
          </Link>{' '}
          to continue.
        </p>
      ) : null}
    </div>
  );
}
