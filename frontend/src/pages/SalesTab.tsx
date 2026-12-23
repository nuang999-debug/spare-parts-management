import { useMemo, useState, type CSSProperties } from "react";
import { useQuery } from "@tanstack/react-query";
import { Bar, BarChart, CartesianGrid, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import * as XLSX from "xlsx";
import {
  getMonthTop,
  getNotInMin,
  getSalesSummary,
  salesKeys,
  type NotInMinItem,
  type SalesScope,
} from "../api/sales";
import { getLang, tr, useLang } from "../lib/i18n";
import { thaiMonthLabel, thaiMonthLabelTh } from "../lib/thaiMonths";
import StockCoverSection from "../components/StockCoverSection";

const CHART_MUTED = "var(--text-muted2)";
const CHART_GRID = "var(--border)";
const PART_COLOR = "var(--accent2)";
const MACHINE_COLOR = "var(--warning)";
const TOOLTIP_STYLE = { background: "var(--card)", border: "1px solid var(--border)", borderRadius: 6, fontSize: 12, color: "var(--text)" };
const TOOLTIP_TEXT = { color: "var(--text)" };
const AXIS_TICK = { fontSize: 11, fill: CHART_MUTED };
const CURRENT_MONTH = 12; // M-0, still incomplete — shown faded and left out of every average
// A month is flagged when it sells this many times the average of the other months.
const SPIKE_RATIO = 1.5;

function fmt(n: number, digits = 0): string {
  return n.toLocaleString("en-US", { maximumFractionDigits: digits });
}

function pct(n: number): string {
  return `${n >= 0 ? "+" : ""}${n.toFixed(0)}%`;
}

/** Two-digit year of monthIndex (0 = M-12 .. 12 = M-0), Buddhist era in Thai. */
function shortYear(monthIndex: number): string {
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() + monthIndex - 12);
  const y = getLang() === "en" ? d.getFullYear() : d.getFullYear() + 543;
  return String(y % 100).padStart(2, "0");
}

const monthLabel = (monthIndex: number) => `${thaiMonthLabel(monthIndex - 12)} ${shortYear(monthIndex)}`;

const th: CSSProperties = { padding: "0.3rem 0.5rem", fontWeight: 500, whiteSpace: "nowrap" };
const td: CSSProperties = { padding: "0.3rem 0.5rem", borderTop: "1px solid var(--border)", whiteSpace: "nowrap" };
const tdNum: CSSProperties = { ...td, textAlign: "right", fontFamily: "var(--font-mono)" };
const tdName: CSSProperties = { ...td, maxWidth: 260, overflow: "hidden", textOverflow: "ellipsis" };

function ScopeToggle({ scope, onChange }: { scope: SalesScope; onChange: (s: SalesScope) => void }) {
  return (
    <div className="seg" role="group" aria-label={tr("ขอบเขต", "Scope")}>
      <button type="button" aria-pressed={scope === "all"} className={`seg-btn ${scope === "all" ? "on" : ""}`} onClick={() => onChange("all")}>
        {tr("ทั้งหมด", "All")}
      </button>
      <button type="button" aria-pressed={scope === "summin"} className={`seg-btn ${scope === "summin" ? "on" : ""}`} onClick={() => onChange("summin")}>
        {tr("เฉพาะที่มี Sum MIN", "Sum MIN only")}
      </button>
    </div>
  );
}

