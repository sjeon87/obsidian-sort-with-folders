import assert from "node:assert/strict";
import test from "node:test";
import {
  FolderTimestampResolver,
  FsStatLoader,
  getParentPath,
  normalizeTimestamp,
} from "../src/timestamp-resolver.ts";
import type {
  AdapterStatResult,
  FileLike,
  SortWithFoldersSettings,
  FolderLike,
} from "../src/types.ts";

const DEFAULT_SETTINGS: SortWithFoldersSettings = {
  enabled: true,
  placement: "mixed",
  timestampSource: "recursive",
  recursiveCreatedMode: "earliest",
  sortFoldersReverseAlphabetical: false,
  folderSortRules: {},
};

function makeFile(
  path: string,
  ctime: number,
  mtime: number,
  parent: FolderLike | null = null,
): FileLike {
  const name = path.split("/").pop() ?? path;
  const dot = name.lastIndexOf(".");
  const basename = dot > 0 ? name.slice(0, dot) : name;
  return {
    path,
    name,
    basename,
    parent,
    stat: { ctime, mtime },
  };
}

function makeFolder(
  path: string,
  children: Array<FileLike | FolderLike> = [],
  parent: FolderLike | null = null,
): FolderLike {
  const name = path === "" ? "" : (path.split("/").pop() ?? path);
  const folder: FolderLike = {
    path,
    name,
    parent,
    children: [],
    isRoot: () => path === "",
  };
  for (const child of children) {
    child.parent = folder;
    folder.children.push(child);
  }
  return folder;
}

function flushMicrotasks(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 15));
}

test("normalizeTimestamp rejects zero, negative, NaN, and non-numbers", () => {
  assert.equal(normalizeTimestamp(1700000000000), 1700000000000);
  assert.equal(normalizeTimestamp(0), null);
  assert.equal(normalizeTimestamp(-10), null);
  assert.equal(normalizeTimestamp(Number.NaN), null);
  assert.equal(normalizeTimestamp(Number.POSITIVE_INFINITY), null);
  assert.equal(normalizeTimestamp(undefined), null);
  assert.equal(normalizeTimestamp("123"), null);
});

test("getParentPath extracts nested, top-level, and root parent paths", () => {
  assert.equal(getParentPath("a/b/c.md"), "a/b");
  assert.equal(getParentPath("a/b"), "a");
  assert.equal(getParentPath("a"), "");
  assert.equal(getParentPath(""), null);
  assert.equal(getParentPath("/"), null);
});

test("recursive mode ignores zero ctime files and falls back to adapter.stat for empty folders", async () => {
  const statCalls: string[] = [];
  let notifyCount = 0;

  const loader = new FsStatLoader({
    stat: async (path) => {
      statCalls.push(path);
      if (path === "Empty") {
        return { type: "folder", ctime: 4000, mtime: 4500 };
      }
      return null;
    },
    normalizePath: (path) => path,
    onStatsUpdated: () => {
      notifyCount += 1;
    },
    debounceMs: 5,
    scheduleTimer: (cb, ms) => Number(setTimeout(cb, ms)),
    cancelTimer: (id) => clearTimeout(id),
  });
  const resolver = new FolderTimestampResolver(loader);

  const nonEmpty = makeFolder("Work", [
    makeFile("Work/zero-ctime.md", 0, 1000),
    makeFile("Work/valid.md", 2000, 3000),
  ]);
  const empty = makeFolder("Empty", []);

  // Non-empty folder resolves synchronously with zero adapter.stat calls
  assert.equal(resolver.resolveFolderTimestamp(nonEmpty, "ctime", DEFAULT_SETTINGS), 2000);
  assert.equal(resolver.resolveFolderTimestamp(nonEmpty, "mtime", DEFAULT_SETTINGS), 3000);
  assert.deepEqual(statCalls, []);

  // Empty folder queues async adapter.stat and returns null until loaded
  assert.equal(resolver.resolveFolderTimestamp(empty, "mtime", DEFAULT_SETTINGS), null);
  await flushMicrotasks();

  assert.deepEqual(statCalls, ["Empty"]);
  assert.equal(notifyCount, 1);
  assert.equal(resolver.resolveFolderTimestamp(empty, "ctime", DEFAULT_SETTINGS), 4000);
  assert.equal(resolver.resolveFolderTimestamp(empty, "mtime", DEFAULT_SETTINGS), 4500);
});

