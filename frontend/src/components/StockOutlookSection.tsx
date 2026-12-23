import { useMemo } from "react";
import { Bar, BarChart, CartesianGrid, Cell, LabelList, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { ItemListRow } from "../api/items";
import { tr } from "../lib/i18n";
import { findSalesSpike } from "../lib/salesSpike";
import { EXCESS_MONTHS } from "../lib/stockCover";
import { thaiMonthLabel } from "../lib/thaiMonths";

// Overall stock adequacy for the parts with a Sum MIN. One bulk order can lift the whole group's
// AVG/M6, so the headline leaves one-off spikes out and the as-calculated figures sit beside it.

const AXIS_TICK = { fontSize: 11, fill: "var(--text-muted2)" };
const TOOLTIP_STYLE = { background: "var(--card)", border: "1px solid var(--border)", borderRadius: 6, fontSize: 12, color: "var(--text)" };
const TOOLTIP_TEXT_STYLE = { color: "var(--text)" };

const fmt = (n: number, digits = 0) => n.toLocaleString("en-US", { maximumFractionDigits: digits });
const monthName = (n: number) => `NEXT-${n} (${thaiMonthLabel(n)})`;

function buildOutlook(items: ItemListRow[]) {
  const planned = items.filter((d) => (d.sumMin ?? 0) > 0);
  const sum = (pick: (d: ItemListRow) => number | null) => planned.reduce((a, d) => a + (pick(d) ?? 0), 0);

  let spikeParts = 0;
  let spikeExtra = 0; // pcs/month that spikes add to the group's AVG/M6
  for (const d of planned) {
    const spike = findSalesSpike(d.usageHistory);
    if (!spike) continue;
    spikeParts += 1;
    spikeExtra += (d.avgMonth6 ?? 0) - spike.usual;
  }

  const stock = sum((d) => d.stockQty);
  const sales = sum((d) => d.avgMonth6);
  const raw = [sum((d) => d.next0), sum((d) => d.next1), sum((d) => d.next2), sum((d) => d.next3), sum((d) => d.next4), sum((d) => d.next5)];
  const leads = planned.map((d) => d.leadTimeDays ?? 0).filter((v) => v > 0);
  return {
    stock,
    sumMin: sum((d) => d.sumMin),
    leadDays: leads.length ? leads.reduce((a, v) => a + v, 0) / leads.length : 0,
    danger: planned.filter((d) => d.calcStatus === "DANGER").length,
    warn: planned.filter((d) => d.calcStatus === "WARN").length,
    spikeParts,
    // What NEXT-n must have added before subtracting sales: the open PO due in that month.
    po: raw.map((v, n) => Math.max(0, Math.round(v - (n === 0 ? stock : raw[n - 1]) + sales))),
    raw: { sales, next: raw },
    // NEXT-n subtracts AVG/M6 n+1 times, so give the spike's share back the same number of times.
    usual: { sales: sales - spikeExtra, next: raw.map((v, n) => v + spikeExtra * (n + 1)) },
  };
}

function ValueLabel(props: { x?: string | number; y?: string | number; width?: string | number; height?: string | number; value?: unknown }) {
  const v = Number(props.value ?? 0);
  const y = Number(props.y ?? 0);
  const height = Number(props.height ?? 0);
  const ty = v < 0 ? Math.max(y, y + height) + 13 : Math.min(y, y + height) - 5;
  return (
    <text x={Number(props.x ?? 0) + Number(props.width ?? 0) / 2} y={ty} textAnchor="middle" fontSize={11} fontWeight={600} fill="var(--text)">
      {fmt(v)}
    </text>
  );
}

/** Month name with the PO arriving and the sales leaving that month, i.e. why the bar moved. */
function MonthTick(props: { x?: string | number; y?: string | number; index?: number; labels: string[]; po: number[]; sales: number }) {
  const x = Number(props.x ?? 0);
  const y = Number(props.y ?? 0);
  const i = props.index ?? 0;
  const po = props.po[i - 1] ?? 0;
  return (
    <g fontSize={11} textAnchor="middle">
      <text x={x} y={y + 12} fill="var(--text)" fontWeight={600}>
        {props.labels[i]}
      </text>
      {i > 0 && (
        <>
          <text x={x} y={y + 28} fill={po > 0 ? "var(--success)" : "var(--warning)"}>
            {po > 0 ? tr(`PO เข้า +${fmt(po)}`, `PO in +${fmt(po)}`) : tr("ไม่มี PO เข้า", "No PO due")}
          </text>
          <text x={x} y={y + 43} fill="var(--text-muted2)">
            {tr(`ขาย −${fmt(props.sales)}`, `Sales −${fmt(props.sales)}`)}
          </text>
        </>
      )}
    </g>
  );
}

export default function StockOutlookSection({ items }: { items: ItemListRow[] }) {
  const o = useMemo(() => buildOutlook(items), [items]);

  const cover = o.usual.sales > 0 ? o.stock / o.usual.sales : null;
  const rawCover = o.raw.sales > 0 ? o.stock / o.raw.sales : null;
  const leadMonths = o.leadDays / 30;
  const vsMin = o.sumMin > 0 ? ((o.stock - o.sumMin) / o.sumMin) * 100 : 0;
  const firstBelow = o.usual.next.findIndex((v) => v < o.sumMin);
  const firstOut = o.usual.next.findIndex((v) => v < 0);
  const rawBelow = o.raw.next.findIndex((v) => v < o.sumMin);
  // An order takes ~leadMonths to arrive, so it is due that long before the dip.
  const orderBy = firstBelow === -1 ? null : Math.floor(firstBelow - leadMonths);

  let verdict: { text: string; tone: string };
  if (cover === null) verdict = { text: tr("ไม่มียอดขาย", "No sales"), tone: "var(--text-muted)" };
  else if (cover < leadMonths) verdict = { text: tr("ไม่พอ: จะหมดก่อนของใหม่มาถึง", "Too low: runs out before new stock arrives"), tone: "var(--danger)" };
  else if (cover < leadMonths + 1) verdict = { text: tr("พอดี: เหลือเผื่อไม่ถึง 1 เดือน", "Tight: under a month of margin"), tone: "var(--warning)" };
  else if (cover <= EXCESS_MONTHS) verdict = { text: tr("เหมาะสม: ไม่มากเกินไป", "Healthy: not too much"), tone: "var(--success)" };
  else verdict = { text: tr("มากเกินไป", "Too much"), tone: "var(--danger)" };

  const hasSpikes = o.spikeParts > 0;
  const chart = [
    { label: tr("ตอนนี้", "Now"), usual: o.stock, raw: o.stock },
    ...o.usual.next.map((v, n) => ({ label: `NEXT-${n} ${thaiMonthLabel(n)}`, usual: v, raw: o.raw.next[n] })),
  ];
  const tone = (v: number) => (v < 0 ? "var(--chart-bad)" : v < o.sumMin ? "var(--chart-warn)" : "var(--chart-good)");

  return (
    <div className="sum-sec">
      <div className="sum-sec-hd">{tr("📐 ความเพียงพอของสต็อกโดยรวม (พาร์ทที่มี Sum MIN)", "📐 Overall stock adequacy (parts with a Sum MIN)")}</div>
      <div className="sum-sec-bd">
        <div className="sum-three" style={{ gridTemplateColumns: "repeat(4, minmax(0, 1fr))", marginBottom: "0.8rem" }}>
          <div className="mini-kc">
            <div className="sum-kl">{tr("Stock N0 รวม", "Total N0 stock")}</div>
            <div className="sum-kv" style={{ fontSize: "1rem" }}>{fmt(o.stock)}</div>
            <div className="mini-desc">
              {vsMin >= 0
                ? tr(`สูงกว่า Sum MIN รวม (${fmt(o.sumMin)}) ${fmt(vsMin)}%`, `${fmt(vsMin)}% above the Sum MIN total (${fmt(o.sumMin)})`)
                : tr(`ต่ำกว่า Sum MIN รวม (${fmt(o.sumMin)}) ${fmt(-vsMin)}%`, `${fmt(-vsMin)}% below the Sum MIN total (${fmt(o.sumMin)})`)}
            </div>
          </div>
          <div className="mini-kc">
            <div className="sum-kl">{tr("พอขายได้", "Stock lasts")}</div>
            <div className="sum-kv" style={{ fontSize: "1rem", color: verdict.tone }}>
              {cover === null ? "—" : `${fmt(cover, 1)} ${tr("เดือน", "months")}`}
            </div>
            <div className="mini-desc">
              {tr(`ที่ยอดขายปกติ ${fmt(o.usual.sales)} ชิ้น/เดือน`, `at usual sales of ${fmt(o.usual.sales)} pcs/month`)}
              {hasSpikes && rawCover !== null && tr(` · ถ้านับยอดผิดปกติด้วย ${fmt(rawCover, 1)} เดือน`, ` · ${fmt(rawCover, 1)} months with the spikes counted`)}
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

        <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", marginBottom: "0.2rem" }}>
          {tr("คาดการณ์สต็อกรวมสิ้นเดือน ถ้าไม่สั่งเพิ่ม (รวม PO ที่สั่งไว้แล้ว)", "Projected total stock at month end with no new orders (open POs included)")}
          {hasSpikes && tr(" · แท่งสี = ไม่นับยอดผิดปกติ · แท่งเทา = นับทั้งหมด", " · colored = without spikes · gray = as calculated")}
        </div>
        <div className="sales-chart">
          <ResponsiveContainer width="100%" height={265}>
            <BarChart data={chart} margin={{ top: 18, right: 8, bottom: 4 }} barGap={2}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
              <XAxis
                dataKey="label"
                interval={0}
                height={52}
                tick={(p: { x?: string | number; y?: string | number; index?: number }) => (
                  <MonthTick x={p.x} y={p.y} index={p.index} labels={chart.map((d) => d.label)} po={o.po} sales={o.usual.sales} />
                )}
              />
              <YAxis tick={AXIS_TICK} tickFormatter={(v: number) => fmt(v)} />
              <Tooltip
                contentStyle={TOOLTIP_STYLE}
                itemStyle={TOOLTIP_TEXT_STYLE}
                labelStyle={TOOLTIP_TEXT_STYLE}
                cursor={{ fill: "color-mix(in srgb, var(--accent2) 10%, transparent)" }}
                formatter={(v) => (typeof v === "number" ? fmt(v) : v)}
              />
              <ReferenceLine y={0} stroke="var(--text-muted)" />
              {o.sumMin > 0 && (
                <ReferenceLine
                  y={o.sumMin}
                  stroke="var(--danger)"
                  strokeDasharray="4 4"
                  label={{ value: `Sum MIN ${fmt(o.sumMin)}`, position: "insideTopRight", fontSize: 11, fill: "var(--danger)" }}
                />
              )}
              <Bar dataKey="usual" name={hasSpikes ? tr("ไม่นับยอดผิดปกติ", "Without spikes") : tr("สต็อก", "Stock")} isAnimationActive={false} maxBarSize={56}>
                {chart.map((d, i) => (
                  <Cell key={d.label} fill={i === 0 ? "var(--chart-1)" : tone(d.usual)} />
                ))}
                <LabelList dataKey="usual" content={ValueLabel} />
              </Bar>
              {hasSpikes && (
                <Bar dataKey="raw" name={tr("นับทั้งหมด", "As calculated")} fill="var(--flat)" fillOpacity={0.45} isAnimationActive={false} maxBarSize={56} />
              )}
            </BarChart>
          </ResponsiveContainer>
        </div>

        <div className="mini-desc">
          {tr("สต็อกสิ้นเดือน = สต็อกเดือนก่อน + PO เข้า − ขายเฉลี่ย", "Month-end stock = previous month + PO in − average sales")}
          {hasSpikes && tr(` · แท่งเทาใช้ PO ชุดเดียวกันแต่หักขาย ${fmt(o.raw.sales)}`, ` · gray bars use the same PO but subtract ${fmt(o.raw.sales)} in sales`)}
        </div>

        <div style={{ fontSize: "0.78rem", lineHeight: 1.6, marginTop: "0.5rem" }}>
          {firstBelow === -1 ? (
            <span style={{ color: "var(--success)" }}>
              {tr("✅ สต็อกรวมยังสูงกว่า Sum MIN ตลอดช่วง NEXT-0 ถึง NEXT-5", "✅ Total stock stays above the Sum MIN total through NEXT-5")}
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
                  ? tr(`ควรเปิด PR ภายใน ${thaiMonthLabel(0)} เพราะของใช้เวลาประมาณ ${fmt(leadMonths, 1)} เดือนกว่าจะมาถึง`, `raise PRs in ${thaiMonthLabel(0)}: orders take about ${fmt(leadMonths, 1)} months to arrive`)
                  : tr(`ควรเปิด PR ภายใน ${thaiMonthLabel(orderBy ?? 0)}`, `raise PRs by ${thaiMonthLabel(orderBy ?? 0)}`)}
              </strong>
            </>
          )}
          <div className="mini-desc">
            {hasSpikes &&
              tr(
                `ไม่นับยอดผิดปกติของ ${fmt(o.spikeParts)} พาร์ท (ขายพุ่งเดือนเดียว)${rawBelow !== -1 && rawBelow !== firstBelow ? ` ถ้านับด้วยจะต่ำกว่า Sum MIN ตั้งแต่ ${monthName(rawBelow)}` : ""} · สถานะและ NEXT ในตารางวางแผนยังนับทั้งหมด · `,
                `One-month spikes of ${fmt(o.spikeParts)} parts are left out${rawBelow !== -1 && rawBelow !== firstBelow ? `; counting them, the dip comes in ${monthName(rawBelow)}` : ""} · status and NEXT in the planning table still count them · `
              )}
            {tr(
              `ตัวเลขรวมทำให้พาร์ทที่ของเกินไปกลบพาร์ทที่ของขาด รายพาร์ท: วิกฤต (Next-0 < Sum MIN) ${o.danger} · ระวัง (Next-1 < Sum MIN) ${o.warn} ดูที่ปุ่ม "เฉพาะต้องสั่ง" ในตารางวางแผน`,
              `Totals let one part's surplus hide another's shortage. Per part: critical (Next-0 < Sum MIN) ${o.danger} · warning (Next-1 < Sum MIN) ${o.warn}, see "Must-order only" in the planning table`
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