function exportNotInMin(rows: NotInMinItem[], regularOnly: boolean) {
  const monthCols = Array.from({ length: 13 }, (_, m) => `${thaiMonthLabelTh(m - 12)} ${shortYear(m)}${m === CURRENT_MONTH ? " (ยังไม่ครบเดือน)" : ""}`);
  const data = rows.map((d, i) => {
    const row: Record<string, string | number> = {
      "#": i + 1,
      รหัส: d.itemNoRaw,
      ชื่ออะไหล่: d.description ?? "",
      CAT: d.category ?? "",
      CLASS: d.class ?? "",
      "ใช้กับเครื่อง (For Model)": d.forModel ?? "",
      "รุ่นที่เลิกผลิต (Discontinued Model)": d.discontinuedModel ?? "",
      "ขาย 12 เดือน": d.total12,
      "ขาย 6 เดือน": d.total6,
      "ขายกี่เดือน (จาก 12)": d.monthsSold,
      "AVG/M": Number(d.avgMonth.toFixed(2)),
      "Stock N0": d.stockQty,
      "PO N0": d.poQty,
      Provision: d.provisionStatus ?? "",
    };
    monthCols.forEach((label, m) => (row[label] = d.hist[m] ?? 0));
    return row;
  });
  const sheet = XLSX.utils.json_to_sheet(data);
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, regularOnly ? "ขายประจำ ไม่มี Sum MIN" : "ขายแต่ไม่มี Sum MIN");
  const d = new Date();
  const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  XLSX.writeFile(book, `NotInSumMin_${regularOnly ? "regular_" : ""}${stamp}.xlsx`);
}

