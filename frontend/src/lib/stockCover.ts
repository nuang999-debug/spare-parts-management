import type { ItemListRow } from "../api/items";

/** Cover at or above this many months counts as excess stock. */
export const EXCESS_MONTHS = 6;

/** Months the N0 stock lasts at the 6-month average sales rate (AVG/M6); null without sales. */
export function coverMonths(d: ItemListRow): number | null {
  const avg = d.avgMonth6 ?? 0;
  return avg > 0 ? d.stockQty / avg : null;
}

/** N0 stock at purchase price (0 when the import file has no price). */
export function stockValue(d: ItemListRow): number {
  return d.stockQty * (d.purchasePrice ?? 0);
}
