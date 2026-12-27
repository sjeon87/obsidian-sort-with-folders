import assert from "node:assert/strict";
import test from "node:test";
import {
  compareNatural,
  parseDateSortOrder,
  shouldInterceptSortOrder,
  sortExplorerItems,
} from "../src/comparator.ts";
import { FolderTimestampResolver, FsStatLoader } from "../src/timestamp-resolver.ts";
import type {
  AdapterStatResult,
  FileExplorerItemLike,
  FileLike,
  SortWithFoldersSettings,
  FolderLike,
} from "../src/types.ts";

const BASE_SETTINGS: SortWithFoldersSettings = {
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

function createResolver(fsMap: Record<string, AdapterStatResult | null> = {}): {
  resolver: FolderTimestampResolver;
  loader: FsStatLoader;
} {
  const loader = new FsStatLoader({
    stat: async (path) => fsMap[path] ?? null,
    normalizePath: (path) => path.replace(/^\/+|\/+$/g, ""),
    onStatsUpdated: () => {},
    debounceMs: 0,
    scheduleTimer: (cb, ms) => Number(setTimeout(cb, ms)),
    cancelTimer: (id) => clearTimeout(id),
  });
  return { resolver: new FolderTimestampResolver(loader), loader };
}

function toItems(nodes: Array<FileLike | FolderLike>): FileExplorerItemLike[] {
  return nodes.map((file) => ({ file }));
}

test("parseDateSortOrder recognizes all four Obsidian date sort orders", () => {
  assert.deepEqual(parseDateSortOrder("byModifiedTime"), { metric: "mtime", direction: "desc" });
  assert.deepEqual(parseDateSortOrder("byModifiedTimeReverse"), {
    metric: "mtime",
    direction: "asc",
  });
  assert.deepEqual(parseDateSortOrder("byCreatedTime"), { metric: "ctime", direction: "desc" });
  assert.deepEqual(parseDateSortOrder("byCreatedTimeReverse"), {
    metric: "ctime",
    direction: "asc",
  });
  assert.equal(parseDateSortOrder("alphabetical"), null);
  assert.equal(parseDateSortOrder("alphabeticalReverse"), null);
  assert.equal(parseDateSortOrder("unknownCustomOrder"), null);
  assert.equal(parseDateSortOrder(undefined), null);
});

test("shouldInterceptSortOrder respects enabled flag and reverse alphabetical option", () => {
  assert.equal(shouldInterceptSortOrder("byModifiedTime", BASE_SETTINGS), true);
  assert.equal(shouldInterceptSortOrder("byCreatedTimeReverse", BASE_SETTINGS), true);
  assert.equal(shouldInterceptSortOrder("alphabetical", BASE_SETTINGS), false);
  assert.equal(shouldInterceptSortOrder("alphabeticalReverse", BASE_SETTINGS), false);
  assert.equal(
    shouldInterceptSortOrder("alphabeticalReverse", {
      ...BASE_SETTINGS,
      sortFoldersReverseAlphabetical: true,
    }),
    true,
  );
  assert.equal(
    shouldInterceptSortOrder("byModifiedTime", { ...BASE_SETTINGS, enabled: false }),
    false,
  );
});

test("mixed placement sorts folders and files together by modified time (desc & asc)", () => {
  const alphaFolder = makeFolder("Alpha", [
    makeFile("Alpha/old.md", 100, 150),
    makeFile("Alpha/latest.md", 200, 500),
  ]);
  const betaFolder = makeFolder("Beta", [
    makeFolder("Beta/Nested", [makeFile("Beta/Nested/deep.md", 50, 250)]),
  ]);
  const fileRecent = makeFile("recent.md", 300, 600);
  const fileMiddle = makeFile("middle.md", 250, 350);
  const fileOldest = makeFile("oldest.md", 10, 100);

  const { resolver } = createResolver();
  const items = toItems([alphaFolder, betaFolder, fileOldest, fileMiddle, fileRecent]);

  const desc = sortExplorerItems(items, "byModifiedTime", BASE_SETTINGS, (item, metric) =>
    resolver.resolveItemTimestamp(item, metric, BASE_SETTINGS),
  );
  assert.deepEqual(
    desc.map((entry) => entry.file.path),
    ["recent.md", "Alpha", "middle.md", "Beta", "oldest.md"],
  );

  const asc = sortExplorerItems(items, "byModifiedTimeReverse", BASE_SETTINGS, (item, metric) =>
    resolver.resolveItemTimestamp(item, metric, BASE_SETTINGS),
  );
  assert.deepEqual(
    asc.map((entry) => entry.file.path),
    ["oldest.md", "Beta", "middle.md", "Alpha", "recent.md"],
  );
});

test("folders-first placement keeps folders above files while sorting both by date", () => {
  const settings: SortWithFoldersSettings = {
    ...BASE_SETTINGS,
    placement: "folders-first",
  };
  const folderOld = makeFolder("Alpha", [makeFile("Alpha/a.md", 100, 200)]);
  const folderNew = makeFolder("Zeta", [makeFile("Zeta/z.md", 300, 900)]);
  const fileNewest = makeFile("top.md", 500, 1000);
  const fileOlder = makeFile("bottom.md", 50, 100);

  const { resolver } = createResolver();
  const items = toItems([folderOld, folderNew, fileOlder, fileNewest]);

  const desc = sortExplorerItems(items, "byModifiedTime", settings, (item, metric) =>
    resolver.resolveItemTimestamp(item, metric, settings),
  );
  assert.deepEqual(
    desc.map((entry) => entry.file.path),
    ["Zeta", "Alpha", "top.md", "bottom.md"],
  );

  const asc = sortExplorerItems(items, "byModifiedTimeReverse", settings, (item, metric) =>
    resolver.resolveItemTimestamp(item, metric, settings),
  );
  assert.deepEqual(
    asc.map((entry) => entry.file.path),
    ["Alpha", "Zeta", "bottom.md", "top.md"],
  );
});

test("created date sorting supports earliest vs latest recursive aggregation", () => {
  const projectA = makeFolder("Project A", [
    makeFile("Project A/first.md", 100, 100),
    makeFile("Project A/newest.md", 900, 900),
  ]);
  const projectB = makeFolder("Project B", [
    makeFile("Project B/only.md", 500, 500),
  ]);
  const noteMid = makeFile("mid.md", 300, 300);

  const { resolver } = createResolver();
  const items = toItems([projectA, projectB, noteMid]);

  const earliestSettings: SortWithFoldersSettings = {
    ...BASE_SETTINGS,
    recursiveCreatedMode: "earliest",
  };
  const byEarliest = sortExplorerItems(items, "byCreatedTime", earliestSettings, (item, metric) =>
    resolver.resolveItemTimestamp(item, metric, earliestSettings),
  );
  // Project B (500) > mid.md (300) > Project A (min ctime 100)
  assert.deepEqual(
    byEarliest.map((entry) => entry.file.path),
    ["Project B", "mid.md", "Project A"],
  );

  const latestSettings: SortWithFoldersSettings = {
    ...BASE_SETTINGS,
    recursiveCreatedMode: "latest",
  };
  const byLatest = sortExplorerItems(items, "byCreatedTime", latestSettings, (item, metric) =>
    resolver.resolveItemTimestamp(item, metric, latestSettings),
  );
  // Project A (max ctime 900) > Project B (500) > mid.md (300)
  assert.deepEqual(
    byLatest.map((entry) => entry.file.path),
    ["Project A", "Project B", "mid.md"],
  );
});

test("unavailable timestamps sort after valid timestamps in both directions and tie-break naturally", () => {
  const empty10 = makeFolder("Folder 10", []);
  const empty2 = makeFolder("Folder 2", []);
  const fileOld = makeFile("old.md", 100, 100);
  const fileNew = makeFile("new.md", 500, 500);

  const { resolver } = createResolver();
  const items = toItems([empty10, empty2, fileOld, fileNew]);

  const desc = sortExplorerItems(items, "byModifiedTime", BASE_SETTINGS, (item, metric) =>
    resolver.resolveItemTimestamp(item, metric, BASE_SETTINGS),
  );
  assert.deepEqual(
    desc.map((entry) => entry.file.path),
    ["new.md", "old.md", "Folder 2", "Folder 10"],
  );

  const asc = sortExplorerItems(items, "byModifiedTimeReverse", BASE_SETTINGS, (item, metric) =>
    resolver.resolveItemTimestamp(item, metric, BASE_SETTINGS),
  );
  assert.deepEqual(
    asc.map((entry) => entry.file.path),
    ["old.md", "new.md", "Folder 2", "Folder 10"],
  );
});

test("tie-breaking puts folder before file when display name and full name tie", () => {
  const folder = makeFolder("Notes", [makeFile("Notes/a.md", 500, 500)]);
  const file = makeFile("Notes.md", 500, 500);
  const { resolver } = createResolver();

  const sorted = sortExplorerItems(
    toItems([file, folder]),
    "byModifiedTime",
    BASE_SETTINGS,
    (item, metric) => resolver.resolveItemTimestamp(item, metric, BASE_SETTINGS),
  );
  // Both basename/name are "Notes"; full names are "Notes" vs "Notes.md"
  assert.deepEqual(
    sorted.map((entry) => entry.file.path),
    ["Notes", "Notes.md"],
  );
});

test("alphabeticalReverse optionally reverses folders while preserving file order", () => {
  const f1 = makeFolder("Folder 1");
  const f2 = makeFolder("Folder 2");
  const f10 = makeFolder("Folder 10");
  const noteZ = makeFile("z.md", 100, 100);
  const noteA = makeFile("a.md", 200, 200);
  const items = toItems([f1, f2, f10, noteZ, noteA]);

  const { resolver } = createResolver();

  const untouched = sortExplorerItems(items, "alphabeticalReverse", BASE_SETTINGS, (item, metric) =>
    resolver.resolveItemTimestamp(item, metric, BASE_SETTINGS),
  );
  assert.equal(untouched, items);

  const reversedSettings: SortWithFoldersSettings = {
    ...BASE_SETTINGS,
    sortFoldersReverseAlphabetical: true,
  };
  const reversed = sortExplorerItems(
    items,
    "alphabeticalReverse",
    reversedSettings,
    (item, metric) => resolver.resolveItemTimestamp(item, metric, reversedSettings),
  );
  assert.deepEqual(
    reversed.map((entry) => entry.file.path),
    ["Folder 10", "Folder 2", "Folder 1", "z.md", "a.md"],
  );
});

test("natural comparison handles numeric segments and Korean folder names", () => {
  assert.ok(compareNatural("Chapter 2", "Chapter 10") < 0);
  assert.ok(compareNatural("가나다", "마바사") < 0);
});

test("forced alphabetical orders fully re-sort mixed items for folder overrides", () => {
  const folderZ = makeFolder("Zeta");
  const folderA = makeFolder("Alpha");
  const fileB = makeFile("b.md", 500, 500);
  const fileA = makeFile("a.md", 100, 100);
  const items = toItems([folderZ, fileB, folderA, fileA]);
  const { resolver } = createResolver();

  const resolve = (item: Parameters<typeof resolver.resolveItemTimestamp>[0], metric: "mtime" | "ctime") =>
    resolver.resolveItemTimestamp(item, metric, BASE_SETTINGS);

  const untouched = sortExplorerItems(items, "alphabetical", BASE_SETTINGS, resolve);
  assert.equal(untouched, items);

  const asc = sortExplorerItems(items, "alphabetical", BASE_SETTINGS, resolve, {
    forceSortOrder: true,
  });
  assert.deepEqual(
    asc.map((entry) => entry.file.path),
    ["Alpha", "Zeta", "a.md", "b.md"],
  );

  const rev = sortExplorerItems(
    items,
    "alphabeticalReverse",
    BASE_SETTINGS,
    resolve,
    { forceSortOrder: true },
  );
  assert.deepEqual(
    rev.map((entry) => entry.file.path),
    ["Alpha", "Zeta", "b.md", "a.md"],
  );

  const reverseFolderSettings: SortWithFoldersSettings = {
    ...BASE_SETTINGS,
    sortFoldersReverseAlphabetical: true,
  };
  const revWithFolders = sortExplorerItems(
    items,
    "alphabeticalReverse",
    reverseFolderSettings,
    (item, metric) =>
      resolver.resolveItemTimestamp(item, metric, reverseFolderSettings),
    { forceSortOrder: true },
  );
  assert.deepEqual(
    revWithFolders.map((entry) => entry.file.path),
    ["Zeta", "Alpha", "b.md", "a.md"],
  );
});
