import type { ItemListRow } from "../api/items";

export interface SalesSpike {
  /** 6..11 = M-6..M-1, as in usageHistory. */
  monthIndex: number;
  qty: number;
  /** Average of the other five months: what AVG/M6 would roughly be without the spike. */
  usual: number;
}

const MIN_QTY = 20;
const MIN_TIMES_USUAL = 3;
const MIN_TIMES_SECOND = 2;

/**
 * One month in the 6-month window that sold far more than the rest (typically a single bulk
 * order), which inflates AVG/M6 and every NEXT figure built on it. Null when there is none.
 * The second-highest month is checked too, so two or more busy months read as real demand.
 */
export function findSalesSpike(history: ItemListRow["usageHistory"]): SalesSpike | null {
  if (history.length < 6) return null;
  const [top, second] = [...history].sort((a, b) => b.qty - a.qty);
  const usual = (history.reduce((sum, h) => sum + h.qty, 0) - top.qty) / (history.length - 1);
  if (top.qty < MIN_QTY || top.qty < usual * MIN_TIMES_USUAL || top.qty < second.qty * MIN_TIMES_SECOND) return null;
  return { monthIndex: top.monthIndex, qty: top.qty, usual };
}