test("hybrid mode uses recursive mtime and filesystem ctime with fallback when OS ctime is 0", async () => {
  const loader = new FsStatLoader({
    stat: async (path): Promise<AdapterStatResult | null> => {
      if (path === "HasOsCtime") {
        return { type: "folder", ctime: 1200, mtime: 1300 };
      }
      if (path === "ZeroOsCtime") {
        return { type: "folder", ctime: 0, mtime: 1500 };
      }
      return null;
    },
    normalizePath: (path) => path,
    onStatsUpdated: () => {},
    debounceMs: 0,
    scheduleTimer: (cb, ms) => Number(setTimeout(cb, ms)),
    cancelTimer: (id) => clearTimeout(id),
  });
  const resolver = new FolderTimestampResolver(loader);
  const hybridSettings: SortWithFoldersSettings = {
    ...DEFAULT_SETTINGS,
    timestampSource: "hybrid",
  };

  const folderWithOs = makeFolder("HasOsCtime", [makeFile("HasOsCtime/a.md", 3000, 9000)]);
  const folderZeroOs = makeFolder("ZeroOsCtime", [makeFile("ZeroOsCtime/a.md", 2500, 8000)]);

  // Before async load finishes, ctime falls back to recursive immediately
  assert.equal(resolver.resolveFolderTimestamp(folderWithOs, "ctime", hybridSettings), 3000);
  assert.equal(resolver.resolveFolderTimestamp(folderZeroOs, "ctime", hybridSettings), 2500);
  // Modified time comes from recursive immediately
  assert.equal(resolver.resolveFolderTimestamp(folderWithOs, "mtime", hybridSettings), 9000);

  await flushMicrotasks();

  // After async load: folder with valid OS ctime uses 1200; folder with OS ctime=0 falls back to 2500
  assert.equal(resolver.resolveFolderTimestamp(folderWithOs, "ctime", hybridSettings), 1200);
  assert.equal(resolver.resolveFolderTimestamp(folderZeroOs, "ctime", hybridSettings), 2500);
  // Modified time remains recursive 9000 (not OS 1300)
  assert.equal(resolver.resolveFolderTimestamp(folderWithOs, "mtime", hybridSettings), 9000);
});

test("filesystem mode prefers adapter.stat for both ctime and mtime and falls back to recursive on null/0", async () => {
  const loader = new FsStatLoader({
    stat: async (path): Promise<AdapterStatResult | null> => {
      if (path === "DiskBacked") {
        return { type: "folder", ctime: 1111, mtime: 2222 };
      }
      if (path === "Missing") {
        return null;
      }
      return null;
    },
    normalizePath: (path) => path,
    onStatsUpdated: () => {},
    debounceMs: 0,
    scheduleTimer: (cb, ms) => Number(setTimeout(cb, ms)),
    cancelTimer: (id) => clearTimeout(id),
  });
  const resolver = new FolderTimestampResolver(loader);
  const fsSettings: SortWithFoldersSettings = {
    ...DEFAULT_SETTINGS,
    timestampSource: "filesystem",
  };

  const diskBacked = makeFolder("DiskBacked", [makeFile("DiskBacked/a.md", 5000, 6000)]);
  const missing = makeFolder("Missing", [makeFile("Missing/a.md", 7000, 8000)]);

  // Kick off async stat fetches
  assert.equal(resolver.resolveFolderTimestamp(diskBacked, "mtime", fsSettings), 6000);
  assert.equal(resolver.resolveFolderTimestamp(missing, "mtime", fsSettings), 8000);

  await flushMicrotasks();

  assert.equal(resolver.resolveFolderTimestamp(diskBacked, "ctime", fsSettings), 1111);
  assert.equal(resolver.resolveFolderTimestamp(diskBacked, "mtime", fsSettings), 2222);
  // Missing stat falls back to recursive
  assert.equal(resolver.resolveFolderTimestamp(missing, "ctime", fsSettings), 7000);
  assert.equal(resolver.resolveFolderTimestamp(missing, "mtime", fsSettings), 8000);
});

test("FsStatLoader enforces bounded concurrency, deduplicates requests, and avoids re-sort loops on null stats", async () => {
  let active = 0;
  let peakActive = 0;
  let totalCalls = 0;
  let notifyCount = 0;

  const loader = new FsStatLoader({
    maxConcurrency: 2,
    debounceMs: 25,
    normalizePath: (path) => path,
    onStatsUpdated: () => {
      notifyCount += 1;
    },
    scheduleTimer: (cb, ms) => Number(setTimeout(cb, ms)),
    cancelTimer: (id) => clearTimeout(id),
    stat: async (path) => {
      active += 1;
      peakActive = Math.max(peakActive, active);
      totalCalls += 1;
      await new Promise((resolve) => setTimeout(resolve, 6));
      active -= 1;
      if (path.startsWith("null-")) {
        return { type: "folder", ctime: 0, mtime: 0 };
      }
      return { type: "folder", ctime: 100, mtime: 200 };
    },
  });

  for (const name of ["f1", "f2", "f3", "f4", "f5", "f1", "f2"]) {
    loader.request(name);
  }
  await new Promise((resolve) => setTimeout(resolve, 90));

  assert.equal(peakActive, 2);
  assert.equal(totalCalls, 5);
  assert.equal(notifyCount, 1);

  // Requesting folders whose stat returned 0/0 caches them and does not trigger another notify
  notifyCount = 0;
  loader.request("null-1");
  loader.request("null-2");
  await new Promise((resolve) => setTimeout(resolve, 50));

  assert.equal(notifyCount, 0);
  assert.deepEqual(loader.getCached("null-1"), { ctime: null, mtime: null });

  // Requesting again hits cache with zero extra stat calls
  const before = totalCalls;
  loader.request("null-1");
  await flushMicrotasks();
  assert.equal(totalCalls, before);
});

