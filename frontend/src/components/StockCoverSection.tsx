import { useMemo, useState, type CSSProperties } from "react";
import { useQuery } from "@tanstack/react-query";
import * as XLSX from "xlsx";
import { listItems, type ItemListRow } from "../api/items";
import { tr } from "../lib/i18n";
import { thaiMonthLabel } from "../lib/thaiMonths";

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
  { id: "none", label: () => tr("ไม่มียอดขายใน 6 เดือน", "No sales in 6 months"), tone: "var(--text-muted)", byValue: true, test: (m) => m === null },
  { id: "lt1", label: () => tr("น้อยกว่า 1 เดือน", "Under 1 month"), tone: "var(--danger)", byValue: false, test: (m) => m !== null && m < 1 },
  { id: "m1_3", label: () => tr("1–3 เดือน", "1–3 months"), tone: "var(--success)", byValue: false, test: (m) => m !== null && m >= 1 && m < 3 },
  { id: "m3_6", label: () => tr("3–6 เดือน", "3–6 months"), tone: "var(--success)", byValue: false, test: (m) => m !== null && m >= 3 && m < 6 },
  { id: "m6_12", label: () => tr("6–12 เดือน", "6–12 months"), tone: "var(--warning)", byValue: true, test: (m) => m !== null && m >= 6 && m < 12 },
  { id: "gt12", label: () => tr("มากกว่า 12 เดือน", "Over 12 months"), tone: "var(--danger)", byValue: true, test: (m) => m !== null && m >= 12 },
];

const LIST_LIMIT = 50;

function fmt(n: number, digits = 0): string {
  return n.toLocaleString("en-US", { maximumFractionDigits: digits });
}

function coverMonths(d: ItemListRow): number | null {
  const avg = d.avgMonth6 ?? 0;
  return avg > 0 ? d.stockQty / avg : null;
}

const value = (d: ItemListRow) => d.stockQty * (d.purchasePrice ?? 0);

const th: CSSProperties = { padding: "0.3rem 0.5rem", fontWeight: 500, whiteSpace: "nowrap" };
const td: CSSProperties = { padding: "0.3rem 0.5rem", borderTop: "1px solid var(--border)", whiteSpace: "nowrap" };
const tdNum: CSSProperties = { ...td, textAlign: "right", fontFamily: "var(--font-mono)" };
// Header cells of the scrolling part list stay put while the rows scroll under them.
const thSticky: CSSProperties = { ...th, position: "sticky", top: 0, zIndex: 1, background: "var(--card)", boxShadow: "inset 0 -1px 0 var(--border)" };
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
      "มูลค่า Stock": Math.round(value(d)),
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

interface Overall {
  stock: number;
  sumMin: number;
  sales6: number;
  sales12: number;
  leadDays: number;
  /** Total NEXT-0..5 over the Sum MIN parts (projected stock at each month end). */
  next: number[];
  danger: number;
  warn: number;
}

