import { useMemo, useState, type CSSProperties } from "react";
import type { ItemListRow } from "../api/items";
import { tr } from "../lib/i18n";
import { findSalesSpike } from "../lib/salesSpike";
import { coverMonths, EXCESS_MONTHS, stockValue } from "../lib/stockCover";

// Usage trend crossed with stock position, for the parts that have a Sum MIN: rising parts about
// to run short are the ones to order first, falling parts with excess stock the ones to hold.

type Trend = "UP" | "FLAT" | "DOWN";
type Group = "all" | "short" | "excess";

const TRENDS: { id: Trend; label: () => string; color: string }[] = [
  { id: "UP", label: () => tr("ขาขึ้น", "Rising"), color: "var(--chart-good)" },
  { id: "FLAT", label: () => tr("ทรงตัว", "Flat"), color: "var(--flat)" },
  { id: "DOWN", label: () => tr("ขาลง", "Falling"), color: "var(--chart-bad)" },
];

const groupLabel = (g: Group) =>
  g === "short" ? tr("ใกล้ขาด", "Running short") : g === "excess" ? tr("สต็อกเกิน 6 เดือน", "Over 6 months of stock") : tr("ทั้งหมด", "All");

const isShort = (d: ItemListRow) => d.calcStatus === "DANGER" || d.calcStatus === "WARN";
const isExcess = (d: ItemListRow) => (coverMonths(d) ?? 0) >= EXCESS_MONTHS;

function fmt(n: number, digits = 0): string {
  return n.toLocaleString("en-US", { maximumFractionDigits: digits });
}

const th: CSSProperties = { padding: "0.3rem 0.5rem", fontWeight: 500, whiteSpace: "nowrap" };
const td: CSSProperties = { padding: "0.3rem 0.5rem", borderTop: "1px solid var(--border)", whiteSpace: "nowrap" };
const tdNum: CSSProperties = { ...td, textAlign: "right", fontFamily: "var(--font-mono)" };
const right: CSSProperties = { textAlign: "right" };
const thSticky: CSSProperties = { ...th, position: "sticky", top: 0, zIndex: 1, background: "var(--th-bg)", color: "var(--th-text)", boxShadow: "inset 0 -1px 0 var(--border)" };
const headRow: CSSProperties = { color: "var(--text-muted)", fontSize: "0.68rem", textAlign: "left" };

