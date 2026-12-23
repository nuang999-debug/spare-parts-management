import { useMemo, useState, type CSSProperties } from "react";
import { useQuery } from "@tanstack/react-query";
import * as XLSX from "xlsx";
import { listItems, type ItemListRow } from "../api/items";
import { tr } from "../lib/i18n";
import { coverMonths, stockValue } from "../lib/stockCover";

// How many months the current N0 stock lasts at the 6-month average sales rate (AVG/M6),
// for the parts that have a Sum MIN. Uses the same items list as the planning table, so every
// figure here matches what the table shows for that part.

type BucketId = "none" | "lt1" | "m1_3" | "m3_6" | "m6_12" | "gt12";

interface Bucket {
  id: BucketId;
  label: () => string;
  tone: string;
  /** Excess buckets list the most money first; the rest list the shortest cover first. */
  byValue: boolean;
  /** Upper bound in months (exclusive); null = no sales. */
  test: (months: number | null) => boolean;
}

const BUCKETS: Bucket[] = [
  { id: "none", label: () => tr("ไม่มียอดขายใน 6 เดือน", "No sales in 6 months"), tone: "var(--flat)", byValue: true, test: (m) => m === null },
  { id: "lt1", label: () => tr("น้อยกว่า 1 เดือน", "Under 1 month"), tone: "var(--chart-bad)", byValue: false, test: (m) => m !== null && m < 1 },
  { id: "m1_3", label: () => tr("1–3 เดือน", "1–3 months"), tone: "var(--chart-good)", byValue: false, test: (m) => m !== null && m >= 1 && m < 3 },
  { id: "m3_6", label: () => tr("3–6 เดือน", "3–6 months"), tone: "var(--chart-good)", byValue: false, test: (m) => m !== null && m >= 3 && m < 6 },
  { id: "m6_12", label: () => tr("6–12 เดือน", "6–12 months"), tone: "var(--chart-warn)", byValue: true, test: (m) => m !== null && m >= 6 && m < 12 },
  { id: "gt12", label: () => tr("มากกว่า 12 เดือน", "Over 12 months"), tone: "var(--chart-bad)", byValue: true, test: (m) => m !== null && m >= 12 },
];

const LIST_LIMIT = 50;

function fmt(n: number, digits = 0): string {
  return n.toLocaleString("en-US", { maximumFractionDigits: digits });
}

const th: CSSProperties = { padding: "0.3rem 0.5rem", fontWeight: 500, whiteSpace: "nowrap" };
const td: CSSProperties = { padding: "0.3rem 0.5rem", borderTop: "1px solid var(--border)", whiteSpace: "nowrap" };
const tdNum: CSSProperties = { ...td, textAlign: "right", fontFamily: "var(--font-mono)" };
// Header cells of the scrolling part list stay put while the rows scroll under them.
const thSticky: CSSProperties = { ...th, position: "sticky", top: 0, zIndex: 1, background: "var(--th-bg)", color: "var(--th-text)", boxShadow: "inset 0 -1px 0 var(--border)" };
const tdModel: CSSProperties = { ...td, maxWidth: 160, overflow: "hidden", textOverflow: "ellipsis", color: "var(--text-muted)" };

function exportBucket(bucket: Bucket, rows: ItemListRow[]) {
  const data = rows.map((d, i) => {
    const m = coverMonths(d);
    return {
      "#": i + 1,
      รหัส: d.itemNoRaw,
      ชื่ออะไหล่: d.description ?? "",
      CAT: d.category ?? "",
      CLASS: d.class ?? "",
      "ใช้กับเครื่อง (For Model)": d.forModel ?? "",
      "Stock N0": d.stockQty,
      "AVG/M6": Number((d.avgMonth6 ?? 0).toFixed(2)),
      "พอขายได้ (เดือน)": m === null ? "ไม่มียอดขาย" : Number(m.toFixed(1)),
      "Sum MIN": d.sumMin ?? "",
      "PO N0": d.poQty,
      "ราคาซื้อ": d.purchasePrice ?? "",
      "มูลค่า Stock": d.purchasePrice ? Math.round(stockValue(d)) : "ไม่มีราคา",
      "Lead time (วัน)": d.leadTimeDays ?? "",
      Vendor: d.vendor ?? "",
    };
  });
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(data), "Stock cover");
  const d = new Date();
  const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  XLSX.writeFile(book, `StockCover_${bucket.id}_${stamp}.xlsx`);
}