test("FsStatLoader discards stale in-flight result and re-fetches if invalidated and re-requested", async () => {
  let attempt = 0;
  let resolveFirst!: (value: AdapterStatResult | null) => void;

  const loader = new FsStatLoader({
    normalizePath: (path) => path,
    onStatsUpdated: () => {},
    debounceMs: 0,
    scheduleTimer: (cb, ms) => Number(setTimeout(cb, ms)),
    cancelTimer: (id) => clearTimeout(id),
    stat: async () => {
      attempt += 1;
      if (attempt === 1) {
        return await new Promise<AdapterStatResult | null>((resolve) => {
          resolveFirst = resolve;
        });
      }
      return { type: "folder", ctime: 9000, mtime: 9999 };
    },
  });

  loader.request("Dynamic");
  // Invalidate while attempt #1 is still pending, then request again (as a sort pass would)
  loader.invalidatePath("Dynamic");
  loader.request("Dynamic");

  // Complete stale attempt #1 with old timestamp
  resolveFirst({ type: "folder", ctime: 1000, mtime: 1000 });
  await flushMicrotasks();

  assert.equal(attempt, 2);
  assert.deepEqual(loader.getCached("Dynamic"), { ctime: 9000, mtime: 9999 });
});

test("vault mutation hooks invalidate recursive ancestors and filesystem caches accurately", async () => {
  let diskMtime = 1000;
  const loader = new FsStatLoader({
    stat: async () => ({ type: "folder", ctime: 500, mtime: diskMtime }),
    normalizePath: (path) => path,
    onStatsUpdated: () => {},
    debounceMs: 0,
    scheduleTimer: (cb, ms) => Number(setTimeout(cb, ms)),
    cancelTimer: (id) => clearTimeout(id),
  });
  const resolver = new FolderTimestampResolver(loader);

  const note = makeFile("Parent/Child/note.md", 100, 200);
  const child = makeFolder("Parent/Child", [note]);
  const parent = makeFolder("Parent", [child]);

  // Populate recursive cache
  assert.equal(resolver.resolveFolderTimestamp(parent, "mtime", DEFAULT_SETTINGS), 200);

  // Mutate file mtime and fire onModify -> ancestor recursive caches update
  note.stat.mtime = 999;
  resolver.onModify(note);
  assert.equal(resolver.resolveFolderTimestamp(parent, "mtime", DEFAULT_SETTINGS), 999);

  // Populate filesystem cache for Parent/Child
  const fsSettings: SortWithFoldersSettings = {
    ...DEFAULT_SETTINGS,
    timestampSource: "filesystem",
  };
  resolver.resolveFolderTimestamp(child, "mtime", fsSettings);
  await flushMicrotasks();
  assert.equal(resolver.resolveFolderTimestamp(child, "mtime", fsSettings), 1000);

  // Adding a file inside Parent/Child invalidates Parent/Child's OS stat cache
  diskMtime = 2500;
  const newNote = makeFile("Parent/Child/new.md", 300, 300, child);
  child.children.push(newNote);
  resolver.onCreate(newNote);
  assert.equal(loader.getCached("Parent/Child"), undefined);

  resolver.resolveFolderTimestamp(child, "mtime", fsSettings);
  await flushMicrotasks();
  assert.equal(resolver.resolveFolderTimestamp(child, "mtime", fsSettings), 2500);
});

test("dispose cancels pending notifications and prevents post-unload stat writes", async () => {
  let notifyCount = 0;
  let resolveStat!: (value: AdapterStatResult | null) => void;

  const loader = new FsStatLoader({
    normalizePath: (path) => path,
    onStatsUpdated: () => {
      notifyCount += 1;
    },
    debounceMs: 5,
    scheduleTimer: (cb, ms) => Number(setTimeout(cb, ms)),
    cancelTimer: (id) => clearTimeout(id),
    stat: async () =>
      await new Promise<AdapterStatResult | null>((resolve) => {
        resolveStat = resolve;
      }),
  });

  loader.request("Pending");
  loader.dispose();
  resolveStat({ type: "folder", ctime: 1000, mtime: 2000 });
  await flushMicrotasks();

  assert.equal(notifyCount, 0);
  assert.equal(loader.getCached("Pending"), undefined);
});