export default function TrendStockSection({ items, onGoToItem }: { items: ItemListRow[]; onGoToItem: (itemNoRaw: string) => void }) {
  const [picked, setPicked] = useState<{ trend: Trend; group: Group } | null>(null);

  const { total, rows } = useMemo(() => {
    const planned = items.filter((d) => (d.sumMin ?? 0) > 0);
    return {
      total: planned.length,
      rows: TRENDS.map((t) => {
        // Anything that is not UP or DOWN counts as flat.
        const all = planned.filter((d) => (d.calcTrend === "UP" || d.calcTrend === "DOWN" ? d.calcTrend : "FLAT") === t.id);
        const byValue = (a: ItemListRow, b: ItemListRow) => stockValue(b) - stockValue(a);
        const byCover = (a: ItemListRow, b: ItemListRow) => (coverMonths(a) ?? Number.MAX_VALUE) - (coverMonths(b) ?? Number.MAX_VALUE);
        const excess = all.filter(isExcess).sort(byValue);
        return {
          ...t,
          groups: { all: [...all].sort(byValue), short: all.filter(isShort).sort(byCover), excess },
          excessNoPrice: excess.filter((d) => !d.purchasePrice).length,
          excessValue: excess.reduce((sum, d) => sum + stockValue(d), 0),
        };
      }),
    };
  }, [items]);

  const noPrice = rows.reduce((sum, r) => sum + r.excessNoPrice, 0);
  const share = (n: number) => (total ? (n / total) * 100 : 0);
  const pickedRow = picked && rows.find((r) => r.id === picked.trend);
  const list = picked && pickedRow ? pickedRow.groups[picked.group] : [];

  const countCell = (trend: Trend, group: Group, count: number, color?: string) => {
    const on = picked?.trend === trend && picked.group === group;
    return (
      <button
        type="button"
        className={`trend-count ${on ? "on" : ""}`}
        style={{ color }}
        aria-pressed={on}
        disabled={count === 0}
        onClick={() => setPicked(on ? null : { trend, group })}
      >
        {fmt(count)}
      </button>
    );
  };

  return (
    <div className="sum-sec">
      <div className="sum-sec-hd">{tr("📦 แนวโน้มการใช้ 6 เดือน เทียบกับสต็อก", "📦 6-month usage trend vs stock")}</div>
      <div className="sum-sec-bd">
        {total === 0 ? (
          <p>{tr("ไม่มีข้อมูล", "No data")}</p>
        ) : (
          <>
            <div className="trend-bar" aria-hidden>
              {rows.map((r) => (
                <span key={r.id} style={{ width: `${share(r.groups.all.length)}%`, background: r.color }} />
              ))}
            </div>
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.8rem" }}>
                <thead>
                  <tr style={headRow}>
                    <th style={th}>{tr("แนวโน้ม", "Trend")}</th>
                    <th style={{ ...th, ...right }}>{tr("พาร์ท", "Parts")}</th>
                    <th style={{ ...th, ...right }}>{tr("สัดส่วน", "Share")}</th>
                    <th style={{ ...th, ...right }}>{groupLabel("short")}</th>
                    <th style={{ ...th, ...right }}>{groupLabel("excess")}</th>
                    <th style={{ ...th, ...right }}>{tr("มูลค่ากลุ่มที่เกิน", "Value of that excess group")}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id}>
                      <td style={td}>
                        <span className="trend-dot" style={{ background: r.color }} />
                        {r.label()}
                      </td>
                      <td style={tdNum}>{countCell(r.id, "all", r.groups.all.length)}</td>
                      <td style={tdNum}>{share(r.groups.all.length).toFixed(0)}%</td>
                      <td style={tdNum}>{countCell(r.id, "short", r.groups.short.length, r.id === "UP" ? "var(--danger)" : undefined)}</td>
                      <td style={tdNum}>{countCell(r.id, "excess", r.groups.excess.length, r.id === "DOWN" ? "var(--warning)" : undefined)}</td>
                      <td style={tdNum}>฿{fmt(r.excessValue)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="mini-desc" style={{ marginTop: "0.5rem" }}>
              {tr(
                "ขาขึ้นและใกล้ขาด: ดูเพื่อสั่งก่อน · ขาลงและสต็อกเกิน: ควรชะลอการสั่ง · ใกล้ขาด = Next-0 หรือ Next-1 ต่ำกว่า Sum MIN · แนวโน้มเทียบ 3 เดือนหลังกับ 3 เดือนก่อนหน้า ต่างเกิน 8% · คลิกตัวเลขเพื่อดูรายชื่อ",
                "Rising and running short: review first · falling with excess: hold orders · running short = Next-0 or Next-1 below Sum MIN · trend compares the last 3 months with the 3 before, over 8% apart · click a number to list the parts"
              )}
            </div>

            {noPrice > 0 && (
              <div className="mini-desc" style={{ color: "var(--warning)" }}>
                {tr(
                  `มูลค่ายังไม่รวม ${fmt(noPrice)} พาร์ทที่สต็อกเกินแต่ไม่มีราคาซื้อในไฟล์ import มูลค่าจริงจึงสูงกว่านี้`,
                  `Value leaves out ${fmt(noPrice)} excess parts with no purchase price in the import file, so the real figure is higher`
                )}
              </div>
            )}

            {picked && pickedRow && (
              <>
                <div style={{ fontSize: "0.78rem", margin: "0.9rem 0 0.3rem" }}>
                  <span className="trend-dot" style={{ background: pickedRow.color }} />
                  {pickedRow.label()} · {groupLabel(picked.group)}{" "}
                  <span style={{ color: "var(--text-muted)" }}>
                    · {fmt(list.length)}{" "}
                    {picked.group === "short"
                      ? tr("พาร์ท เรียงจากพอขายได้น้อยสุด", "parts, shortest cover first")
                      : tr("พาร์ท เรียงตามมูลค่าสต็อก", "parts by stock value")}
                  </span>
                </div>
                <div style={{ overflow: "auto", maxHeight: 320 }}>
                  {/* overflow: visible overrides the app-wide table rule so the header can stick to this scroll box */}
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.76rem", overflow: "visible" }}>
                    <thead>
                      <tr style={headRow}>
                        <th style={thSticky}>{tr("รหัส", "Code")}</th>
                        <th style={thSticky}>{tr("ชื่ออะไหล่", "Part name")}</th>
                        <th style={{ ...thSticky, ...right }}>Stock N0</th>
                        <th style={{ ...thSticky, ...right }}>AVG/M6</th>
                        <th style={{ ...thSticky, ...right }}>{tr("พอขาย (เดือน)", "Lasts (months)")}</th>
                        <th style={{ ...thSticky, ...right }}>Sum MIN</th>
                        <th style={{ ...thSticky, ...right }}>{tr("มูลค่า", "Value")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {list.map((d) => {
                        const months = coverMonths(d);
                        return (
                          <tr key={d.id} className="sales-row" style={{ cursor: "pointer" }} onClick={() => onGoToItem(d.itemNoRaw)}>
                            <td style={{ ...td, fontFamily: "var(--font-mono)" }}>{d.itemNoRaw}</td>
                            <td style={{ ...td, maxWidth: 300 }}>
                              <span className="spike-cell">
                                <span className="spike-name" title={d.description ?? undefined}>{d.description}</span>
                                {findSalesSpike(d.usageHistory) && (
                                  <span className="spike-badge" title={tr("มีเดือนเดียวที่ขายพุ่ง แนวโน้มและ AVG/M6 อาจไม่ตรงความจริง", "One month spiked, so the trend and AVG/M6 may mislead")}>
                                    {tr("ยอดผิดปกติ", "Spike")}
                                  </span>
                                )}
                              </span>
                            </td>
                            <td style={tdNum}>{fmt(d.stockQty)}</td>
                            <td style={tdNum}>{fmt(d.avgMonth6 ?? 0, 1)}</td>
                            <td style={tdNum}>{months === null ? "—" : fmt(months, 1)}</td>
                            <td style={tdNum}>{fmt(d.sumMin ?? 0)}</td>
                            <td style={tdNum}>{d.purchasePrice ? `฿${fmt(stockValue(d))}` : tr("ไม่มีราคา", "No price")}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
