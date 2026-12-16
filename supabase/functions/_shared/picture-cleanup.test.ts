// deno test supabase/functions/_shared/picture-cleanup.test.ts
// (from the app root: DENO_NO_PACKAGE_JSON=1 deno test --no-config --node-modules-dir=none …)
import { deepStrictEqual as assertEquals, ok as assert, rejects } from "node:assert/strict";
import { listedFiles, removeListedFiles, removeUnusedPictures } from "./picture-cleanup.ts";

function fakes(options: { total?: number; files?: { name: string; bytes: number }[]; rpcError?: string; storageError?: string } = {}) {
  const rpcs: { fn: string; args: Record<string, unknown> }[] = [];
  const removed: { bucket: string; paths: string[] }[] = [];
  const admin = {
    rpc: (fn: string, args: Record<string, unknown>) => {
      rpcs.push({ fn, args });
      if (fn === "unused_pictures") {
        if (options.rpcError) return Promise.resolve({ data: null, error: { message: options.rpcError } });
        const files = (options.files ?? []).map((file) => ({ ...file, uploadedAt: "2026-11-01T00:00:00Z" }));
        return Promise.resolve({ data: { total: options.total ?? 100, files, minAge: "24:00:00" }, error: null });
      }
      return Promise.resolve({ data: 2, error: null });
    },
    storage: {
      from: (bucket: string) => ({
        remove: (paths: string[]) => {
          removed.push({ bucket, paths });
          if (options.storageError) return Promise.resolve({ data: null, error: { message: options.storageError } });
          return Promise.resolve({ data: paths.map((name) => ({ name })), error: null });
        },
      }),
    },
  };
  return { admin, rpcs, removed };
}

const pictures = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `shop-${i % 3}/logo/${i}.webp`, bytes: 1000 + i }));

Deno.test("a dry run (the default) lists the pictures nothing uses and removes nothing", async () => {
  const { admin, rpcs, removed } = fakes({ files: pictures(3) });
  const result = await removeUnusedPictures(admin);
  assertEquals(result.ok, true);
  assertEquals((result as any).dryRun, true);
  assertEquals([result.count, result.total, result.bytes, result.minAgeHours], [3, 100, 3003, 24]);
  assertEquals((result as any).files.map((file: any) => file.name), ["shop-0/logo/0.webp", "shop-1/logo/1.webp", "shop-2/logo/2.webp"]);
  assertEquals(rpcs, [{ fn: "unused_pictures", args: { p_min_age: "24 hours" } }]);
  assertEquals(removed, []);
});

Deno.test("a real run removes them from product-images, in batches of 100", async () => {
  const { admin, removed } = fakes({ total: 1000, files: pictures(150) });
  const result = await removeUnusedPictures(admin, { dryRun: false, limit: 200 });
  assertEquals([result.ok, (result as any).removed, result.count], [true, 150, 150]);
  assertEquals(removed.map((call) => [call.bucket, call.paths.length]), [["product-images", 100], ["product-images", 50]]);
});

Deno.test("nothing to remove: nothing is called", async () => {
  const { admin, removed } = fakes({ files: [] });
  const result = await removeUnusedPictures(admin, { dryRun: false });
  assertEquals([result.ok, (result as any).removed], [true, 0]);
  assertEquals(removed, []);
});

Deno.test("more than a run removes at once (100 files, or a quarter of all pictures): it stops and tells the admins", async () => {
  // 40 of 105 (38%): over the quarter.
  let { admin, rpcs, removed } = fakes({ total: 105, files: pictures(40) });
  let result = await removeUnusedPictures(admin, { dryRun: false });
  assertEquals([result.ok, (result as any).error], [false, "TOO_MANY"]);
  assertEquals(removed, []);
  const alert = rpcs.find((call) => call.fn === "alert_sellio_admins");
  assert(alert, "the admins are told");
  assertEquals(alert!.args.p_type, "picture_cleanup");
  assert(String(alert!.args.p_message).startsWith("40 of 105 pictures looked unused"));
  // It names ten, but never a whole file name: that would count as a use of the file.
  const sample = (alert!.args.p_data as any).sample as string[];
  assertEquals(sample.length, 10);
  assertEquals(sample[0], "shop-0 / logo / 0.webp");
  for (const file of pictures(40)) assert(!JSON.stringify(alert!.args).includes(file.name), file.name);

  // 120 of 10,000: over 100 files.
  ({ admin, removed } = fakes({ total: 10000, files: pictures(120) }));
  result = await removeUnusedPictures(admin, { dryRun: false });
  assertEquals((result as any).error, "TOO_MANY");
  assertEquals(removed, []);

  // Allowed for this run (the first clean-up, by hand): removed.
  ({ admin, removed } = fakes({ total: 105, files: pictures(40) }));
  result = await removeUnusedPictures(admin, { dryRun: false, maxShare: 0.5 });
  assertEquals([result.ok, (result as any).removed], [true, 40]);
});

Deno.test("the age asked for goes to unused_pictures, at least an hour", async () => {
  let { admin, rpcs } = fakes();
  await removeUnusedPictures(admin, { minAgeHours: 48 });
  assertEquals(rpcs[0].args, { p_min_age: "48 hours" });
  ({ admin, rpcs } = fakes());
  await removeUnusedPictures(admin, { minAgeHours: 0 });
  assertEquals(rpcs[0].args, { p_min_age: "1 hours" });
});

Deno.test("unused_pictures failing stops the run; a storage failure is reported", async () => {
  const failing = fakes({ rpcError: "boom" });
  await rejects(() => removeUnusedPictures(failing.admin, { dryRun: false }), /unused_pictures failed: boom/);
  const storage = fakes({ files: pictures(2), storageError: "nope" });
  const result = await removeUnusedPictures(storage.admin, { dryRun: false });
  assertEquals([result.ok, (result as any).error], [false, "FILES"]);
});

Deno.test("files named one by one: checked, listed on a dry run, removed on a real one", async () => {
  assertEquals(listedFiles([{ bucket: "landing", name: "Archive.zip" }]), [{ bucket: "landing", name: "Archive.zip" }]);
  assertEquals(listedFiles([]), null);
  assertEquals(listedFiles("landing/Archive.zip"), null);
  assertEquals(listedFiles([{ bucket: "landing", name: "../secrets" }]), null);
  assertEquals(listedFiles([{ bucket: "Landing!", name: "a" }]), null);
  assertEquals(listedFiles(Array.from({ length: 101 }, (_, i) => ({ bucket: "b", name: `${i}` }))), null);

  const { admin, removed } = fakes();
  const files = [{ bucket: "landing", name: "Archive.zip" }];
  assertEquals(await removeListedFiles(admin, files), { ok: true, dryRun: true, files });
  assertEquals(removed, []);
  const result = await removeListedFiles(admin, files, false);
  assertEquals(result, { ok: true, listed: 1, removed: 1 });
  assertEquals(removed, [{ bucket: "landing", paths: ["Archive.zip"] }]);
});
