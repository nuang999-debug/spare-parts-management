import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db";
import { requireAuth } from "../middleware/requireAuth";

// Aggregated sales (usage) figures for the Sales tab. Everything is summed in Postgres so the
// browser gets a few KB instead of the full 13-month history of every item.
//
// monthIndex follows item_usage_history: 0 = M-12 (oldest) .. 11 = M-1 (last full month),
// 12 = M-0 (the current, still-incomplete month). "12 months" below always means 0..11 and
// "6 months" 6..11, matching AVG/M and AVG/M6 elsewhere in the app.
// An item is "in Sum MIN" when sumMin > 0, the same test the planning table uses.

export const salesRouter = Router();
salesRouter.use(requireAuth);

// A part counts as a regular seller when it sold in at least this many of the last 12 months.
const REGULAR_MIN_MONTHS = 6;

const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));

type MonthRow = { monthIndex: number; inMin: boolean; machine: boolean; qty: unknown };

type NotInMinRow = {
  id: number;
  itemNoRaw: string;
  description: string | null;
  category: string | null;
  class: string | null;
  stockQty: unknown;
  poQty: unknown;
  avgMonth: unknown;
  provisionStatus: string | null;
  forModel: string | null;
  discontinuedModel: string | null;
  total12: unknown;
  total6: unknown;
  monthsSold: unknown;
  hist: unknown[] | null;
};

const toNotInMin = (r: NotInMinRow) => ({
  id: r.id,
  itemNoRaw: r.itemNoRaw,
  description: r.description,
  category: r.category,
  class: r.class,
  stockQty: num(r.stockQty),
  poQty: num(r.poQty),
  avgMonth: num(r.avgMonth),
  provisionStatus: r.provisionStatus,
  forModel: r.forModel,
  discontinuedModel: r.discontinuedModel,
  total12: num(r.total12),
  total6: num(r.total6),
  monthsSold: num(r.monthsSold),
  // 13 values, monthIndex 0..12 (M-12 .. M-0)
  hist: (r.hist ?? []).map(num),
});

/** Items with no Sum MIN that sold at least once in the last 12 months, best sellers first. */
async function notInMinItems(regularOnly: boolean, limit?: number) {
  const rows = await prisma.$queryRaw<NotInMinRow[]>`
    SELECT i.id, i."itemNoRaw", i.description, i.category, i.class, i."stockQty", i."poQty",
           i."avgMonth", i."provisionStatus", i."forModel", i."discontinuedModel",
           SUM(h.qty) FILTER (WHERE h."monthIndex" BETWEEN 0 AND 11) AS total12,
           SUM(h.qty) FILTER (WHERE h."monthIndex" BETWEEN 6 AND 11) AS total6,
           COUNT(*) FILTER (WHERE h."monthIndex" BETWEEN 0 AND 11 AND h.qty > 0) AS "monthsSold",
           ARRAY(SELECT COALESCE((SELECT x.qty FROM item_usage_history x
                                  WHERE x."itemId" = i.id AND x."monthIndex" = g), 0)
                 FROM generate_series(0, 12) g) AS hist
    FROM items i
    JOIN item_usage_history h ON h."itemId" = i.id
    WHERE COALESCE(i."sumMin", 0) <= 0
    GROUP BY i.id
    HAVING SUM(h.qty) FILTER (WHERE h."monthIndex" BETWEEN 0 AND 11) > 0
       AND (${!regularOnly} OR COUNT(*) FILTER (WHERE h."monthIndex" BETWEEN 0 AND 11 AND h.qty > 0) >= ${REGULAR_MIN_MONTHS})
    ORDER BY total12 DESC, i."itemNoRaw"
    LIMIT ${limit ?? 100000}`;
  return rows.map(toNotInMin);
}

