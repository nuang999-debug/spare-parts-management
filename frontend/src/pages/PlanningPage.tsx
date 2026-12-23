import { useState, type ReactNode } from "react";
import { BarChart3, LineChart, Package, Printer, Table2 } from "lucide-react";
import ItemsTable from "./ItemsTable";
import { tr, useLang } from "../lib/i18n";
import SummaryTab from "./SummaryTab";
import SalesTab from "./SalesTab";
import StockTab from "./StockTab";

type Tab = "plan" | "sum" | "sales" | "stock";

export default function PlanningPage() {
  // Router outlets don't re-render with AppShell, so each page subscribes itself.
  useLang();
  const [tab, setTab] = useState<Tab>("plan");
  // Mirrors the original's goToPlanItem(): clicking a part in the Summary tab switches to the
  // Planning tab and opens that item's detail panel there — set here, consumed and cleared by
  // ItemsTable once it has located and opened the item.
  const [pendingItemNo, setPendingItemNo] = useState<string | null>(null);
  const goToItem = (itemNoRaw: string) => {
    setPendingItemNo(itemNoRaw);
    setTab("plan");
  };

  const tabButton = (id: Tab, icon: ReactNode, label: string) => (
    <button type="button" role="tab" aria-selected={tab === id} className={`seg-btn ${tab === id ? "on" : ""}`} onClick={() => setTab(id)}>
      {icon} {label}
    </button>
  );

  return (
    <div className="planning-page">
      <div className="tabs-bar">
        <h1 className="page-title">{tr("วางแผนสั่งซื้อ", "Order planning")}</h1>
        <div className="seg" role="tablist" aria-label={tr("มุมมอง", "View")}>
          {tabButton("plan", <Table2 size={15} strokeWidth={1.8} aria-hidden />, tr("ตารางวางแผน", "Planning table"))}
          {tabButton("sum", <BarChart3 size={15} strokeWidth={1.8} aria-hidden />, tr("สรุปภาพรวม", "Overview"))}
          {tabButton("sales", <LineChart size={15} strokeWidth={1.8} aria-hidden />, tr("ยอดขาย", "Sales"))}
          {tabButton("stock", <Package size={15} strokeWidth={1.8} aria-hidden />, tr("สต็อก", "Stock"))}
        </div>
        {tab === "sum" && (
          <button type="button" className="print-btn" onClick={() => window.print()}>
            <Printer size={15} strokeWidth={1.8} aria-hidden /> {tr("พิมพ์/PDF", "Print/PDF")}
          </button>
        )}
      </div>
      <div className="tab-content">
        {tab === "plan" ? (
          <ItemsTable pendingItemNo={pendingItemNo} onPendingItemHandled={() => setPendingItemNo(null)} />
        ) : tab === "sum" ? (
          <SummaryTab onGoToItem={goToItem} />
        ) : tab === "sales" ? (
          <SalesTab onGoToItem={goToItem} />
        ) : (
          <StockTab onGoToItem={goToItem} />
        )}
      </div>
    </div>
  );
}
