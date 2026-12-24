import { useEffect, useState } from 'react';
import { api } from '@/lib/api';

export interface TokenBalance {
  balance: number;
  grantAmount: number;
  grantKind: 'trial' | 'monthly';
  planKey: string;
  trialEndsAt: string | null;
  periodEndsAt: string | null;
  dailyCap: number | null;
  dailyUsed: number;
  warn: boolean;
  exhausted: boolean;
}

export function useTokenBalance(enabled = true) {
  const [tokens, setTokens] = useState<TokenBalance | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    api
      .tokenBalance()
      .then((result) => {
        if (!cancelled) setTokens(result);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [enabled]);

  return tokens;
}
