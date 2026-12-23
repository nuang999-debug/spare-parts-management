import { Fragment, useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { getItem, getItemHistory, type PoDueDateRow } from "../api/items";
import { analyzeItem, computeWhatIfNext, nextCellTone, whatIfBucket } from "../lib/analysis";
import { buildNarrative, buildPlanReasons, buildSuggestions, type Run } from "../lib/narrative";
import { thaiMonthLabel, thaiDateShort } from "../lib/thaiMonths";
import { provisionLongLabel, provisionMonths, provisionTone, splitReplacement } from "../lib/provision";
import {
  AlertTriangle,
  BrainCircuit,
  CheckCircle2,
  ChevronsRight,
  ChevronsLeft,
  ClipboardCheck,
  Flag,
  Truck,
  Warehouse,
  ShoppingBag,
  TrendingUp,
  Target,
  Activity,
  X,
} from "lucide-react";
import { StatusBadge } from "./StatusBadge";
import { dateLocale, tr, useLang } from "../lib/i18n";

const SECTIONS: Array<[string, string, string]> = [
  ["sec-overview", "ภาพรวม", "Overview"],
  ["sec-charts", "กราฟ", "Charts"],
  ["sec-plan", "แผนสั่งซื้อ", "Order plan"],
  ["sec-analysis", "วิเคราะห์", "Analysis"],
  ["sec-fields", "ข้อมูลทั้งหมด", "All fields"],
  ["sec-history", "ประวัติแก้ไข", "Edit history"],
];

// Theme variables, not hex: the chart then follows whichever theme is active (SVG attributes and
// inline styles both resolve var() at paint time).
const CHART_MUTED = "var(--text-muted2)";
const CHART_GRID = "var(--border)";
const CHART_ACCENT = "var(--chart-1)";
const CHART_OK = "var(--chart-good)";
const CHART_DANGER = "var(--chart-bad)";
const TOOLTIP_STYLE = {
  background: "var(--card)",
  border: "1px solid var(--border)",
  borderRadius: 6,
  fontSize: 12,
  color: "var(--text)",
};
// Recharts sets each tooltip row's own inline color (defaulting to black, meant to match a
// multi-series legend) regardless of `contentStyle`'s color above — on a dark tooltip
// background that left every number invisible. `itemStyle`/`labelStyle` are the props that
// actually reach those inner elements.
const TOOLTIP_ITEM_STYLE = { color: TOOLTIP_STYLE.color };
const TOOLTIP_LABEL_STYLE = { color: TOOLTIP_STYLE.color };
const AXIS_TICK = { fontSize: 11, fill: CHART_MUTED };

/** Unstyled <b> defaults to accent2 — mirrors the original's `.da-text b { color: var(--acc2) }`. */
function RichRuns({ runs }: { runs: Run[] }) {
  return (
    <>
      {runs.map((run, i) =>
        run.bold ? (
          <b key={i} style={{ color: run.color ?? "var(--accent2)" }}>
            {run.text}
          </b>
        ) : (
          <span key={i}>{run.text}</span>
        )
      )}
    </>
  );
}

function fmt(n: number | null | undefined, digits = 1): string {
  if (n == null || n === 0) return "—";
  return n.toLocaleString("en-US", { maximumFractionDigits: digits, minimumFractionDigits: 0 });
}

/** Like fmt but never dashes a real zero — mirrors the original's fmtN(), used for Next-1..5 and usage-history values. */
function fmtN(n: number | null | undefined, digits = 1): string {
  if (n == null) return "—";
  return n.toLocaleString("en-US", { maximumFractionDigits: digits, minimumFractionDigits: 0 });
}

const PO_DUE_DATE_COLLAPSED_COUNT = 2;

/** "YYYY-MM-DD" parsed as a local date (not via `new Date(str)`, which reads it as UTC midnight
 *  and can shift a day in either direction depending on the viewer's timezone offset). */
function formatPoDueDate(dateStr: string): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  return thaiDateShort(new Date(y, m - 1, d));
}

