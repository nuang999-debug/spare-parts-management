import { useQuery } from "@tanstack/react-query";
import { listItems } from "../api/items";
import StockCoverSection from "../components/StockCoverSection";
import StockOutlookSection from "../components/StockOutlookSection";
import { tr, useLang } from "../lib/i18n";

/** What is overstocked and what is running short. */
export default function StockTab({ onGoToItem }: { onGoToItem: (itemNoRaw: string) => void }) {
  useLang();
  const { data: items, isLoading, isError } = useQuery({ queryKey: ["items"], queryFn: listItems });

  if (isLoading) return <div className="sum-page">{tr("กำลังโหลด...", "Loading...")}</div>;
  if (isError || !items) return <div className="sum-page">{tr("โหลดข้อมูลสต็อกไม่สำเร็จ", "Could not load stock data")}</div>;

  return (
    <div className="sum-page">
      <StockOutlookSection items={items} />
      <StockCoverSection onGoToItem={onGoToItem} />
    </div>
  );
}
