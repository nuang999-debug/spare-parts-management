import { setDataMonth } from "../lib/thaiMonths";
import { request } from "./client";

export type CalcStatus = "OK" | "WARN" | "DANGER";
export type CalcTrend = "UP" | "DOWN" | "FLAT";

export interface ItemUsageHistoryRow {
  monthIndex: number;
  periodLabel: string;
  qty: number;
}

export interface ItemListRow {
  id: number;
  itemNoRaw: string;
  itemNoNormalized: string;
  description: string | null;
  class: string | null;
  /** Raw numeric lifecycle code from the source file's "Status" column (e.g. 15=Active,
   *  40=within guarantee, 70/80=obsolete-but-stocked, 99=Obsolete). Not interpreted client-side. */
  sourceStatus: number | null;
  category: string | null;
  vendor: string | null;
  purchasePrice: number | null;
  remark: string | null;
  forModel: string | null;
  /** e.g. "ยกเลิกขายCA330" — set when the model this part belongs to has been discontinued from
   *  sale. Null when not applicable. */
  discontinuedModel: string | null;
  /** Free-text note from the source file: what the part is, or "REP BY <part no>" when replaced. */
  description2: string | null;
  /** "Obsolete_<months>" when the part is under provision, otherwise null. */
  provisionStatus: string | null;
  stockQty: number;
  poQty: number;
  backorderQty: number;
  leadTimeDays: number | null;
  avgMonth: number | null;
  /** 6-month average (M-6..M-1) — what the NEXT-0..5 forecast formula actually uses,
   *  distinct from avgMonth (12-month) shown as "AVG/M". */
  avgMonth6: number | null;
  oldMin: number | null;
  sumMin: number | null;
  next0: number | null;
  next1: number | null;
  next2: number | null;
  next3: number | null;
  next4: number | null;
  next5: number | null;
  calcStatus: CalcStatus | null;
  calcTrend: CalcTrend | null;
  suggestedOrderQty: number | null;
  mustOrderByDate: string | null;
  prQtySuggested: number | null;
  prQtyCurrent: number | null;
  prIsOverride: boolean;
  lastImportedAt: string | null;
  /** True when this item wasn't refreshed by the most recent committed Items import — it has
   *  dropped out of the latest source file but keeps serving its old forecast/stock numbers. */
  isStale: boolean;
  /** Last 6 months only (monthIndex 6-11 / M-6..M-1, excludes the current/incomplete month), for the dense table's per-month columns. */
  usageHistory: ItemUsageHistoryRow[];
}

export interface ItemYearlySalesRow {
  year: number;
  qty: number;
}

export interface PoDueDateRow {
  /** ISO date (YYYY-MM-DD), or null when the source Purchase Line had no expected receipt date. */
  date: string | null;
  qty: number;
}

export interface ItemDetail extends Omit<ItemListRow, "usageHistory"> {
  dimension: string | null;
  unitCost: number | null;
  minUsage: number | null;
  maxUsage: number | null;
  recommendedMin: number | null;
  /** Full 13 months (M-12..M-0). */
  usageHistory: ItemUsageHistoryRow[];
  yearlySales: ItemYearlySalesRow[];
  packingRule: { multipleOf: number; active: boolean } | null;
  /** Outstanding PO lines from the latest Purchase Lines import, grouped by expected receipt
   *  date and summed, sorted ascending with the null-date bucket (if any) sorted last. */
  poDueDates: PoDueDateRow[];
}

export interface ItemHistoryEntry {
  id: number;
  entityType: string;
  entityId: string;
  fieldName: string;
  oldValue: string | null;
  newValue: string | null;
  action: string;
  changedAt: string;
  note: string | null;
  changedBy: { displayName: string; username: string };
  /** Only present on the cross-entity /audit/edit-history feed — a human-readable
   * "<item code> — <description>" / "<display name> (<username>)" in place of the raw
   * entityId, since that feed spans multiple item/user rows the reader can't otherwise place. */
  entityLabel?: string;
}

/** Date of the latest Items import (every item in it is stamped with the same time), "" if none. */
export function latestImport(items: ItemListRow[]): string {
  return items.reduce((m, d) => (d.lastImportedAt && d.lastImportedAt > m ? d.lastImportedAt : m), "");
}

export async function listItems(): Promise<ItemListRow[]> {
  const items = await request<ItemListRow[]>("/items");
  setDataMonth(latestImport(items));
  return items;
}

export function getItem(id: number): Promise<ItemDetail> {
  return request<ItemDetail>(`/items/${id}`);
}

export function updateItemPr(id: number, newPrQty: number): Promise<ItemDetail> {
  return request<ItemDetail>(`/items/${id}/pr`, {
    method: "PATCH",
    body: JSON.stringify({ newPrQty }),
  });
}

export function getItemHistory(id: number): Promise<ItemHistoryEntry[]> {
  return request<ItemHistoryEntry[]>(`/items/${id}/history`);
}

export function clearAllPr(): Promise<{ clearedCount: number }> {
  return request<{ clearedCount: number }>("/items/clear-all-pr", { method: "POST" });
}