function PoDueDatesList({ rows }: { rows: PoDueDateRow[] }) {
  const [expanded, setExpanded] = useState(false);
  if (rows.length === 0) return null;

  const visible = expanded ? rows : rows.slice(0, PO_DUE_DATE_COLLAPSED_COUNT);
  const hidden = rows.slice(PO_DUE_DATE_COLLAPSED_COUNT);
  const hiddenTotal = hidden.reduce((s, r) => s + r.qty, 0);

  return (
    <div className="po-due-dates">
      {visible.map((r) => (
        <Fragment key={r.date ?? "none"}>
          <span className="po-due-date-label" style={r.date === null ? { color: "var(--warning)" } : undefined}>
            {r.date ? formatPoDueDate(r.date) : tr("ไม่ระบุวันที่", "No date")}
          </span>
          <span className="po-due-date-qty">{fmtN(r.qty, 0)}</span>
        </Fragment>
      ))}
      {!expanded && hidden.length > 0 && (
        <button type="button" className="po-due-date-toggle" onClick={() => setExpanded(true)}>
          <span>+{hidden.length} {tr("วันอื่น", "more dates")}</span>
          <span>{fmtN(hiddenTotal, 0)}</span>
        </button>
      )}
      {expanded && hidden.length > 0 && (
        <button
          type="button"
          className="po-due-date-toggle po-due-date-toggle-collapse"
          onClick={() => setExpanded(false)}
        >
          ▲ {tr("ย่อ", "Less")}
        </button>
      )}
    </div>
  );
}

const STATUS_DASHBOARD: Record<string, { label: [string, string]; color: string }> = {
  DANGER: { label: ["วิกฤต", "Critical"], color: "var(--danger)" },
  WARN: { label: ["ระวัง", "Warning"], color: "var(--warning)" },
  OK: { label: ["ปกติ", "OK"], color: "var(--success)" },
};

const DEFAULT_WIDTH = 520;
// No practical floor on shrinking — 40px is just a technical safety minimum (matches the
// items table's own column-resize floor) so the resizer never shrinks to an ungrabbable sliver.
const MIN_WIDTH = 40;
const MAX_WIDTH = 900;

