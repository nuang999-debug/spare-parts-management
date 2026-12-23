import { useMemo } from "react";
import { Bar, BarChart, CartesianGrid, Cell, LabelList, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { ItemListRow } from "../api/items";
import { tr } from "../lib/i18n";
import { buildSummaryData, calcMonthsToNormal } from "../lib/summary";

const CHART_MUTED = "var(--text-muted2)";
const CHART_GRID = "var(--border)";
const GREEN = "var(--success)";
const RED = "var(--danger)";
const BLUE = "var(--accent2)";
const TOOLTIP_STYLE = {
  background: "var(--card)",
  border: "1px solid var(--border)",
  borderRadius: 6,
  fontSize: 12,
  color: "var(--text)",
};
const TOOLTIP_TEXT_STYLE = { color: TOOLTIP_STYLE.color };
const AXIS_TICK = { fontSize: 11, fill: CHART_MUTED };

function fmt(n: number): string {
  return n.toLocaleString("en-US", { maximumFractionDigits: 0 });
}

/** Total stock now and at each NEXT month against the Sum MIN total (parts with a Sum MIN only). */
export default function StockVsNextSection({ items }: { items: ItemListRow[] }) {
  const { totalStock, totalNext, sumMinTotal } = useMemo(() => buildSummaryData(items), [items]);

  const stockVsNext = [
    { label: tr("ปัจจุบัน", "Now"), value: totalStock, isCurrent: true },
    { label: "Next-0", value: totalNext[0], isCurrent: false },
    { label: "Next-1", value: totalNext[1], isCurrent: false },
    { label: "Next-2", value: totalNext[2], isCurrent: false },
    { label: "Next-3", value: totalNext[3], isCurrent: false },
    { label: "Next-4", value: totalNext[4], isCurrent: false },
    { label: "Next-5", value: totalNext[5], isCurrent: false },
  ].map((d) => ({ ...d, pct: sumMinTotal > 0 ? ((d.value - sumMinTotal) / sumMinTotal) * 100 : 0 }));

  function StockVsNextPctLabel(props: { x?: string | number; y?: string | number; width?: string | number; index?: number }) {
    const x = Number(props.x ?? 0);
    const y = Number(props.y ?? 0);
    const width = Number(props.width ?? 0);
    const index = props.index ?? 0;
    if (sumMinTotal <= 0) return null;
    const pct = stockVsNext[index]?.pct ?? 0;
    return (
      <text x={x + width / 2} y={y - 6} textAnchor="middle" fontSize={11} fontWeight={700} fill={pct >= 0 ? GREEN : RED}>
        {pct >= 0 ? "+" : ""}
        {pct.toFixed(0)}%
      </text>
    );
  }
  const eta = calcMonthsToNormal(totalStock, totalNext, sumMinTotal);
  const curPct = sumMinTotal > 0 ? ((totalStock - sumMinTotal) / sumMinTotal) * 100 : 0;

  return (
    <div className="sum-sec">
      <div className="sum-sec-hd">
        {tr("📐 Stock ปัจจุบัน vs คาดการณ์ Next-0..5 (รวมทั้งหมด)", "📐 Current stock vs forecast Next-0..5 (all items)")}
      </div>
      <div className="sum-sec-bd">
        <ResponsiveContainer width="100%" height={200}>
          <BarChart data={stockVsNext} margin={{ top: 24 }}>
            <CartesianGrid strokeDasharray="3 3" stroke={CHART_GRID} />
            <XAxis dataKey="label" tick={AXIS_TICK} />
            <YAxis tick={AXIS_TICK} />
            <Tooltip
              contentStyle={TOOLTIP_STYLE}
              itemStyle={TOOLTIP_TEXT_STYLE}
              labelStyle={TOOLTIP_TEXT_STYLE}
              formatter={(v) => (typeof v === "number" ? v.toFixed(2) : v)}
            />
            {sumMinTotal > 0 && (
              <ReferenceLine y={sumMinTotal} stroke={RED} strokeDasharray="4 4" label="SUM MIN" />
            )}
            <Bar dataKey="value" activeBar={false}>
              {stockVsNext.map((d, i) => (
                <Cell key={i} fill={d.isCurrent ? BLUE : d.value < sumMinTotal ? RED : GREEN} />
              ))}
              <LabelList dataKey="value" content={StockVsNextPctLabel} />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
        <div id="inv-bar-summary">
          <p style={{ fontSize: "0.85rem" }}>
            {sumMinTotal > 0 ? (
              <>
                {curPct >= 0 ? "+" : ""}
                {curPct.toFixed(1)}% ({curPct >= 0 ? tr("สูงกว่า", "above") : tr("ต่ำกว่า", "below")} SUM MIN) — {fmt(totalStock)} /{" "}
                {fmt(sumMinTotal)}
              </>
            ) : (
              "-"
            )}
          </p>
          {totalStock >= sumMinTotal ? (
            <p style={{ color: GREEN }}>{tr("✅ อยู่ในระดับปกติแล้ว", "✅ Already at a normal level")}</p>
          ) : eta?.found ? (
            <p style={{ color: "var(--warning)" }}>
              📅 {eta.label} (~{eta.monthIdx} {tr("เดือน", "months")})
            </p>
          ) : (
            <p style={{ color: RED }}>{tr("⚠️ เกิน 5 เดือนข้างหน้า", "⚠️ More than 5 months ahead")}</p>
          )}
        </div>
      </div>
    </div>
  );
}
