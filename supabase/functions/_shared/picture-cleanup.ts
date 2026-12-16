// Pictures nothing uses (Alvin, 12 Dec 2026: "Remove any unused or unsaved images"): old logos,
// replaced product photos, banners that were never saved. public.unused_pictures lists them
// (product-images only, at least a day old, never the share pictures, and nothing any table
// mentions); account-purge removes them through the Storage API, by hand or once a day
// (sellio-unused-pictures, pg_cron).
//
// A run that finds more than it should stops without removing anything and tells Sellio's
// admins: more than `limit` files, or more than `maxShare` of all the pictures. A database change
// that hid where pictures are used would look like that, and pictures can't be brought back.
import { type AdminClient, removeShopFiles, type ShopFile } from "./shop-removal.ts";

export const PICTURE_BUCKET = "product-images";
export const DEFAULT_LIMIT = 100;
export const DEFAULT_MAX_SHARE = 0.25;

export type UnusedPicture = { name: string; bytes: number; uploadedAt: string };

type Options = { dryRun?: boolean; minAgeHours?: number; limit?: number; maxShare?: number };
export type CleanupResult = {
  ok: boolean;
  error?: string;
  dryRun?: boolean;
  total: number;
  count: number;
  bytes: number;
  minAgeHours: number;
  removed?: number;
  files?: unknown;
  limit?: number;
  maxShare?: number;
};
export type ListedResult = { ok: boolean; error?: string; dryRun?: boolean; listed?: number; removed?: number; files?: unknown };

const clampNumber = (value: unknown, fallback: number, min: number, max: number) => {
  const n = typeof value === "number" && Number.isFinite(value) ? value : fallback;
  return Math.min(max, Math.max(min, n));
};

async function alertAdmins(admin: AdminClient, title: string, message: string, data: Record<string, unknown>) {
  const { error } = await admin.rpc("alert_sellio_admins", {
    p_type: "picture_cleanup",
    p_title: title,
    p_message: message,
    p_data: data,
  });
  if (error) console.error("picture clean-up: admin alert failed:", error.message);
}

export async function removeUnusedPictures(admin: AdminClient, options: Options = {}): Promise<CleanupResult> {
  const dryRun = options.dryRun !== false;
  const hours = clampNumber(options.minAgeHours, 24, 1, 24 * 365);
  const limit = Math.floor(clampNumber(options.limit, DEFAULT_LIMIT, 1, 1000));
  const maxShare = clampNumber(options.maxShare, DEFAULT_MAX_SHARE, 0.01, 1);

  const { data, error } = await admin.rpc("unused_pictures", { p_min_age: `${hours} hours` });
  if (error) throw new Error("unused_pictures failed: " + error.message);
  const files: UnusedPicture[] = Array.isArray(data?.files) ? data.files : [];
  const total = Number(data?.total) || 0;
  const bytes = files.reduce((sum, file) => sum + (Number(file?.bytes) || 0), 0);
  const summary = { total, count: files.length, bytes, minAgeHours: hours };

  if (dryRun) return { ok: true, dryRun: true, ...summary, files };
  if (files.length === 0) return { ok: true, ...summary, removed: 0 };

  if (files.length > limit || (total > 0 && files.length / total > maxShare)) {
    // The sample names each file with spaces around its slashes ("shop / products / 1.webp"): a
    // whole name in the alert would count as a use of that file (unused_pictures reads every
    // table), so every stopped run kept ten more pictures for good (17 Dec 2026).
    await alertAdmins(admin, "Picture clean-up stopped",
      `${files.length} of ${total} pictures looked unused, more than a clean-up removes at once ` +
        `(${limit} files, ${Math.round(maxShare * 100)}%). Nothing was removed. Check public.unused_pictures().`,
      { count: files.length, total, limit, max_share: maxShare, sample: files.slice(0, 10).map((file) => file.name.split("/").join(" / ")) });
    return { ok: false, error: "TOO_MANY", ...summary, limit, maxShare };
  }

  const listed: ShopFile[] = files.map((file) => ({ bucket: PICTURE_BUCKET, name: file.name }));
  const result = await removeShopFiles(admin, listed);
  if (!result.ok) return { ok: false, error: "FILES", ...summary, files: result };
  return { ok: true, ...summary, removed: result.removed };
}

// Files named one by one (an admin's clean-up by hand, e.g. landing/Archive.zip, 12 Dec 2026).
// At most 100, each { bucket, name } with no "..". A dry run (the default) lists them.
export function listedFiles(value: unknown): ShopFile[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > 100) return null;
  const files: ShopFile[] = [];
  for (const entry of value) {
    const bucket = typeof entry?.bucket === "string" ? entry.bucket.trim() : "";
    const name = typeof entry?.name === "string" ? entry.name.trim() : "";
    if (!/^[a-z0-9][a-z0-9_-]{0,62}$/.test(bucket) || !name || name.length > 1024 || name.includes("..")) return null;
    files.push({ bucket, name });
  }
  return files;
}

export async function removeListedFiles(admin: AdminClient, files: ShopFile[], dryRun = true): Promise<ListedResult> {
  if (dryRun) return { ok: true, dryRun: true, files };
  const result = await removeShopFiles(admin, files);
  return result.ok
    ? { ok: true, listed: result.listed, removed: result.removed }
    : { ok: false, error: "FILES", files: result };
}
