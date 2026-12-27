import assert from "node:assert/strict";
import test from "node:test";
import { FileExplorerPatcher, type LeafLike } from "../src/explorer-patcher.ts";
import { FolderTimestampResolver, FsStatLoader } from "../src/timestamp-resolver.ts";
import type {
  FileExplorerItemLike,
  FileLike,
  SortWithFoldersSettings,
  FolderLike,
} from "../src/types.ts";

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

class MockFileExplorerView {
  app: unknown;
  sortOrder: string;
  sortCalls = 0;
  requestSortCalls = 0;
  lastRootOrder: string[] = [];
  root: FolderLike;

  constructor(app: unknown, root: FolderLike, sortOrder = "byModifiedTime") {
    this.app = app;
    this.root = root;
    this.sortOrder = sortOrder;
  }

  sort(): void {
    this.sortCalls += 1;
    const sorted = this.getSortedFolderItems(this.root);
    this.lastRootOrder = sorted.map((item) => item.file.path);
  }

  requestSort(): void {
    this.requestSortCalls += 1;
    this.sort();
  }

  // Mirrors Obsidian's native behavior: folders always on top sorted A-Z, files sorted by mtime desc
  getSortedFolderItems(folder: FolderLike): FileExplorerItemLike[] {
    const copy = folder.children.slice();
    copy.sort((a, b) => {
      const aIsFolder = "children" in a;
      const bIsFolder = "children" in b;
      if (aIsFolder || bIsFolder) {
        if (aIsFolder && !bIsFolder) return -1;
        if (!aIsFolder && bIsFolder) return 1;
        return a.name.localeCompare(b.name);
      }
      const aFile = a as FileLike;
      const bFile = b as FileLike;
      return bFile.stat.mtime - aFile.stat.mtime;
    });
    return copy.map((file) => ({ file }));
  }
}

test("FileExplorerPatcher patches prototype once, sorts folders by date, and restores cleanly on unload", () => {
  const app = { id: "primary-app" };
  const folderA = makeFolder("Alpha", [makeFile("Alpha/a.md", 100, 200)]);
  const folderZ = makeFolder("Zeta", [makeFile("Zeta/z.md", 300, 800)]);
  const noteMid = makeFile("mid.md", 200, 500);
  const noteTop = makeFile("top.md", 400, 1000);
  const root = makeFolder("", [folderA, folderZ, noteMid, noteTop]);

  const view = new MockFileExplorerView(app, root, "byModifiedTime");
  const deferredLeaf: LeafLike = { view: { isDeferred: true } };
  const leaves: LeafLike[] = [deferredLeaf, { view }];

  const settings: SortWithFoldersSettings = {
    enabled: true,
    placement: "mixed",
    timestampSource: "recursive",
    recursiveCreatedMode: "earliest",
    sortFoldersReverseAlphabetical: false,
    folderSortRules: {},
  };

  const loader = new FsStatLoader({
    stat: async () => null,
    normalizePath: (path) => path,
    onStatsUpdated: () => {},
    debounceMs: 0,
    scheduleTimer: (cb, ms) => Number(setTimeout(cb, ms)),
    cancelTimer: (id) => clearTimeout(id),
  });
  const resolver = new FolderTimestampResolver(loader);

  const patcher = new FileExplorerPatcher({
    getLeaves: () => leaves,
    getApp: () => app,
    getSettings: () => settings,
    resolver,
  });

  // Before patch: Obsidian native order (folders A-Z first, then files by mtime)
  view.sort();
  assert.deepEqual(view.lastRootOrder, ["Alpha", "Zeta", "top.md", "mid.md"]);

  // Patching skips deferred leaf and patches real FileExplorerView prototype once
  assert.equal(patcher.ensurePatched(), true);
  assert.equal(patcher.ensurePatched(), false);
  assert.equal(patcher.isPatched(), true);

  patcher.refreshAll(true);
  assert.deepEqual(view.lastRootOrder, ["top.md", "Zeta", "mid.md", "Alpha"]);

  // Switching to folders-first dynamically updates sorting on next sort
  settings.placement = "folders-first";
  patcher.refreshAll(true);
  assert.deepEqual(view.lastRootOrder, ["Zeta", "Alpha", "top.md", "mid.md"]);

  // Alphabetical order passes straight through untouched
  view.sortOrder = "alphabetical";
  view.sort();
  assert.deepEqual(view.lastRootOrder, ["Alpha", "Zeta", "top.md", "mid.md"]);

  // Back to byModifiedTime and unload -> restores native Obsidian behavior immediately
  view.sortOrder = "byModifiedTime";
  settings.placement = "mixed";
  patcher.refreshAll(true);
  assert.deepEqual(view.lastRootOrder, ["top.md", "Zeta", "mid.md", "Alpha"]);

  patcher.unload();
  assert.equal(patcher.isPatched(), false);
  assert.deepEqual(view.lastRootOrder, ["Alpha", "Zeta", "top.md", "mid.md"]);
});