salesRouter.get("/summary", async (_req, res, next) => {
  try {
    const monthRows = await prisma.$queryRaw<MonthRow[]>`
      SELECT h."monthIndex" AS "monthIndex",
             COALESCE(i."sumMin", 0) > 0 AS "inMin",
             i.category = 'MACHINE' AS machine,
             SUM(h.qty) AS qty
      FROM item_usage_history h
      JOIN items i ON i.id = h."itemId"
      GROUP BY 1, 2, 3`;

    const months = Array.from({ length: 13 }, (_, monthIndex) => ({
      monthIndex,
      all: { part: 0, machine: 0 },
      sumMin: { part: 0, machine: 0 },
    }));
    for (const r of monthRows) {
      const m = months[r.monthIndex];
      if (!m) continue;
      const key = r.machine ? "machine" : "part";
      m.all[key] += num(r.qty);
      if (r.inMin) m.sumMin[key] += num(r.qty);
    }

    const [stats] = await prisma.$queryRaw<
      { skus: unknown; regular: unknown; qty: unknown; totalQty: unknown }[]
    >`
      WITH s AS (
        SELECT COALESCE(i."sumMin", 0) > 0 AS "inMin",
               SUM(h.qty) FILTER (WHERE h."monthIndex" BETWEEN 0 AND 11) AS y,
               COUNT(*) FILTER (WHERE h."monthIndex" BETWEEN 0 AND 11 AND h.qty > 0) AS mths
        FROM items i JOIN item_usage_history h ON h."itemId" = i.id
        GROUP BY i.id)
      SELECT COUNT(*) FILTER (WHERE NOT "inMin" AND y > 0) AS skus,
             COUNT(*) FILTER (WHERE NOT "inMin" AND y > 0 AND mths >= ${REGULAR_MIN_MONTHS}) AS regular,
             COALESCE(SUM(y) FILTER (WHERE NOT "inMin"), 0) AS qty,
             COALESCE(SUM(y), 0) AS "totalQty"
      FROM s`;

    const [topAll, topRegular, latest] = await Promise.all([
      notInMinItems(false, 10),
      notInMinItems(true, 10),
      prisma.item.aggregate({ _max: { lastImportedAt: true } }),
    ]);

    res.json({
      lastImportedAt: latest._max.lastImportedAt,
      months,
      notInMin: {
        skus: num(stats?.skus),
        regular: num(stats?.regular),
        regularMinMonths: REGULAR_MIN_MONTHS,
        qty12: num(stats?.qty),
        totalQty12: num(stats?.totalQty),
        topAll,
        topRegular,
      },
    });
  } catch (err) {
    next(err);
  }
});

/** Full not-in-Sum-MIN list, for the CSV export. */
salesRouter.get("/not-in-min", async (req, res, next) => {
  try {
    const regularOnly = req.query.regular === "1";
    res.json(await notInMinItems(regularOnly));
  } catch (err) {
    next(err);
  }
});

const monthTopQuery = z.object({
  scope: z.enum(["all", "summin"]).default("all"),
});

/** Ten best-selling items in one month, next to their usual monthly sales (the other months of the last 12). */
salesRouter.get("/month/:monthIndex/top", async (req, res, next) => {
  try {
    const monthIndex = z.coerce.number().int().min(0).max(12).parse(req.params.monthIndex);
    const { scope } = monthTopQuery.parse(req.query);
    const rows = await prisma.$queryRaw<
      { id: number; itemNoRaw: string; description: string | null; category: string | null; qty: unknown; usual: unknown }[]
    >`
      SELECT i.id, i."itemNoRaw", i.description, i.category, h.qty,
             (SELECT AVG(o.qty) FROM item_usage_history o
              WHERE o."itemId" = i.id AND o."monthIndex" BETWEEN 0 AND 11 AND o."monthIndex" <> ${monthIndex}) AS usual
      FROM item_usage_history h
      JOIN items i ON i.id = h."itemId"
      WHERE h."monthIndex" = ${monthIndex} AND h.qty > 0
        AND (${scope === "all"} OR COALESCE(i."sumMin", 0) > 0)
      ORDER BY h.qty DESC, i."itemNoRaw"
      LIMIT 10`;
    res.json(
      rows.map((r) => ({
        id: r.id,
        itemNoRaw: r.itemNoRaw,
        description: r.description,
        category: r.category,
        qty: num(r.qty),
        usual: num(r.usual),
      }))
    );
  } catch (err) {
    next(err);
  }
});
