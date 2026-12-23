import { setDataMonth } from "../lib/thaiMonths";
import { request } from "./client";

export interface SalesSplit {
  part: number;
  machine: number;
}

/** monthIndex 0 = M-12 (oldest) .. 11 = M-1 (last full month), 12 = M-0 (current, incomplete). */
export interface SalesMonth {
  monthIndex: number;
  all: SalesSplit;
  sumMin: SalesSplit;
}

export interface NotInMinItem {
  id: number;
  itemNoRaw: string;
  description: string | null;
  category: string | null;
  class: string | null;
  stockQty: number;
  poQty: number;
  avgMonth: number;
  provisionStatus: string | null;
  /** Machine models the part fits, as written in the import file. */
  forModel: string | null;
  discontinuedModel: string | null;
  total12: number;
  total6: number;
  monthsSold: number;
  /** 13 values, monthIndex 0..12 */
  hist: number[];
}

export interface SalesSummary {
  /** Date of the latest Items import; null before the first one. */
  lastImportedAt: string | null;
  months: SalesMonth[];
  notInMin: {
    skus: number;
    regular: number;
    regularMinMonths: number;
    qty12: number;
    totalQty12: number;
    topAll: NotInMinItem[];
    topRegular: NotInMinItem[];
  };
}

export interface MonthTopItem {
  id: number;
  itemNoRaw: string;
  description: string | null;
  category: string | null;
  qty: number;
  /** Average monthly sales over the other months of the last 12. */
  usual: number;
}

export type SalesScope = "all" | "summin";

// Keys start with "items" on purpose: every edit that refreshes the items list (imports, PR edits)
// calls invalidateQueries(["items"]), which also matches these, so sales figures never go stale
// after an import. They also inherit the items list's 30-minute freshness (see App.tsx).
export const salesKeys = {
  summary: ["items", "sales-summary"] as const,
  monthTop: (monthIndex: number, scope: SalesScope) => ["items", "sales-month-top", monthIndex, scope] as const,
};

export async function getSalesSummary(): Promise<SalesSummary> {
  const summary = await request<SalesSummary>("/sales/summary");
  if (summary.lastImportedAt) setDataMonth(summary.lastImportedAt);
  return summary;
}

export function getMonthTop(monthIndex: number, scope: SalesScope): Promise<MonthTopItem[]> {
  return request<MonthTopItem[]>(`/sales/month/${monthIndex}/top?scope=${scope}`);
}

export function getNotInMin(regularOnly: boolean): Promise<NotInMinItem[]> {
  return request<NotInMinItem[]>(`/sales/not-in-min${regularOnly ? "?regular=1" : ""}`);
}
