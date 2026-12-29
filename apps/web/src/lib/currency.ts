import { DEFAULT_CURRENCY, type PriceCurrency } from '@/pages/pricingData';

/** Checkout and published prices are USD only. */
export function useVisitorCurrency(): [PriceCurrency, (currency: PriceCurrency) => void] {
  return [DEFAULT_CURRENCY, () => undefined];
}

export function chooseCurrency(_currency: PriceCurrency) {
  // USD is the only published currency.
}