/** Overall stock vs sales and lead time, and when the projected stock drops below the Sum MIN total. */
function OverallCover({ o }: { o: Overall }) {
  const cover6 = o.sales6 > 0 ? o.stock / o.sales6 : null;
  const cover12 = o.sales12 > 0 ? o.stock / o.sales12 : null;
  const leadMonths = o.leadDays / 30;
  const vsMin = o.sumMin > 0 ? ((o.stock - o.sumMin) / o.sumMin) * 100 : 0;
  // First NEXT month whose projected stock is under the Sum MIN total / under zero.
  const firstBelow = o.next.findIndex((v) => v < o.sumMin);
  const firstOut = o.next.findIndex((v) => v < 0);
  // Ordering now takes ~leadMonths to arrive, so an order is due leadMonths before the dip.
  const orderBy = firstBelow === -1 ? null : Math.floor(firstBelow - leadMonths);

  let verdict: { text: string; tone: string };
  if (cover6 === null) verdict = { text: tr("ไม่มียอดขาย", "No sales"), tone: "var(--text-muted)" };
  else if (cover6 < leadMonths) verdict = { text: tr("ไม่พอ: จะหมดก่อนของใหม่มาถึง", "Too low: runs out before new stock arrives"), tone: "var(--danger)" };
  else if (cover6 < leadMonths + 1) verdict = { text: tr("พอดี: เหลือเผื่อไม่ถึง 1 เดือน", "Tight: under a month of margin"), tone: "var(--warning)" };
  else if (cover6 <= 6) verdict = { text: tr("เหมาะสม: ไม่มากเกินไป", "Healthy: not too much"), tone: "var(--success)" };
  else verdict = { text: tr("มากเกินไป", "Too much"), tone: "var(--danger)" };

  const monthName = (n: number) => `NEXT-${n} (${thaiMonthLabel(n)})`;
  const tone = (v: number) => (v < 0 ? "var(--danger)" : v < o.sumMin ? "var(--warning)" : "var(--success)");

  return (
    <div style={{ border: "1px solid var(--border)", borderRadius: 8, padding: "0.7rem 0.8rem", marginBottom: "0.9rem" }}>
      <div style={{ fontSize: "0.8rem", fontWeight: 600, marginBottom: "0.5rem" }}>{tr("ความเพียงพอของสต็อกโดยรวม", "Overall stock adequacy")}</div>
      <div className="sum-three" style={{ gridTemplateColumns: "repeat(4, minmax(0, 1fr))", marginBottom: "0.6rem" }}>
        <div className="mini-kc">
          <div className="sum-kl">{tr("Stock N0 รวม", "Total N0 stock")}</div>
          <div className="sum-kv" style={{ fontSize: "1rem" }}>{fmt(o.stock)}</div>
          <div className="mini-desc">
            {tr(`สูงกว่า Sum MIN รวม (${fmt(o.sumMin)}) ${vsMin.toFixed(0)}%`, `${vsMin.toFixed(0)}% above the Sum MIN total (${fmt(o.sumMin)})`)}
          </div>
        </div>
        <div className="mini-kc">
          <div className="sum-kl">{tr("พอขายได้", "Stock lasts")}</div>
          <div className="sum-kv" style={{ fontSize: "1rem", color: verdict.tone }}>
            {cover6 === null ? "—" : `${fmt(cover6, 1)} ${tr("เดือน", "months")}`}
          </div>
          <div className="mini-desc">
            {tr(
              `ที่ยอดขายเฉลี่ย 6 เดือน ${fmt(o.sales6)} ชิ้น/เดือน${cover12 === null ? "" : ` · ถ้าใช้เฉลี่ย 12 เดือน ${fmt(cover12, 1)} เดือน`}`,
              `at the 6-month average of ${fmt(o.sales6)} pcs/month${cover12 === null ? "" : ` · ${fmt(cover12, 1)} months at the 12-month average`}`
            )}
          </div>
        </div>
        <div className="mini-kc">
          <div className="sum-kl">{tr("Lead time เฉลี่ย", "Average lead time")}</div>
          <div className="sum-kv" style={{ fontSize: "1rem" }}>
            {fmt(o.leadDays)} {tr("วัน", "days")}
          </div>
          <div className="mini-desc">{tr(`ประมาณ ${fmt(leadMonths, 1)} เดือน กว่าของที่สั่งจะมาถึง`, `about ${fmt(leadMonths, 1)} months for an order to arrive`)}</div>
        </div>
        <div className="mini-kc">
          <div className="sum-kl">{tr("ประเมิน", "Verdict")}</div>
          <div className="sum-kv" style={{ fontSize: "0.85rem", color: verdict.tone }}>{verdict.text}</div>
          <div className="mini-desc">{tr("เทียบระยะที่สต็อกพอขายกับ Lead time", "Stock cover compared with lead time")}</div>
        </div>
      </div>

      <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", marginBottom: "0.3rem" }}>
        {tr("คาดการณ์สต็อกรวมสิ้นเดือน ถ้าไม่สั่งเพิ่ม (รวม PO ที่สั่งไว้แล้ว)", "Projected total stock at month end with no new orders (open POs included)")}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(7, minmax(0, 1fr))", gap: 6, marginBottom: "0.6rem" }}>
        {[o.stock, ...o.next].map((v, i) => (
          <div key={i} style={{ border: "1px solid var(--border)", borderRadius: 6, padding: "0.3rem 0.4rem", textAlign: "center" }}>
            <div style={{ fontSize: "0.64rem", color: "var(--text-muted)" }}>{i === 0 ? tr("ตอนนี้", "Now") : `NEXT-${i - 1} ${thaiMonthLabel(i - 1)}`}</div>
            <div style={{ fontFamily: "var(--font-mono)", fontSize: "0.85rem", color: tone(v) }}>{fmt(v)}</div>
          </div>
        ))}
      </div>

      <div style={{ fontSize: "0.78rem", lineHeight: 1.6 }}>
        {firstBelow === -1 ? (
          <span style={{ color: "var(--success)" }}>
            {tr("✅ สต็อกรวมยังสูงกว่า Sum MIN ตลอด 6 เดือนข้างหน้า", "✅ Total stock stays above the Sum MIN total for the next 6 months")}
          </span>
        ) : (
          <>
            <span style={{ color: "var(--warning)" }}>
              ⚠️ {tr(`สต็อกรวมจะต่ำกว่า Sum MIN ใน ${monthName(firstBelow)}`, `Total stock drops below the Sum MIN total in ${monthName(firstBelow)}`)}
            </span>
            {firstOut !== -1 && (
              <span style={{ color: "var(--danger)" }}>
                {tr(` และติดลบ (ของไม่พอขาย) ใน ${monthName(firstOut)}`, ` and goes negative (short of demand) in ${monthName(firstOut)}`)}
              </span>
            )}
            <span>{tr(" ถ้าไม่สั่งเพิ่ม · ", " without new orders · ")}</span>
            <strong>
              {orderBy !== null && orderBy <= 0
                ? tr(`ควรเปิด PR ภายในเดือนนี้ เพราะของต้องใช้เวลาประมาณ ${fmt(leadMonths, 1)} เดือนกว่าจะมาถึง`, `raise PRs this month: orders take about ${fmt(leadMonths, 1)} months to arrive`)
                : tr(`ควรเปิด PR ภายใน ${thaiMonthLabel(orderBy ?? 0)}`, `raise PRs by ${thaiMonthLabel(orderBy ?? 0)}`)}
            </strong>
          </>
        )}
        <div className="mini-desc">
          {tr(
            `ตัวเลขรวมเป็นภาพรวม พาร์ทที่ของเกินจะไปกลบพาร์ทที่ของขาด รายพาร์ทตอนนี้: วิกฤต (Next-0 < Sum MIN) ${o.danger} · ระวัง (Next-1 < Sum MIN) ${o.warn} ดูได้ที่ปุ่ม "เฉพาะต้องสั่ง" ในตารางวางแผน`,
            `Totals hide detail: one part's surplus offsets another's shortage. Per part right now: critical (Next-0 < Sum MIN) ${o.danger} · warning (Next-1 < Sum MIN) ${o.warn}, see "Must-order only" in the planning table`
          )}
        </div>
      </div>
    </div>
  );
}

