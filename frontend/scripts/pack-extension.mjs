// Packs ../extension into public/wizard-pen.zip so the app can offer the Wizard pen as a download.
// Runs before `npm run dev` and `npm run build`. Plain Node (zlib), no Python or zip tool needed.
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { crc32, deflateRawSync } from "node:zlib";
import nextEnv from "@next/env";

const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.resolve(here, "../../extension");
const out = path.resolve(here, "../public/wizard-pen.zip");
const FOLDER = "wizard-pen"; // unzips into one folder, ready for "Load unpacked"

const dev = process.env.npm_lifecycle_event === "predev";
nextEnv.loadEnvConfig(path.resolve(here, ".."), dev);
const vercelHost = process.env.VERCEL_ENV === "preview"
  ? process.env.VERCEL_URL
  : process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL;
const site = (!dev && vercelHost && `https://${vercelHost}`) || process.env.NEXT_PUBLIC_SECURE_ORIGIN;
const origin = new URL(site || "http://localhost:3000").origin;
const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";
const backend = process.env.NEXT_PUBLIC_BACKEND_URL || "http://localhost:8000";
const defaults = {
  backendUrl: new URL(backend, origin).href.replace(/\/$/, ""),
  dashboardUrl: site || basePath ? `${origin}${basePath}/dashboard` : null,
};

function files(dir, rel = "") {
  return readdirSync(dir)
    .sort()
    .flatMap((name) => {
      const full = path.join(dir, name);
      const r = rel ? `${rel}/${name}` : name;
      return statSync(full).isDirectory() ? files(full, r) : [{ full, rel: r }];
    });
}

// minimal ZIP writer: local headers + deflated data, then the central directory
const parts = [];
const central = [];
let offset = 0;
const DOS_TIME = 0, DOS_DATE = (2026 - 1980) << 9 | 1 << 5 | 1; // fixed date: reproducible zips
for (const f of files(src)) {
  const data = f.rel === "config.js"
    ? Buffer.from(`globalThis.WIZARD_PEN_DEFAULTS = ${JSON.stringify(defaults)};\n`)
    : readFileSync(f.full);
  const packed = deflateRawSync(data, { level: 9 });
  const name = Buffer.from(`${FOLDER}/${f.rel}`, "utf8");
  const crc = crc32(data);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4); // version needed
  local.writeUInt16LE(0x0800, 6); // UTF-8 names
  local.writeUInt16LE(8, 8); // deflate
  local.writeUInt16LE(DOS_TIME, 10);
  local.writeUInt16LE(DOS_DATE, 12);
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(packed.length, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(name.length, 26);
  parts.push(local, name, packed);
  const cen = Buffer.alloc(46);
  cen.writeUInt32LE(0x02014b50, 0);
  cen.writeUInt16LE(20, 4);
  cen.writeUInt16LE(20, 6);
  cen.writeUInt16LE(0x0800, 8);
  cen.writeUInt16LE(8, 10);
  cen.writeUInt16LE(DOS_TIME, 12);
  cen.writeUInt16LE(DOS_DATE, 14);
  cen.writeUInt32LE(crc, 16);
  cen.writeUInt32LE(packed.length, 20);
  cen.writeUInt32LE(data.length, 24);
  cen.writeUInt16LE(name.length, 28);
  cen.writeUInt32LE(offset, 42);
  central.push(cen, name);
  offset += local.length + name.length + packed.length;
}
const cenBuf = Buffer.concat(central);
const end = Buffer.alloc(22);
end.writeUInt32LE(0x06054b50, 0);
const count = central.length / 2;
end.writeUInt16LE(count, 8);
end.writeUInt16LE(count, 10);
end.writeUInt32LE(cenBuf.length, 12);
end.writeUInt32LE(offset, 16);
writeFileSync(out, Buffer.concat([...parts, cenBuf, end]));
console.log(`packed ${count} files -> ${path.relative(process.cwd(), out)}`);