export default function StockCoverSection({ onGoToItem }: { onGoToItem: (itemNoRaw: string) => void }) {
  const { data: items, isLoading } = useQuery({ queryKey: ["items"], queryFn: listItems });
  const [picked, setPicked] = useState<BucketId>("gt12");

  const view = useMemo(() => {
    const planned = (items ?? []).filter((d) => (d.sumMin ?? 0) > 0);
    const totalValue = planned.reduce((a, d) => a + stockValue(d), 0);
    const groups = BUCKETS.map((b) => {
      const rows = planned
        .filter((d) => b.test(coverMonths(d)))
        .sort((x, y) =>
          b.byValue
            ? stockValue(y) - stockValue(x) || y.stockQty - x.stockQty
            : (coverMonths(x) ?? 0) - (coverMonths(y) ?? 0) || (y.avgMonth6 ?? 0) - (x.avgMonth6 ?? 0)
        );
      return {
        bucket: b,
        rows,
        pcs: rows.reduce((a, d) => a + d.stockQty, 0),
        value: rows.reduce((a, d) => a + stockValue(d), 0),
      };
    });
    const belowMin = planned.filter((d) => d.stockQty < (d.sumMin ?? 0)).length;
    const noPrice = planned.filter((d) => d.stockQty > 0 && !d.purchasePrice).length;
    return { planned, totalValue, groups, belowMin, noPrice };
  }, [items]);

  if (isLoading) return null;
  const selected = view.groups.find((g) => g.bucket.id === picked) ?? view.groups[0];
  const excess = view.groups.filter((g) => g.bucket.id === "m6_12" || g.bucket.id === "gt12");
  const excessValue = excess.reduce((a, g) => a + g.value, 0);
  const excessParts = excess.reduce((a, g) => a + g.rows.length, 0);

  return (
    <div className="sum-sec">
      <div className="sum-sec-hd">
        <span>{tr("📦 สต็อกพอขายได้กี่เดือน (พาร์ทที่มี Sum MIN)", "📦 Months of stock cover (parts with a Sum MIN)")}</span>
      </div>
      <div className="sum-sec-bd">
        <div className="mini-desc" style={{ fontSize: "0.72rem", marginBottom: "0.5rem" }}>
          {tr(
            `คำนวณจาก Stock N0 ÷ AVG/M6 (ยอดขายเฉลี่ย 6 เดือน) ของ ${fmt(view.planned.length)} พาร์ท · ของเกิน (เกิน 6 เดือน) ${fmt(excessParts)} พาร์ท มูลค่า ฿${(excessValue / 1e6).toFixed(2)}M (${view.totalValue > 0 ? ((excessValue / view.totalValue) * 100).toFixed(0) : 0}% ของมูลค่าสต็อก) · ต่ำกว่า Sum MIN ${fmt(view.belowMin)} พาร์ท`,
            `Stock N0 ÷ AVG/M6 (6-month average sales) for ${fmt(view.planned.length)} parts · excess (over 6 months) ${fmt(excessParts)} parts worth ฿${(excessValue / 1e6).toFixed(2)}M (${view.totalValue > 0 ? ((excessValue / view.totalValue) * 100).toFixed(0) : 0}% of stock value) · below Sum MIN ${fmt(view.belowMin)} parts`
          )}
        </div>
        {view.noPrice > 0 && (
          <div className="mini-desc" style={{ color: "var(--warning)", marginBottom: "0.5rem" }}>
            {tr(
              `มูลค่ายังไม่รวม ${fmt(view.noPrice)} พาร์ทที่มีสต็อกแต่ไม่มีราคาซื้อในไฟล์ import มูลค่าจริงจึงสูงกว่านี้ และ % มูลค่าเป็นค่าโดยประมาณ`,
              `Values leave out ${fmt(view.noPrice)} stocked parts with no purchase price in the import file, so real values are higher and the % of value is only indicative`
            )}
          </div>
        )}
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.76rem" }}>
            <thead>
              <tr style={{ color: "var(--text-muted)", fontSize: "0.68rem", textAlign: "left" }}>
                <th style={th}>{tr("สต็อกพอขายได้", "Stock lasts")}</th>
                <th style={{ ...th, textAlign: "right" }}>{tr("พาร์ท", "Parts")}</th>
                <th style={{ ...th, textAlign: "right" }}>{tr("ชิ้น", "Pcs")}</th>
                <th style={{ ...th, textAlign: "right" }}>{tr("มูลค่า", "Value")}</th>
                <th style={{ ...th, textAlign: "right" }}>{tr("% มูลค่า", "% of value")}</th>
              </tr>
            </thead>
            <tbody>
              {view.groups.map((g) => {
                const on = g.bucket.id === selected.bucket.id;
                return (
                  <tr
                    key={g.bucket.id}
                    className="sales-row"
                    onClick={() => setPicked(g.bucket.id)}
                    style={{ cursor: "pointer", background: on ? "color-mix(in srgb, var(--accent2) 12%, transparent)" : undefined }}
                    aria-selected={on}
                  >
                    <td style={{ ...td, fontWeight: on ? 600 : undefined }}>
                      {on ? "▸ " : ""}
                      <span className="trend-dot" style={{ background: g.bucket.tone }} />
                      {g.bucket.label()}
                    </td>
                    <td style={tdNum}>{fmt(g.rows.length)}</td>
                    <td style={tdNum}>{fmt(g.pcs)}</td>
                    <td style={tdNum}>฿{fmt(g.value)}</td>
                    <td style={tdNum}>{view.totalValue > 0 ? ((g.value / view.totalValue) * 100).toFixed(0) : 0}%</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.5rem", margin: "0.9rem 0 0.3rem" }}>
          <span style={{ fontSize: "0.78rem" }}>
            <span className="trend-dot" style={{ background: selected.bucket.tone }} />
            <b>{selected.bucket.label()}</b>{" "}
            <span style={{ color: "var(--text-muted)" }}>
              · {fmt(selected.rows.length)}{" "}
              {selected.bucket.byValue
                ? tr("พาร์ท เรียงตามมูลค่า", "parts by value")
                : tr("พาร์ท เรียงจากพอขายได้น้อยสุด", "parts, shortest cover first")}
              {selected.rows.length > LIST_LIMIT ? tr(` (แสดง ${LIST_LIMIT} แรก)`, ` (first ${LIST_LIMIT} shown)`) : ""}
            </span>
          </span>
          <button
            type="button"
            className="sum-export-btn"
            onClick={() => exportBucket(selected.bucket, selected.rows)}
            disabled={selected.rows.length === 0}
          >
            {tr(`⬇ Excel ทั้งหมด (${fmt(selected.rows.length)})`, `⬇ Excel, all (${fmt(selected.rows.length)})`)}
          </button>
        </div>
        <div style={{ overflowX: "auto", maxHeight: 360, overflowY: "auto" }}>
          {/* overflow: visible overrides the app-wide table rule, which would pin the sticky header to the table instead of this scroll box */}
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.76rem", overflow: "visible" }}>
            <thead>
              <tr style={{ color: "var(--text-muted)", fontSize: "0.68rem", textAlign: "left" }}>
                <th style={thSticky}>{tr("รหัส", "Code")}</th>
                <th style={thSticky}>{tr("ชื่ออะไหล่", "Part name")}</th>
                <th style={thSticky}>{tr("ใช้กับเครื่อง (Model)", "Machine model")}</th>
                <th style={{ ...thSticky, textAlign: "right" }}>Stock N0</th>
                <th style={{ ...thSticky, textAlign: "right" }}>AVG/M6</th>
                <th style={{ ...thSticky, textAlign: "right" }}>{tr("พอขาย (เดือน)", "Lasts (months)")}</th>
                <th style={{ ...thSticky, textAlign: "right" }}>Sum MIN</th>
                <th style={{ ...thSticky, textAlign: "right" }}>{tr("มูลค่า", "Value")}</th>
              </tr>
            </thead>
            <tbody>
              {selected.rows.slice(0, LIST_LIMIT).map((d) => {
                const m = coverMonths(d);
                return (
                  <tr key={d.id} className="sales-row" onClick={() => onGoToItem(d.itemNoRaw)} style={{ cursor: "pointer" }}>
                    <td style={{ ...td, fontFamily: "var(--font-mono)" }}>{d.itemNoRaw}</td>
                    <td style={{ ...td, maxWidth: 260, overflow: "hidden", textOverflow: "ellipsis" }} title={d.description ?? ""}>
                      {d.description}
                    </td>
                    <td style={tdModel} title={d.forModel ?? ""}>{d.forModel || "—"}</td>
                    <td style={tdNum}>{fmt(d.stockQty)}</td>
                    <td style={tdNum}>{fmt(d.avgMonth6 ?? 0, 1)}</td>
                    <td style={{ ...tdNum, fontWeight: 700 }}>{m === null ? "—" : fmt(m, 1)}</td>
                    <td style={tdNum}>{fmt(d.sumMin ?? 0)}</td>
                    <td style={tdNum}>{d.purchasePrice ? `฿${fmt(stockValue(d))}` : tr("ไม่มีราคา", "No price")}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="mini-desc" style={{ marginTop: "0.4rem" }}>
          {tr(
            "หมายเหตุ: ถ้าพาร์ทมีเดือนที่ขายสูงผิดปกติ (เช่น ออเดอร์ล็อตใหญ่ครั้งเดียว) AVG/M6 จะสูงเกินจริง ทำให้ดูเหมือนสต็อกพอขายได้น้อยกว่าความเป็นจริง · คลิกพาร์ทเพื่อเปิดในตารางวางแผน",
            "Note: a one-off spike month inflates AVG/M6, so such parts look shorter on cover than they really are · click a part to open it in the planning table"
          )}
        </div>
      </div>
    </div>
  );
}