export default function StockCoverSection({ onGoToItem }: { onGoToItem: (itemNoRaw: string) => void }) {
  const { data: items, isLoading } = useQuery({ queryKey: ["items"], queryFn: listItems });
  const [picked, setPicked] = useState<BucketId>("gt12");

  const view = useMemo(() => {
    const planned = (items ?? []).filter((d) => (d.sumMin ?? 0) > 0);
    const totalValue = planned.reduce((a, d) => a + value(d), 0);
    const groups = BUCKETS.map((b) => {
      const rows = planned
        .filter((d) => b.test(coverMonths(d)))
        .sort((x, y) =>
          b.byValue
            ? value(y) - value(x) || y.stockQty - x.stockQty
            : (coverMonths(x) ?? 0) - (coverMonths(y) ?? 0) || (y.avgMonth6 ?? 0) - (x.avgMonth6 ?? 0)
        );
      return {
        bucket: b,
        rows,
        pcs: rows.reduce((a, d) => a + d.stockQty, 0),
        value: rows.reduce((a, d) => a + value(d), 0),
      };
    });
    const belowMin = planned.filter((d) => d.stockQty < (d.sumMin ?? 0)).length;

    // Whole-group picture, summed the same way as the Overview's "Stock vs NEXT" chart.
    const stock = planned.reduce((a, d) => a + d.stockQty, 0);
    const sumMin = planned.reduce((a, d) => a + (d.sumMin ?? 0), 0);
    const sales6 = planned.reduce((a, d) => a + (d.avgMonth6 ?? 0), 0);
    const sales12 = planned.reduce((a, d) => a + (d.avgMonth ?? 0), 0);
    const leads = planned.map((d) => d.leadTimeDays ?? 0).filter((v) => v > 0);
    const leadDays = leads.length ? leads.reduce((a, v) => a + v, 0) / leads.length : 0;
    const next = [0, 1, 2, 3, 4, 5].map((n) =>
      planned.reduce((a, d) => a + ((d[`next${n}` as "next0"] as number | null) ?? 0), 0)
    );
    const danger = planned.filter((d) => d.calcStatus === "DANGER").length;
    const warn = planned.filter((d) => d.calcStatus === "WARN").length;
    const overall = { stock, sumMin, sales6, sales12, leadDays, next, danger, warn };
    return { planned, totalValue, groups, belowMin, overall };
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
        <OverallCover o={view.overall} />
        <div className="mini-desc" style={{ fontSize: "0.72rem", marginBottom: "0.5rem" }}>
          {tr(
            `คำนวณจาก Stock N0 ÷ AVG/M6 (ยอดขายเฉลี่ย 6 เดือน) ของ ${fmt(view.planned.length)} พาร์ท · ของเกิน (เกิน 6 เดือน) ${fmt(excessParts)} พาร์ท มูลค่า ฿${(excessValue / 1e6).toFixed(2)}M (${view.totalValue > 0 ? ((excessValue / view.totalValue) * 100).toFixed(0) : 0}% ของมูลค่าสต็อก) · ต่ำกว่า Sum MIN ${fmt(view.belowMin)} พาร์ท`,
            `Stock N0 ÷ AVG/M6 (6-month average sales) for ${fmt(view.planned.length)} parts · excess (over 6 months) ${fmt(excessParts)} parts worth ฿${(excessValue / 1e6).toFixed(2)}M (${view.totalValue > 0 ? ((excessValue / view.totalValue) * 100).toFixed(0) : 0}% of stock value) · below Sum MIN ${fmt(view.belowMin)} parts`
          )}
        </div>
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
                    <td style={{ ...td, color: g.bucket.tone, fontWeight: on ? 600 : undefined }}>
                      {on ? "▸ " : ""}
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
            <span style={{ color: selected.bucket.tone }}>{selected.bucket.label()}</span>{" "}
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
                    <td style={{ ...tdNum, color: selected.bucket.tone }}>{m === null ? "—" : fmt(m, 1)}</td>
                    <td style={tdNum}>{fmt(d.sumMin ?? 0)}</td>
                    <td style={tdNum}>฿{fmt(value(d))}</td>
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