export default function SalesTab({ onGoToItem }: { onGoToItem: (itemNoRaw: string) => void }) {
  useLang();
  const [scope, setScope] = useState<SalesScope>("all");
  const [pickedMonth, setPickedMonth] = useState<number | null>(null);
  const [regularOnly, setRegularOnly] = useState(false);
  const [exporting, setExporting] = useState(false);

  const { data, isLoading, isError } = useQuery({ queryKey: salesKeys.summary, queryFn: getSalesSummary });

  const view = useMemo(() => {
    if (!data) return null;
    const rows = data.months.map((m) => {
      const s = scope === "all" ? m.all : m.sumMin;
      return { monthIndex: m.monthIndex, label: monthLabel(m.monthIndex), part: s.part, machine: s.machine, total: s.part + s.machine };
    });
    const full = rows.filter((r) => r.monthIndex < CURRENT_MONTH);
    const sum = (rs: typeof rows) => rs.reduce((a, r) => a + r.total, 0);
    const avg12 = full.length ? sum(full) / full.length : 0;
    const last6 = full.slice(-6);
    const avg6 = last6.length ? sum(last6) / last6.length : 0;
    const last = full[full.length - 1];
    const prev = full[full.length - 2];
    const peak = full.reduce((best, r) => (r.total > best.total ? r : best), full[0]);
    const othersAvg = full.length > 1 ? (sum(full) - peak.total) / (full.length - 1) : 0;
    const peakIsSpike = othersAvg > 0 && peak.total > othersAvg * SPIKE_RATIO;
    return { rows, avg12, avg6, last, prev, peak, peakIsSpike, othersAvg };
  }, [data, scope]);

  // Default to the peak month so an unusual spike explains itself without a click.
  const month = pickedMonth ?? view?.peak.monthIndex ?? null;
  const { data: monthTop, isLoading: monthTopLoading } = useQuery({
    queryKey: salesKeys.monthTop(month ?? -1, scope),
    queryFn: () => getMonthTop(month ?? 0, scope),
    enabled: month !== null,
  });

  if (isLoading) return <div className="sum-page">{tr("กำลังโหลด...", "Loading...")}</div>;
  if (isError || !data || !view) return <div className="sum-page">{tr("โหลดข้อมูลยอดขายไม่สำเร็จ", "Could not load sales data")}</div>;

  const nim = data.notInMin;
  const nimTop = regularOnly ? nim.topRegular : nim.topAll;
  const period = `${view.rows[0].label} – ${view.rows[CURRENT_MONTH - 1].label}`;
  const nimShare = nim.totalQty12 > 0 ? (nim.qty12 / nim.totalQty12) * 100 : 0;
  const lastChange = view.prev && view.prev.total > 0 ? ((view.last.total - view.prev.total) / view.prev.total) * 100 : 0;
  const avg6Change = view.avg12 > 0 ? ((view.avg6 - view.avg12) / view.avg12) * 100 : 0;

  async function handleExport() {
    setExporting(true);
    try {
      exportNotInMin(await getNotInMin(regularOnly), regularOnly);
    } catch {
      alert(tr("ดึงข้อมูลไม่สำเร็จ ลองใหม่อีกครั้ง", "Could not fetch the list, please try again"));
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="sum-page">
      <div className="sum-grid">
        <div className="sum-kc">
          <div className="sum-kl">{tr("เฉลี่ย 12 เดือน", "12-month average")}</div>
          <div className="sum-kv" style={{ color: "var(--accent)" }}>{fmt(view.avg12)}</div>
          <div className="sum-ks">{tr("ชิ้น/เดือน", "pcs/month")}</div>
        </div>
        <div className="sum-kc">
          <div className="sum-kl">{tr("เฉลี่ย 6 เดือน", "6-month average")}</div>
          <div className="sum-kv" style={{ color: "var(--accent2)" }}>{fmt(view.avg6)}</div>
          <div className="sum-ks" style={{ color: avg6Change >= 0 ? "var(--success)" : "var(--danger)" }}>
            {pct(avg6Change)} {tr("จากเฉลี่ย 12 เดือน", "vs 12-month avg")}
          </div>
        </div>
        <div className="sum-kc">
          <div className="sum-kl">{tr("เดือนล่าสุด", "Last month")} ({view.last.label})</div>
          <div className="sum-kv">{fmt(view.last.total)}</div>
          <div className="sum-ks" style={{ color: lastChange >= 0 ? "var(--success)" : "var(--danger)" }}>
            {pct(lastChange)} {tr("จาก", "vs")} {view.prev?.label}
          </div>
        </div>
        <div className="sum-kc">
          <div className="sum-kl">{tr("สูงสุด", "Peak")} ({view.peak.label})</div>
          <div className="sum-kv" style={{ color: view.peakIsSpike ? "var(--warning)" : undefined }}>{fmt(view.peak.total)}</div>
          <div className="sum-ks" style={{ color: view.peakIsSpike ? "var(--warning)" : undefined }}>
            {view.peakIsSpike
              ? tr(`สูงผิดปกติ (${(view.peak.total / view.othersAvg).toFixed(1)} เท่า)`, `Unusual (${(view.peak.total / view.othersAvg).toFixed(1)}×)`)
              : tr("ชิ้น", "pcs")}
          </div>
        </div>
        <div className="sum-kc">
          <div className="sum-kl">{tr("ขายแต่ไม่มี Sum MIN", "Sold, no Sum MIN")}</div>
          <div className="sum-kv" style={{ color: "var(--danger)" }}>{nimShare.toFixed(0)}%</div>
          <div className="sum-ks">
            {tr(`ของยอดขาย 12 เดือน · ${fmt(nim.skus)} พาร์ท`, `of 12-month sales · ${fmt(nim.skus)} parts`)}
          </div>
        </div>
      </div>

      <div className="sum-sec">
        <div className="sum-sec-hd">
          <span>{tr("📊 ยอดขายรวมรายเดือน (ชิ้น)", "📊 Total sales per month (pcs)")}</span>
          <ScopeToggle
            scope={scope}
            onChange={(s) => {
              setScope(s);
              setPickedMonth(null);
            }}
          />
        </div>
        <div className="sum-sec-bd">
          <div style={{ display: "flex", gap: "1rem", fontSize: "0.72rem", color: "var(--text-muted)", marginBottom: "0.4rem" }}>
            <span><span style={{ display: "inline-block", width: 10, height: 10, borderRadius: 2, background: PART_COLOR, marginRight: 4 }} />PART</span>
            <span><span style={{ display: "inline-block", width: 10, height: 10, borderRadius: 2, background: MACHINE_COLOR, marginRight: 4 }} />MACHINE</span>
            <span>
              <span style={{ display: "inline-block", width: 14, borderTop: "1.5px dashed var(--text-muted)", marginRight: 4, verticalAlign: "middle" }} />
              {tr("เฉลี่ย 12 เดือน", "12-month avg")} {fmt(view.avg12)}
            </span>
          </div>
          <div className="sales-chart">
          <ResponsiveContainer width="100%" height={260}>
            <BarChart
              data={view.rows}
              margin={{ top: 8, right: 8 }}
              onClick={(e) => {
                // Clicking anywhere in a month's column (not only on the bar) picks that month.
                const hit = view.rows.find((r) => r.label === e?.activeLabel);
                if (hit) setPickedMonth(hit.monthIndex);
              }}
              style={{ cursor: "pointer" }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke={CHART_GRID} vertical={false} />
              <XAxis dataKey="label" tick={AXIS_TICK} interval={0} />
              <YAxis tick={AXIS_TICK} tickFormatter={(v: number) => fmt(v)} />
              <Tooltip
                contentStyle={TOOLTIP_STYLE}
                itemStyle={TOOLTIP_TEXT}
                labelStyle={TOOLTIP_TEXT}
                cursor={{ fill: "color-mix(in srgb, var(--accent2) 10%, transparent)" }}
                formatter={(v) => (typeof v === "number" ? fmt(v) : v)}
              />
              <ReferenceLine y={view.avg12} stroke="var(--text-muted)" strokeDasharray="6 4" />
              <Bar dataKey="part" name="PART" stackId="s" fill={PART_COLOR} isAnimationActive={false}>
                {view.rows.map((r) => (
                  <Cell key={r.monthIndex} fillOpacity={r.monthIndex === CURRENT_MONTH ? 0.35 : r.monthIndex === month ? 1 : 0.8} />
                ))}
              </Bar>
              <Bar dataKey="machine" name="MACHINE" stackId="s" fill={MACHINE_COLOR} radius={[4, 4, 0, 0]} isAnimationActive={false}>
                {view.rows.map((r) => (
                  <Cell key={r.monthIndex} fillOpacity={r.monthIndex === CURRENT_MONTH ? 0.35 : r.monthIndex === month ? 1 : 0.8} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
          </div>
          <div style={{ fontSize: "0.68rem", color: "var(--text-muted)", marginTop: "0.3rem" }}>
            {tr(
              `${view.rows[CURRENT_MONTH].label} ยังไม่ครบเดือน (แท่งสีจาง) จึงไม่นับในค่าเฉลี่ย · คลิกแท่งเพื่อดู 10 พาร์ทที่ขายมากที่สุดของเดือนนั้น`,
              `${view.rows[CURRENT_MONTH].label} is still in progress (faded) and left out of the averages · click a bar for that month's top 10 parts`
            )}
          </div>
        </div>
      </div>

      {month !== null && (
        <div className="sum-sec">
          <div className="sum-sec-hd">
            <span>
              {tr("🏆 10 พาร์ทขายมากที่สุด", "🏆 Top 10 parts")} · {view.rows[month].label}{" "}
              <span style={{ color: "var(--text-muted)", fontFamily: "var(--font-mono)" }}>
                ({tr("รวม", "total")} {fmt(view.rows[month].total)} {tr("ชิ้น", "pcs")})
              </span>
            </span>
          </div>
          <div className="sum-sec-bd" style={{ overflowX: "auto" }}>
            {monthTopLoading ? (
              tr("กำลังโหลด...", "Loading...")
            ) : (
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.76rem" }}>
                <thead>
                  <tr style={{ color: "var(--text-muted)", fontSize: "0.68rem", textAlign: "left" }}>
                    <th style={th}>#</th>
                    <th style={th}>{tr("รหัส", "Code")}</th>
                    <th style={th}>{tr("ชื่ออะไหล่", "Part name")}</th>
                    <th style={th}>CAT</th>
                    <th style={{ ...th, textAlign: "right" }}>{tr("ขายเดือนนี้", "Sold")}</th>
                    <th style={{ ...th, textAlign: "right" }}>{tr("ปกติ/เดือน", "Usual/month")}</th>
                    <th style={{ ...th, textAlign: "right" }}>{tr("เทียบปกติ", "vs usual")}</th>
                  </tr>
                </thead>
                <tbody>
                  {(monthTop ?? []).map((r, i) => {
                    const ratio = r.usual > 0 ? r.qty / r.usual : null;
                    const spike = ratio !== null && ratio >= 3;
                    return (
                      <tr key={r.id} className="sales-row" onClick={() => onGoToItem(r.itemNoRaw)} style={{ cursor: "pointer" }}>
                        <td style={td}>{i + 1}</td>
                        <td style={{ ...td, fontFamily: "var(--font-mono)" }}>{r.itemNoRaw}</td>
                        <td style={tdName} title={r.description ?? ""}>{r.description}</td>
                        <td style={td}>{r.category}</td>
                        <td style={{ ...tdNum, color: spike ? "var(--warning)" : undefined }}>{fmt(r.qty)}</td>
                        <td style={tdNum}>{fmt(r.usual)}</td>
                        <td style={{ ...tdNum, color: spike ? "var(--warning)" : "var(--text-muted)" }}>
                          {ratio === null ? tr("ใหม่", "new") : `${ratio.toFixed(1)}×`}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      <StockCoverSection onGoToItem={onGoToItem} />

      <div className="sum-sec">
        <div className="sum-sec-hd">
          <span style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
            <span>{tr("🔎 ขายแต่ไม่มี Sum MIN (12 เดือน)", "🔎 Sold but no Sum MIN (12 months)")}</span>
          </span>
          <span style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
            <div className="seg" role="group" aria-label={tr("ตัวกรอง", "Filter")}>
              <button type="button" aria-pressed={!regularOnly} className={`seg-btn ${!regularOnly ? "on" : ""}`} onClick={() => setRegularOnly(false)}>
                {tr("ทั้งหมด", "All")} {fmt(nim.skus)}
              </button>
              <button type="button" aria-pressed={regularOnly} className={`seg-btn ${regularOnly ? "on" : ""}`} onClick={() => setRegularOnly(true)}>
                {tr(`ขายประจำ (≥${nim.regularMinMonths}/12 เดือน)`, `Regular (≥${nim.regularMinMonths}/12 months)`)} {fmt(nim.regular)}
              </button>
            </div>
            <button type="button" className="sum-export-btn" onClick={handleExport} disabled={exporting}>
              {exporting
                ? tr("กำลังดึงข้อมูล...", "Fetching...")
                : tr(`⬇ Excel ทั้งหมด (${fmt(regularOnly ? nim.regular : nim.skus)})`, `⬇ Excel, all (${fmt(regularOnly ? nim.regular : nim.skus)})`)}
            </button>
          </span>
        </div>
        <div className="sum-sec-bd">
          <div className="sum-three" style={{ marginBottom: "0.75rem" }}>
            <div className="mini-kc">
              <div className="sum-kl">{tr("พาร์ทที่มียอดขาย", "Parts with sales")}</div>
              <div className="sum-kv" style={{ fontSize: "1rem" }}>{fmt(nim.skus)}</div>
              <div className="mini-desc">
                {tr(
                  `รหัสพาร์ทที่ไม่มี Sum MIN แต่ขายได้อย่างน้อย 1 ชิ้น ในช่วง ${period}`,
                  `Part numbers with no Sum MIN that sold at least 1 piece in ${period}`
                )}
              </div>
            </div>
            <div className="mini-kc">
              <div className="sum-kl">{tr("ยอดขาย 12 เดือน", "12-month sales")}</div>
              <div className="sum-kv" style={{ fontSize: "1rem" }}>
                {fmt(nim.qty12)} <span style={{ fontSize: "0.75rem", color: "var(--danger)" }}>({nimShare.toFixed(0)}% {tr("ของทั้งหมด", "of all")})</span>
              </div>
              <div className="mini-desc">
                {tr(
                  `จำนวนชิ้นที่กลุ่มนี้ขายได้ จากยอดขายทั้งหมด ${fmt(nim.totalQty12)} ชิ้น (อีก ${(100 - nimShare).toFixed(0)}% มาจากพาร์ทที่มี Sum MIN)`,
                  `Pieces this group sold, out of ${fmt(nim.totalQty12)} sold in total (the other ${(100 - nimShare).toFixed(0)}% came from parts with a Sum MIN)`
                )}
              </div>
            </div>
            <div className="mini-kc">
              <div className="sum-kl">{tr(`ขายประจำ ≥${nim.regularMinMonths}/12 เดือน`, `Regular ≥${nim.regularMinMonths}/12 months`)}</div>
              <div className="sum-kv" style={{ fontSize: "1rem", color: "var(--warning)" }}>{fmt(nim.regular)}</div>
              <div className="mini-desc">
                {tr(
                  `พาร์ทที่ขายได้อย่างน้อย ${nim.regularMinMonths} จาก 12 เดือน เป็นสินค้าขายสม่ำเสมอ ควรพิจารณาตั้ง Sum MIN ก่อน`,
                  `Parts that sold in at least ${nim.regularMinMonths} of 12 months, steady sellers worth a Sum MIN first`
                )}
              </div>
            </div>
          </div>
          <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", marginBottom: "0.3rem" }}>
            {regularOnly
              ? tr(`10 อันดับแรกของกลุ่มขายประจำ เรียงตามยอดขาย 12 เดือน · ปุ่มด้านบนเลือกกลุ่มของตารางนี้และไฟล์ Excel · คลิกพาร์ทเพื่อเปิดในตารางวางแผน`, "Top 10 regular sellers by 12-month sales · the buttons above pick the group for this table and the Excel file · click a part to open it in the planning table")
              : tr(`10 อันดับแรกของทั้งหมด เรียงตามยอดขาย 12 เดือน · ปุ่มด้านบนเลือกกลุ่มของตารางนี้และไฟล์ Excel · คลิกพาร์ทเพื่อเปิดในตารางวางแผน`, "Top 10 of all by 12-month sales · the buttons above pick the group for this table and the Excel file · click a part to open it in the planning table")}
          </div>
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.76rem" }}>
              <thead>
                <tr style={{ color: "var(--text-muted)", fontSize: "0.68rem", textAlign: "left" }}>
                  <th style={th}>#</th>
                  <th style={th}>{tr("รหัส", "Code")}</th>
                  <th style={th}>{tr("ชื่ออะไหล่", "Part name")}</th>
                  <th style={th}>{tr("ใช้กับเครื่อง (Model)", "Machine model")}</th>
                  <th style={th}>CAT</th>
                  <th style={th}>CLASS</th>
                  <th style={{ ...th, textAlign: "right" }}>{tr("ขาย 12 เดือน", "12 months")}</th>
                  <th style={{ ...th, textAlign: "right" }}>{tr("ขาย 6 เดือน", "6 months")}</th>
                  <th style={{ ...th, textAlign: "right" }}>{tr("ขายกี่เดือน", "Months sold")}</th>
                  <th style={{ ...th, textAlign: "right" }}>Stock N0</th>
                </tr>
              </thead>
              <tbody>
                {nimTop.map((r, i) => {
                  const lowStock = r.avgMonth > 0 && r.stockQty < r.avgMonth;
                  return (
                    <tr key={r.id} className="sales-row" onClick={() => onGoToItem(r.itemNoRaw)} style={{ cursor: "pointer" }}>
                      <td style={td}>{i + 1}</td>
                      <td style={{ ...td, fontFamily: "var(--font-mono)" }}>{r.itemNoRaw}</td>
                      <td style={tdName} title={r.description ?? ""}>{r.description}</td>
                      <td style={{ ...td, maxWidth: 160, overflow: "hidden", textOverflow: "ellipsis", color: "var(--text-muted)" }} title={r.forModel ?? ""}>
                        {r.forModel || "—"}
                      </td>
                      <td style={td}>{r.category}</td>
                      <td style={td}>{r.class ?? "-"}</td>
                      <td style={tdNum}>{fmt(r.total12)}</td>
                      <td style={tdNum}>{fmt(r.total6)}</td>
                      <td style={tdNum}>{r.monthsSold}/12</td>
                      <td
                        style={{ ...tdNum, color: lowStock ? "var(--danger)" : undefined }}
                        title={lowStock ? tr("สต็อกน้อยกว่ายอดขายเฉลี่ย 1 เดือน", "Stock below one month of average sales") : undefined}
                      >
                        {fmt(r.stockQty)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
