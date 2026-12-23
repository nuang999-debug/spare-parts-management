import { getLang } from "./i18n";

const THAI_MONTHS = [
  "ม.ค.",
  "ก.พ.",
  "มี.ค.",
  "เม.ย.",
  "พ.ค.",
  "มิ.ย.",
  "ก.ค.",
  "ส.ค.",
  "ก.ย.",
  "ต.ค.",
  "พ.ย.",
  "ธ.ค.",
];
const EN_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const months = () => (getLang() === "en" ? EN_MONTHS : THAI_MONTHS);

// Month 0 for every label: the month of the latest Items import, because that is the month the
// stored M-0 / NEXT-0 figures describe. Following today's date instead would rename every column
// on the 1st of a month until the next import. Falls back to today before any data has loaded.
let dataMonth: Date | null = null;

export function setDataMonth(lastImportedAt: string | null | undefined): void {
  dataMonth = lastImportedAt ? new Date(lastImportedAt) : null;
}

/** First day of the month at this offset from the data's current month. */
export function dataMonthDate(offset: number): Date {
  const d = dataMonth ? new Date(dataMonth) : new Date();
  // Pin the day to 1 before shifting months — on the 29th-31st, setMonth() on a target month
  // with fewer days overflows into the month after it (e.g. Aug 31 minus 6 months lands on Mar 3,
  // not Feb, since Feb has no 31st), silently duplicating an adjacent month's label.
  d.setDate(1);
  d.setMonth(d.getMonth() + offset);
  return d;
}

/** Short month name in the UI language. offset 0 = the data's current month, -1 = last month, +1 = next. */
export function thaiMonthLabel(offset: number): string {
  return months()[dataMonthDate(offset).getMonth()];
}

/** Always-Thai month name, for exported files whose format stays as it was. */
export function thaiMonthLabelTh(offset: number): string {
  return THAI_MONTHS[dataMonthDate(offset).getMonth()];
}

/** "14 ต.ค." / "14 Oct" style short date, matching the original tool's must-order-by date format. */
export function thaiDateShort(date: Date): string {
  return `${date.getDate()} ${months()[date.getMonth()]}`;
}
