import type { FareCard, PricedFareRoute } from './fare-contract.ts';

export function selectFareQuote(route: PricedFareRoute, card: FareCard, marmarayRefund: boolean, metrobusRefund: boolean): PricedFareRoute {
  const quotes = route.fareQuotes?.[card];
  if (!quotes) return route;

  const quote = (!marmarayRefund && !metrobusRefund ? quotes.withoutRefunds : undefined)
    ?? (!marmarayRefund ? quotes.withoutMarmarayRefund : undefined)
    ?? (!metrobusRefund ? quotes.withoutMetrobusRefund : undefined)
    ?? quotes.withRefunds;
  return { ...route, ...quote };
}
