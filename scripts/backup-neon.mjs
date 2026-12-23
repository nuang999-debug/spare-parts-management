// Backs up the production (Neon) database to %USERPROFILE%\SpareParts-backup.
// Run it by double-clicking สำรองข้อมูล.bat. Read-only on the database.
//
// The connection string lives in neon-url.txt in that folder, not in the project, so it never
// reaches GitHub or OneDrive. It is handed to pg_dump through the environment, never as an
// argument, and is never printed.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";

const DIR = join(homedir(), "SpareParts-backup");
const URL_FILE = join(DIR, "neon-url.txt");
const PG_BIN = process.env.PG_BIN ?? "C:\\Program Files\\PostgreSQL\\17\\bin";
const MUST_HAVE = ["items", "item_usage_history", "item_yearly_sales", "purchase_lines", "import_batches", "audit_log", "users"];

function stop(message) {
  console.error(`\n[ไม่สำเร็จ] ${message}\n`);
  process.exit(1);
}

function readConnection() {
  mkdirSync(DIR, { recursive: true });
  if (!existsSync(URL_FILE)) writeFileSync(URL_FILE, "");
  const text = readFileSync(URL_FILE, "utf8").replace(/^\uFEFF/, "").trim().replace(/^DATABASE_URL=/, "").replace(/^["']|["']$/g, "");
  if (!text) {
    spawn("notepad.exe", [URL_FILE], { detached: true, stdio: "ignore" }).unref();
    stop(`ยังไม่มีรหัสเชื่อมต่อ Neon\nวางค่า DATABASE_URL จาก Render ในไฟล์ที่เปิดขึ้นมา บันทึก แล้วกดไฟล์สำรองข้อมูลอีกครั้ง\n${URL_FILE}`);
  }
  let url;
  try {
    url = new URL(text);
  } catch {
    stop(`อ่านรหัสเชื่อมต่อใน ${URL_FILE} ไม่ได้ ต้องขึ้นต้นด้วย postgresql://`);
  }
  if (!/^postgres(ql)?:$/.test(url.protocol)) stop(`รหัสเชื่อมต่อต้องขึ้นต้นด้วย postgresql:// (${URL_FILE})`);
  const local = url.hostname === "localhost";
  if (!local && !url.hostname.endsWith(".neon.tech")) stop(`รหัสเชื่อมต่อนี้ไม่ใช่ของ Neon (${url.hostname})`);
  return {
    host: url.hostname,
    env: {
      ...process.env,
      PGHOST: url.hostname.replace("-pooler.", "."), // pg_dump needs the direct endpoint
      PGPORT: url.port || "5432",
      PGUSER: decodeURIComponent(url.username),
      PGPASSWORD: decodeURIComponent(url.password),
      PGDATABASE: url.pathname.slice(1),
      PGSSLMODE: local ? "prefer" : "require",
      PGCONNECT_TIMEOUT: "30",
    },
  };
}

/** Rows of one table as stored inside the backup file. */
function countRows(file, table) {
  return new Promise((resolve, reject) => {
    const p = spawn(join(PG_BIN, "pg_restore.exe"), ["--data-only", "-n", "public", "-t", table, "-f", "-", file], { stdio: ["ignore", "pipe", "ignore"] });
    let inCopy = false;
    let rows = 0;
    const lines = createInterface({ input: p.stdout });
    lines.on("line", (line) => {
      if (line === "\\.") inCopy = false;
      else if (inCopy) rows += 1;
      else if (line.startsWith("COPY ")) inCopy = true;
    });
    p.on("error", reject);
    lines.on("close", () => resolve(rows));
  });
}

const { host, env } = readConnection();
if (!existsSync(join(PG_BIN, "pg_dump.exe"))) stop(`ไม่พบ pg_dump ใน ${PG_BIN}`);

const d = new Date();
const p2 = (n) => String(n).padStart(2, "0");
const name = `spareparts_${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}_${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}.dump`;
const finalFile = join(DIR, name);
const partFile = `${finalFile}.part`; // renamed only once it has been checked

console.log(`กำลังสำรองข้อมูลจาก ${host} ...`);
const dump = spawnSync(
  join(PG_BIN, "pg_dump.exe"),
  ["-w", "-Fc", "-n", "public", "--no-owner", "--no-privileges", "--exclude-table-data=public.session", "-f", partFile],
  { env, encoding: "utf8" }
);
if (dump.status !== 0) {
  rmSync(partFile, { force: true });
  stop(`pg_dump ทำงานไม่สำเร็จ\n${(dump.stderr || dump.error?.message || "").split(env.PGPASSWORD).join("***").trim()}`);
}

const counts = await Promise.all(MUST_HAVE.map(async (t) => [t, await countRows(partFile, t)]));
const missing = counts.filter(([t, n]) => n === 0 && (t === "items" || t === "users"));
if (missing.length) {
  rmSync(partFile, { force: true });
  stop(`ไฟล์สำรองไม่มีข้อมูลในตาราง ${missing.map(([t]) => t).join(", ")} จึงไม่ได้เก็บไฟล์นี้ไว้`);
}
renameSync(partFile, finalFile);

console.log(`\n[สำเร็จ] ${finalFile}`);
console.log(`ขนาด ${(statSync(finalFile).size / 1024 / 1024).toFixed(1)} MB`);
for (const [t, n] of counts) console.log(`  ${t.padEnd(20)} ${n.toLocaleString("en-US").padStart(9)} แถว`);
console.log(`\nมีไฟล์สำรองทั้งหมด ${readdirSync(DIR).filter((f) => f.endsWith(".dump")).length} ไฟล์ ใน ${DIR}`);
