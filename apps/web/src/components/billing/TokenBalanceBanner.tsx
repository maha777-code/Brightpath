import { Link } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { useTokenBalance } from '@/lib/tokenBalance';

export function TokenBalanceBanner() {
  const { role } = useAuth();
  const tokens = useTokenBalance(Boolean(role));
  if (!tokens || (!tokens.warn && !tokens.exhausted)) return null;

  return (
    <div className="border-b border-amber-500/30 bg-amber-950/80 px-4 py-2 text-center text-sm text-amber-50">
      {tokens.exhausted
        ? 'Your MindVault tokens are used up. New AI jobs are paused.'
        : `You have ${tokens.balance.toLocaleString('en-US')} tokens left, 20% or less of this grant.`}{' '}
      <Link to="/pricing" className="font-semibold underline">
        Choose a plan
      </Link>
    </div>
  );
}