export default function ItemDetailPanel({ itemId, onClose }: { itemId: number; onClose: () => void }) {
  useLang();
  const [collapsed, setCollapsed] = useState(false);
  // Up to 40% of the window, so on a small screen the table keeps room for its frozen columns.
  const [width, setWidth] = useState(() => Math.min(DEFAULT_WIDTH, Math.round(window.innerWidth * 0.4)));
  const dragStart = useRef<{ x: number; width: number } | null>(null);
  const panelRef = useRef<HTMLElement>(null);
  const { data: item, isLoading } = useQuery({
    queryKey: ["item", itemId],
    queryFn: () => getItem(itemId),
  });
  const { data: history } = useQuery({
    queryKey: ["item-history", itemId],
    queryFn: () => getItemHistory(itemId),
  });

  // Sandbox-only "what if this PR arrives" input — never saved, never affects the real
  // Next-1..5 (which only ever move from a confirmed PO's Expected Receipt Date). Pre-fills
  // from the item's actual PR qty (so you don't retype it) but stays freely editable to try
  // other quantities — only this local value drives the preview below.
  const [whatIfPr, setWhatIfPr] = useState("");
  useEffect(() => {
    setWhatIfPr(item?.prQtyCurrent != null ? String(item.prQtyCurrent) : "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item?.id, item?.prQtyCurrent]);

  useEffect(() => {
    function onMouseMove(e: MouseEvent) {
      if (!dragStart.current) return;
      const delta = dragStart.current.x - e.clientX;
      setWidth(Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, dragStart.current.width + delta)));
    }
    function onMouseUp() {
      if (dragStart.current) {
        dragStart.current = null;
        document.body.style.cursor = "";
        document.body.style.userSelect = "";
        // Restore the collapse/expand width transition now that the drag (which must stay
        // transition-free to avoid the panel rubber-banding behind the cursor) has ended.
        if (panelRef.current) panelRef.current.style.transitionProperty = "";
      }
    }
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
    return () => {
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
    };
  }, []);

  function onResizeMouseDown(e: React.MouseEvent) {
    dragStart.current = { x: e.clientX, width };
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    if (panelRef.current) panelRef.current.style.transitionProperty = "none";
  }

  if (collapsed) {
    return (
      <aside ref={panelRef} className="detail-panel detail-panel-collapsed">
        <button type="button" className="detail-panel-toggle" onClick={() => setCollapsed(false)} title={tr("ขยาย", "Expand")} aria-label={tr("ขยายแผงรายละเอียด", "Expand the details panel")}>
          <ChevronsLeft size={16} strokeWidth={1.8} />
        </button>
      </aside>
    );
  }

  return (
    <aside ref={panelRef} className="detail-panel" style={{ width }}>
      <div className="detail-panel-resizer" onMouseDown={onResizeMouseDown} />
      <div className="detail-panel-scroll">
      <div className="detail-panel-header">
        <div className="dph-main">
          <div className="dph-row">
            <h2>{item?.itemNoRaw ?? "..."}</h2>
            {item && <StatusBadge status={item.calcStatus} />}
            {item?.class && <span className="dph-pill">{item.class}</span>}
            {item?.category && <span className="dph-pill">{item.category}</span>}
          </div>
          {item?.description && <div className="dph-desc">{item.description}</div>}
        </div>
        <div className="detail-panel-header-actions">
          <button type="button" className="icon-only" onClick={() => setCollapsed(true)} title={tr("หุบแผง", "Collapse panel")} aria-label={tr("หุบแผง", "Collapse panel")}>
            <ChevronsRight size={16} strokeWidth={1.8} />
          </button>
          <button type="button" className="icon-only" onClick={onClose} title={tr("ปิด", "Close")} aria-label={tr("ปิด", "Close")}>
            <X size={16} strokeWidth={1.8} />
          </button>
        </div>
      </div>
      {item && (
        <nav className="dp-jump" aria-label={tr("ไปยังส่วน", "Jump to section")}>
          {SECTIONS.map(([id, th, en]) => (
            <button
              type="button"
              key={id}
              onClick={() => panelRef.current?.querySelector(`#${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" })}
            >
              {tr(th, en)}
            </button>
          ))}
        </nav>
      )}

      {isLoading && <p>Loading...</p>}

      {item && (() => {
        const a = analyzeItem(item);
        const narrative = buildNarrative(item, a);
        const suggestions = buildSuggestions(item, a);
        const planReasons = buildPlanReasons(item, a);
        const maxAbsNext = Math.max(...a.next.map((v) => Math.abs(v)), item.sumMin ?? 0, 1);
        const usageChartData = item.usageHistory.map((h) => ({
          monthIndex: h.monthIndex,
          qty: h.qty,
        }));
        const forecastChartData = a.next.map((v, i) => ({
          label: thaiMonthLabel(i),
          value: v,
        }));

        const whatIfPrQty = Number(whatIfPr) || 0;
        const whatIfNext = whatIfPrQty > 0 ? computeWhatIfNext(a.next, item.leadTimeDays, whatIfPrQty) : null;
        const whatIfBucketMonth = whatIfBucket(item.leadTimeDays);

        const hasPoDueDates = item.poDueDates.length > 0;

        const fields: Array<[string, string]> = [
          ["No.", item.itemNoRaw],
          ["Description", item.description ?? "-"],
          ["Class", item.class ?? "-"],
          ["Category", item.category ?? "-"],
          ["Dimension", item.dimension ?? "-"],
          ["Vendor", item.vendor ?? "-"],
          ["Pur. Price", `฿${fmt(item.purchasePrice, 2)}`],
          ["Unit Cost", item.unitCost != null ? `฿${fmt(item.unitCost, 2)}` : "-"],
          ["PO N0", fmtN(item.poQty, 0)],
          ["Stock N0", fmtN(item.stockQty, 0)],
          ["BO QTY", fmtN(item.backorderQty, 0)],
          ...item.yearlySales.map((y): [string, string] => [`${y.year}`, fmt(y.qty, 0)]),
          ...item.usageHistory.map((h): [string, string] => [
            `M-${12 - h.monthIndex} ${thaiMonthLabel(h.monthIndex - 12)}`,
            fmtN(h.qty, 0),
          ]),
          [tr("รวม 12 เดือน", "12-month total"), fmt(item.usageHistory.slice(0, 12).reduce((s, h) => s + h.qty, 0), 0)],
          ["AVG/M", fmt(item.avgMonth, 1)],
          ["Lead Time", `${item.leadTimeDays ?? "—"} ${tr("วัน", "days")}`],
          ["Min usage", fmt(item.minUsage, 0)],
          ["Max usage", fmt(item.maxUsage, 0)],
          ["New MIN.ST", fmt(item.recommendedMin, 1)],
          ["Old MIN", fmt(item.oldMin, 0)],
          ["Sum MIN ✦", fmt(item.sumMin, 0)],
          ["PR qty suggested (calc.)", fmt(item.prQtySuggested, 0)],
          ["PR qty current", fmt(item.prQtyCurrent, 0)],
          ...([0, 1, 2, 3, 4, 5] as const).map((n): [string, string] => [
            `Next-${n} ${thaiMonthLabel(n)}`,
            fmtN(a.next[n], 1),
          ]),
          ["Remark", item.remark ?? "-"],
          ["For Model", item.forModel ?? "-"],
        ];

        return (
          <div className="detail-panel-body">
            <span id="sec-overview" className="dp-anchor" />
            {item.description2 &&
              (() => {
                const rep = splitReplacement(item.description2);
                return (
                  <div className="desc2-line">
                    <span>Description 2: </span>
                    {rep ? (
                      <>
                        {rep.head}
                        <b>{rep.code}</b>
                        {rep.tail}
                      </>
                    ) : (
                      item.description2
                    )}
                  </div>
                );
              })()}
            {item.isStale && (
              <div
                style={{
                  margin: "0 0 0.75rem",
                  padding: "0.5rem 0.7rem",
                  background: "color-mix(in srgb, var(--warning) 12%, transparent)",
                  border: "1px solid color-mix(in srgb, var(--warning) 30%, transparent)",
                  borderRadius: 6,
                  fontSize: "0.8rem",
                  color: "var(--warning)",
                }}
              >
                <AlertTriangle size={14} strokeWidth={2} style={{ verticalAlign: "-2px" }} aria-hidden />{" "}
                {tr(
                  "รายการนี้ไม่พบในไฟล์ import ล่าสุด — ตัวเลข Stock/คาดการณ์ด้านล่างอาจไม่เป็นปัจจุบัน",
                  "This item isn't in the latest import file — the stock and forecast figures below may be out of date"
                )}
              </div>
            )}
            <div className="detail-chips">
              <span className="chip">
                <span className="chip-label">Lead</span>
                <span className="chip-value" style={{ color: "var(--warning)" }}>
                  {item.leadTimeDays ?? "—"} {tr("วัน", "days")}
                </span>
              </span>
              <span className="chip">
                <span className="chip-label">Vendor</span>
                <span className="chip-value" style={{ color: "var(--text-muted2)" }}>{item.vendor ?? "—"}</span>
              </span>
              {(() => {
                const months = provisionMonths(item.provisionStatus);
                if (months === null) return null;
                return (
                  <span className="chip">
                    <span className="chip-label">Provision</span>
                    <span className={`prov-badge tone-${provisionTone(months)}`}>{provisionLongLabel(months)}</span>
                  </span>
                );
              })()}
            </div>

            <div className="detail-kpis">
              <div className="kpi">
                <span className="kpi-label"><Truck size={13} strokeWidth={2} aria-hidden /> PO N0</span>
                <span className="kpi-value" style={{ color: "var(--accent2)" }}>{fmtN(item.poQty, 0)}</span>
                {hasPoDueDates ? (
                  <PoDueDatesList key={item.id} rows={item.poDueDates} />
                ) : (
                  <span className="kpi-sub">{tr("PO ค้างรับ", "Open PO")}</span>
                )}
              </div>
              <div className="kpi">
                <span className="kpi-label"><Warehouse size={13} strokeWidth={2} aria-hidden /> Stock N0</span>
                <span className="kpi-value" style={{ color: "var(--accent)" }}>{fmtN(item.stockQty, 0)}</span>
                <span className="kpi-sub">{tr("สต็อกที่สาขาใหญ่", "Stock at head office")}</span>
              </div>
              <div className="kpi">
                <span className="kpi-label"><ShoppingBag size={13} strokeWidth={2} aria-hidden /> Sale Order</span>
                <span className="kpi-value" style={{ color: "var(--warning)" }}>
                  {fmtN(item.backorderQty, 0)}
                </span>
                <span className="kpi-sub">{tr("ยอดจองค้างส่ง", "Reserved, not yet shipped")}</span>
              </div>
              <div className="kpi">
                <span className="kpi-label">
                  <TrendingUp size={13} strokeWidth={2} aria-hidden /> AVG/M
                  {item.avgMonth6 != null && (
                    <span style={{ color: "var(--accent2)" }} title={tr("ค่าเฉลี่ย 6 เดือน — ใช้คำนวณ NEXT-0..5", "6-month average — used for NEXT-0..5")}>
                      {" "}
                      · 6M: {fmt(item.avgMonth6, 1)}
                    </span>
                  )}
                </span>
                <span className="kpi-value">{fmt(item.avgMonth, 1)}</span>
                <span className="kpi-sub">
                  Lead Time: {item.leadTimeDays ?? "—"} {tr("วัน", "days")}
                </span>
              </div>
              <div className="kpi">
                <span className="kpi-label"><Target size={13} strokeWidth={2} aria-hidden /> Sum MIN</span>
                <span className="kpi-value" style={{ color: "var(--accent)" }}>{fmt(item.sumMin, 0)}</span>
                <span className="kpi-sub">Old MIN: {fmt(item.oldMin, 0)}</span>
              </div>
              <div className="kpi">
                <span className="kpi-label"><Activity size={13} strokeWidth={2} aria-hidden /> {tr("สถานะ", "Status")}</span>
                <span
                  className="kpi-value"
                  style={{
                    color: STATUS_DASHBOARD[item.calcStatus ?? "OK"]?.color,
                    fontSize: "0.8125rem",
                  }}
                >
                  {tr(...STATUS_DASHBOARD[item.calcStatus ?? "OK"].label)}
                </span>
                <span className="kpi-sub">PR: {item.prQtyCurrent ? fmt(item.prQtyCurrent, 0) : "—"}</span>
              </div>
            </div>

            <span id="sec-charts" className="dp-anchor" />
            <div className="detail-charts-grid">
              <section className="detail-chart-card">
                <h3>{tr("ยอดขาย 13 เดือน", "Sales, 13 months")}</h3>
                <ResponsiveContainer width="100%" height={160}>
                  <AreaChart data={usageChartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke={CHART_GRID} />
                    <XAxis
                      dataKey="monthIndex"
                      tick={AXIS_TICK}
                      tickFormatter={(v: number) => thaiMonthLabel(v - 12)}
                    />
                    <YAxis tick={AXIS_TICK} />
                    <Tooltip
                      contentStyle={TOOLTIP_STYLE}
                      itemStyle={TOOLTIP_ITEM_STYLE}
                      labelStyle={TOOLTIP_LABEL_STYLE}
                      labelFormatter={(v) => thaiMonthLabel(Number(v) - 12)}
                    />
                    <Area
                      type="monotone"
                      dataKey="qty"
                      stroke={CHART_ACCENT}
                      fill={CHART_ACCENT}
                      fillOpacity={0.15}
                      isAnimationActive={false}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </section>

              <section className="detail-chart-card">
                <h3>{tr("พยากรณ์ NEXT-0..5 vs SUM MIN", "Forecast NEXT-0..5 vs SUM MIN")}</h3>
                <ResponsiveContainer width="100%" height={160}>
                  <BarChart data={forecastChartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke={CHART_GRID} />
                    <XAxis dataKey="label" tick={AXIS_TICK} />
                    <YAxis tick={AXIS_TICK} />
                    <Tooltip
                      contentStyle={TOOLTIP_STYLE}
                      itemStyle={TOOLTIP_ITEM_STYLE}
                      labelStyle={TOOLTIP_LABEL_STYLE}
                      formatter={(v) => (typeof v === "number" ? v.toFixed(2) : v)}
                    />
                    <Bar dataKey="value" activeBar={false} isAnimationActive={false}>
                      {forecastChartData.map((d, i) => (
                        <Cell key={i} fill={item.sumMin != null && d.value < item.sumMin ? CHART_DANGER : CHART_OK} />
                      ))}
                    </Bar>
                    {item.sumMin != null && (
                      <ReferenceLine y={item.sumMin} stroke={CHART_DANGER} strokeDasharray="4 4" label={{ value: "MIN", position: "insideTopRight", fontSize: 11, fill: "var(--danger)" }} />
                    )}
                  </BarChart>
                </ResponsiveContainer>
              </section>

              <section className="detail-chart-card">
                <h3>{tr("ยอดขายรายปี", "Yearly sales")}</h3>
                <ResponsiveContainer width="100%" height={140}>
                  <BarChart data={item.yearlySales.map((y) => ({ year: y.year, qty: y.qty }))}>
                    <CartesianGrid strokeDasharray="3 3" stroke={CHART_GRID} />
                    <XAxis dataKey="year" tick={AXIS_TICK} />
                    <YAxis tick={AXIS_TICK} />
                    <Tooltip contentStyle={TOOLTIP_STYLE} itemStyle={TOOLTIP_ITEM_STYLE} labelStyle={TOOLTIP_LABEL_STYLE} />
                    <Bar dataKey="qty" fill={CHART_ACCENT} activeBar={false} isAnimationActive={false} />
                  </BarChart>
                </ResponsiveContainer>
              </section>

              <section className="detail-chart-card">
                <h3>NEXT-0→5 vs SUM MIN</h3>
                <div className="whatif-pr-row">
                  <label htmlFor="whatif-pr-input">{tr("PR qty (ทดลอง)", "PR qty (what-if)")}</label>
                  <input
                    id="whatif-pr-input"
                    type="number"
                    min={0}
                    placeholder={tr("พิมพ์จำนวน เช่น 100", "Enter a quantity, e.g. 100")}
                    value={whatIfPr}
                    onChange={(e) => setWhatIfPr(e.target.value)}
                    onFocus={(e) => e.target.select()}
                    onKeyDown={(e) => {
                      if (e.key === "ArrowUp" || e.key === "ArrowDown") e.preventDefault();
                    }}
                  />
                </div>
                <p className="whatif-pr-hint">
                  {whatIfPrQty > 0
                    ? tr(
                        `ถ้า PR ${fmtN(whatIfPrQty, 0)} หน่วยนี้เข้าจริง จะถึงมือประมาณ Next-${whatIfBucketMonth} (ตาม Lead Time ${item.leadTimeDays ?? "—"} วัน) — ค่า Next-0..5 จริงยังไม่เปลี่ยน จนกว่าจะมี PO ยืนยันจริง`,
                        `If a PR of ${fmtN(whatIfPrQty, 0)} units really arrives, it lands around Next-${whatIfBucketMonth} (lead time ${item.leadTimeDays ?? "—"} days) — the real Next-0..5 don't change until a PO is confirmed`
                      )
                    : tr(
                        "พิมพ์จำนวน PR เพื่อดูตัวอย่างผลกระทบต่อ Next-0..5 (ไม่บันทึกจริง)",
                        "Enter a PR quantity to preview its effect on Next-0..5 (nothing is saved)"
                      )}
                </p>
                <div className="next-bar-list">
                  <div className="next-bar-header">
                    <span>{tr("เดือน", "Month")}</span>
                    <span>{tr("Stock คาด", "Projected stock")}</span>
                  </div>
                  {a.next.map((val, i) => {
                    const tone = nextCellTone(val, item.sumMin);
                    const widthPct = Math.max(0, Math.min(100, (val / maxAbsNext) * 100));
                    return (
                      <div className="next-bar-row" key={i}>
                        <span className="next-bar-label">
                          {thaiMonthLabel(i)}
                        </span>
                        <div className="next-bar-track">
                          <div className={`next-bar-fill tone-${tone}`} style={{ width: `${widthPct}%` }} />
                        </div>
                        <span className={`next-bar-value tone-${tone}`}>{fmtN(val, 1)}</span>
                        {whatIfNext && (
                          <span className={`next-bar-whatif tone-${nextCellTone(whatIfNext[i], item.sumMin)}`}>
                            → {fmtN(whatIfNext[i], 1)}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
                <p className="next-bar-footer">
                  Sum MIN: {fmt(item.sumMin, 0)} · Old MIN: {fmt(item.oldMin, 0)} · New MIN:{" "}
                  {fmt(item.recommendedMin, 1)}
                </p>
              </section>
            </div>

            <span id="sec-plan" className="dp-anchor" />
            <section className="plan-card">
              <h3 className="plan-card-title">
                <ClipboardCheck size={16} strokeWidth={2} aria-hidden /> {tr("แผนการสั่งซื้อที่แนะนำ", "Recommended order plan")}
              </h3>

              {a.triggerMonth >= 0 ? (
                <>
                  <div className={`plan-banner tone-${a.urgency.tone}`}>
                    <div>
                      <div className="plan-banner-label">{tr("สถานะ", "Status")}</div>
                      <div className={`plan-banner-value tone-${a.urgency.tone}`}>{a.urgency.label}</div>
                    </div>
                    <div className="plan-banner-due">
                      <div className="plan-banner-label">{tr("ต้องสั่งภายใน", "Order by")}</div>
                      <div className={`plan-banner-value tone-${a.urgency.tone}`}>
                        {a.daysToOrder <= 0
                          ? tr("ทันที!", "Now!")
                          : item.mustOrderByDate
                            ? `${thaiDateShort(new Date(item.mustOrderByDate))} (${a.daysToOrder} ${tr("วัน", "days")})`
                            : "-"}
                      </div>
                    </div>
                  </div>
                  <div className="plan-kpis">
                    <div className="kpi">
                      <span className="kpi-label">{tr("จำนวนที่ควรสั่ง", "Quantity to order")}</span>
                      <span className={`kpi-value tone-${a.urgency.tone}`}>{fmtN(a.recommendedOrderQty, 0)}</span>
                      <span className="kpi-sub">
                        {tr("หน่วย", "units")}
                        {item.packingRule?.active ? tr(` (คูณของ ${item.packingRule.multipleOf})`, ` (multiple of ${item.packingRule.multipleOf})`) : ""}
                      </span>
                    </div>
                    <div className="kpi">
                      <span className="kpi-label">{tr("เดือนที่ Stock ต่ำกว่า MIN", "Month stock drops below MIN")}</span>
                      <span className="kpi-value tone-danger">
                        {a.triggerMonthLabel}
                      </span>
                      <span className="kpi-sub">
                        {fmtN(a.triggerValue, 1)} &lt; {fmt(item.sumMin, 0)}
                      </span>
                    </div>
                    <div className="kpi">
                      <span className="kpi-label">{tr("มูลค่าประมาณ", "Estimated value")}</span>
                      <span className="kpi-value tone-warn">
                        {(item.purchasePrice ?? 0) > 0 ? `฿${fmt(a.estimatedValue, 0)}` : "—"}
                      </span>
                      <span className="kpi-sub">
                        {(item.purchasePrice ?? 0) > 0 ? tr(`@฿${fmt(item.purchasePrice, 2)}/หน่วย`, `@฿${fmt(item.purchasePrice, 2)}/unit`) : tr("ไม่มีราคา", "No price")}
                      </span>
                    </div>
                  </div>
                  <div className="plan-timeline-label">{tr("ไทม์ไลน์", "Timeline")}</div>
                  <div className="plan-timeline">
                    {([0, 1, 2, 3, 4, 5] as const).map((n) => {
                      const isTrigger = n === a.triggerMonth;
                      const belowMin = item.sumMin != null && item.sumMin > 0 && a.next[n] < item.sumMin;
                      const cls = isTrigger ? "trigger" : belowMin ? "below" : "above";
                      return (
                        <div key={n} className={`timeline-tab ${cls}`}>
                          {thaiMonthLabel(n)}
                          {isTrigger ? " ⚠" : ""}
                        </div>
                      );
                    })}
                  </div>
                  <p className="plan-summary">
                    <Flag size={13} strokeWidth={2} style={{ verticalAlign: "-2px" }} aria-hidden /> {tr("ต้องสั่งวันที่:", "Order by:")}{" "}
                    <b className={`tone-${a.urgency.tone}`}>
                      {item.mustOrderByDate ? thaiDateShort(new Date(item.mustOrderByDate)) : "-"}
                    </b>{" "}
                    | Lead: <b>{item.leadTimeDays ?? "—"} {tr("วัน", "days")}</b> | {tr("Stock ต่ำกว่า MIN:", "Below MIN in:")}{" "}
                    <b className="tone-danger">{a.triggerMonthLabel}</b>
                  </p>
                  <div className="plan-reasons">
                    <h4>{tr("เหตุผลที่ควรสั่ง", "Why order")}</h4>
                    {planReasons.map((runs, i) => (
                      <div className={`reason-line tone-${a.urgency.tone}`} key={i}>
                        <RichRuns runs={runs} />
                      </div>
                    ))}
                  </div>
                </>
              ) : (
                <p className="plan-ok">
                  <CheckCircle2 size={15} strokeWidth={2} style={{ verticalAlign: "-3px" }} aria-hidden />{" "}
                  {tr(
                    "สถานะปกติ — ไม่มีความจำเป็นต้องสั่งซื้อในช่วงเดือนนี้ถึง 5 เดือนข้างหน้า",
                    "All good — no need to order this month or in the next 5 months"
                  )}
                </p>
              )}

              {suggestions.length > 0 && (
                <div className="suggestion-list">
                  <h4>{tr("ข้อเสนอแนะ", "Suggestions")}</h4>
                  {suggestions.map((s, i) => (
                    <div className="suggestion-item" key={i}>
                      <span className="suggestion-icon">{s.icon}</span>
                      {s.text}
                    </div>
                  ))}
                </div>
              )}
            </section>

            <span id="sec-analysis" className="dp-anchor" />
            <section className="deep-analysis-card">
              <h3>
                <BrainCircuit size={16} strokeWidth={2} style={{ verticalAlign: "-3px" }} aria-hidden />{" "}
                {tr("วิเคราะห์แนวโน้มและเหตุผลการสั่งซื้อโดยละเอียด", "Detailed trend analysis and ordering rationale")}
              </h3>
              {narrative.map((sec) => (
                <div className="narrative-section" key={sec.title}>
                  <h4>{sec.title}</h4>
                  {sec.blocks.map((block, i) => {
                    if (block.kind === "subheading") {
                      return (
                        <div className="narrative-subheading" key={i}>
                          {block.text}
                        </div>
                      );
                    }
                    if (block.kind === "bullets") {
                      return (
                        <div className="narrative-bullets" key={i}>
                          {block.items.map((runs, j) => (
                            <div className="narrative-bullet" key={j}>
                              <RichRuns runs={runs} />
                            </div>
                          ))}
                        </div>
                      );
                    }
                    return (
                      <p key={i}>
                        <RichRuns runs={block.runs} />
                      </p>
                    );
                  })}
                </div>
              ))}
            </section>

            <span id="sec-fields" className="dp-anchor" />
            <section className="field-grid-section">
              <h3>{tr("ข้อมูลอ้างอิงครบทุกช่อง", "All reference fields")}</h3>
              <div className="field-grid">
                {fields.map(([label, value], i) => (
                  <div className="field-card" key={i}>
                    <span className="field-label">{label}</span>
                    <span className="field-value">{value}</span>
                  </div>
                ))}
              </div>
            </section>

            <span id="sec-history" className="dp-anchor" />
            <section>
              <h3>{tr("ประวัติการแก้ไขล่าสุด", "Recent edits")}</h3>
              {history && history.length === 0 && <p>{tr("ยังไม่มีการแก้ไข", "No edits recorded yet.")}</p>}
              {history && history.length > 0 && (
                <ul className="history-list">
                  {history.slice(0, 10).map((entry) => (
                    <li key={entry.id}>
                      <strong>{entry.changedBy.displayName}</strong> {tr("แก้", "changed")} {entry.fieldName} {tr("จาก", "from")}{" "}
                      {entry.oldValue ?? "-"} {tr("เป็น", "to")} {entry.newValue ?? "-"} —{" "}
                      {new Date(entry.changedAt).toLocaleString(dateLocale())}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        );
      })()}
      </div>
    </aside>
  );
}