test("FileExplorerPatcher clears recursive cache on each sort pass so silent stat updates take effect", () => {
  const app = { id: "primary-app" };
  const note = makeFile("Folder/note.md", 100, 100);
  const folder = makeFolder("Folder", [note]);
  const other = makeFile("other.md", 200, 500);
  const root = makeFolder("", [folder, other]);

  const view = new MockFileExplorerView(app, root, "byModifiedTime");
  const settings: SortWithFoldersSettings = {
    enabled: true,
    placement: "mixed",
    timestampSource: "recursive",
    recursiveCreatedMode: "earliest",
    sortFoldersReverseAlphabetical: false,
    folderSortRules: {},
  };

  const loader = new FsStatLoader({
    stat: async () => null,
    normalizePath: (path) => path,
    onStatsUpdated: () => {},
    debounceMs: 0,
    scheduleTimer: (cb, ms) => Number(setTimeout(cb, ms)),
    cancelTimer: (id) => clearTimeout(id),
  });
  const resolver = new FolderTimestampResolver(loader);
  const patcher = new FileExplorerPatcher({
    getLeaves: () => [{ view }],
    getApp: () => app,
    getSettings: () => settings,
    resolver,
  });

  patcher.ensurePatched();
  view.sort();
  assert.deepEqual(view.lastRootOrder, ["other.md", "Folder"]);

  // Mutate file mtime directly without calling resolver.onModify
  note.stat.mtime = 900;
  view.sort();
  assert.deepEqual(view.lastRootOrder, ["Folder", "other.md"]);

  patcher.unload();
});

test("FileExplorerPatcher applies folder-specific sort rules with nearest-folder precedence", () => {
  const app = { id: "primary-app" };
  const subAlpha = makeFile("Work/Sub/alpha.md", 100, 200);
  const subBeta = makeFile("Work/Sub/beta.md", 200, 800);
  const sub = makeFolder("Work/Sub", [subAlpha, subBeta]);
  const workApple = makeFile("Work/apple.md", 100, 100);
  const workZebra = makeFile("Work/zebra.md", 300, 900);
  const work = makeFolder("Work", [sub, workApple, workZebra]);
  const root = makeFolder("", [work]);

  const view = new MockFileExplorerView(app, root, "byModifiedTime");
  const settings: SortWithFoldersSettings = {
    enabled: true,
    placement: "mixed",
    timestampSource: "recursive",
    recursiveCreatedMode: "earliest",
    sortFoldersReverseAlphabetical: false,
    folderSortRules: { Work: "alphabetical" },
  };

  const loader = new FsStatLoader({
    stat: async () => null,
    normalizePath: (path) => path,
    onStatsUpdated: () => {},
    debounceMs: 0,
    scheduleTimer: (cb, ms) => Number(setTimeout(cb, ms)),
    cancelTimer: (id) => clearTimeout(id),
  });
  const resolver = new FolderTimestampResolver(loader);
  const patcher = new FileExplorerPatcher({
    getLeaves: () => [{ view }],
    getApp: () => app,
    getSettings: () => settings,
    resolver,
  });

  patcher.ensurePatched();
  const getPaths = (folder: FolderLike): string[] =>
    view.getSortedFolderItems(folder).map((entry) => entry.file.path);

  // Global sort is byModifiedTime; Work overrides it to alphabetical.
  assert.deepEqual(getPaths(work), ["Work/Sub", "Work/apple.md", "Work/zebra.md"]);

  // Sub inherits Work's alphabetical rule instead of using global byModifiedTime.
  assert.deepEqual(getPaths(sub), ["Work/Sub/alpha.md", "Work/Sub/beta.md"]);

  // A direct rule on Sub wins over the inherited Work rule.
  settings.folderSortRules["Work/Sub"] = "byModifiedTime";
  assert.deepEqual(getPaths(sub), ["Work/Sub/beta.md", "Work/Sub/alpha.md"]);
  assert.deepEqual(getPaths(work), ["Work/Sub", "Work/apple.md", "Work/zebra.md"]);

  // A date rule on Work sorts folders and files together using resolved timestamps.
  settings.folderSortRules["Work"] = "byModifiedTime";
  delete settings.folderSortRules["Work/Sub"];
  assert.deepEqual(getPaths(work), ["Work/zebra.md", "Work/Sub", "Work/apple.md"]);

  // Disabling the plugin ignores folder-specific rules.
  settings.enabled = false;
  assert.deepEqual(getPaths(work), ["Work/Sub", "Work/zebra.md", "Work/apple.md"]);

  patcher.unload();
});

test("FileExplorerPatcher ignores views belonging to a different app instance", () => {
  const primaryApp = { id: "primary" };
  const foreignApp = { id: "foreign" };
  const folder = makeFolder("Alpha", [makeFile("Alpha/a.md", 100, 100)]);
  const file = makeFile("newer.md", 200, 900);
  const root = makeFolder("", [folder, file]);

  const primaryView = new MockFileExplorerView(primaryApp, root, "byModifiedTime");
  const foreignView = new MockFileExplorerView(foreignApp, root, "byModifiedTime");

  const settings: SortWithFoldersSettings = {
    enabled: true,
    placement: "mixed",
    timestampSource: "recursive",
    recursiveCreatedMode: "earliest",
    sortFoldersReverseAlphabetical: false,
    folderSortRules: {},
  };

  const loader = new FsStatLoader({
    stat: async () => null,
    normalizePath: (path) => path,
    onStatsUpdated: () => {},
    debounceMs: 0,
    scheduleTimer: (cb, ms) => Number(setTimeout(cb, ms)),
    cancelTimer: (id) => clearTimeout(id),
  });
  const resolver = new FolderTimestampResolver(loader);
  const patcher = new FileExplorerPatcher({
    getLeaves: () => [{ view: primaryView }],
    getApp: () => primaryApp,
    getSettings: () => settings,
    resolver,
  });

  patcher.ensurePatched();
  primaryView.sort();
  foreignView.sort();

  assert.deepEqual(primaryView.lastRootOrder, ["newer.md", "Alpha"]);
  assert.deepEqual(foreignView.lastRootOrder, ["Alpha", "newer.md"]);

  patcher.unload();
});
