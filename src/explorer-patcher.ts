import { resolveFolderSortRule } from "./folder-sort-rules.ts";
import { around } from "monkey-around";
import { shouldInterceptSortOrder, sortExplorerItems } from "./comparator.ts";
import type { FolderTimestampResolver } from "./timestamp-resolver.ts";
import type {
  FileExplorerItemLike,
  FileExplorerViewLike,
  SortWithFoldersSettings,
  FolderLike,
} from "./types.ts";

export interface LeafLike {
  view: unknown;
}

export interface FileExplorerPatcherDeps {
  getLeaves: () => LeafLike[];
  getApp: () => unknown;
  getSettings: () => SortWithFoldersSettings;
  resolver: FolderTimestampResolver;
}

export function isFileExplorerViewLike(view: unknown): view is FileExplorerViewLike {
  return (
    typeof view === "object" &&
    view !== null &&
    typeof (view as FileExplorerViewLike).getSortedFolderItems === "function"
  );
}

export class FileExplorerPatcher {
  private readonly deps: FileExplorerPatcherDeps;
  private readonly uninstallers: Array<() => void> = [];
  private patchedPrototypes = new WeakSet<object>();

  constructor(deps: FileExplorerPatcherDeps) {
    this.deps = deps;
  }

  isPatched(): boolean {
    return this.uninstallers.length > 0;
  }

  ensurePatched(): boolean {
    let newlyPatched = false;
    const leaves = this.deps.getLeaves();

    for (const leaf of leaves) {
      if (!isFileExplorerViewLike(leaf.view)) {
        continue;
      }
      const proto: unknown = Object.getPrototypeOf(leaf.view);
      if (typeof proto !== "object" || proto === null) {
        continue;
      }
      if (this.patchedPrototypes.has(proto)) {
        continue;
      }
      this.patchPrototype(proto);
      this.patchedPrototypes.add(proto);
      newlyPatched = true;
    }

    return newlyPatched;
  }

  refreshAll(immediate = false): void {
    const leaves = this.deps.getLeaves();
    for (const leaf of leaves) {
      if (!isFileExplorerViewLike(leaf.view)) {
        continue;
      }
      if (immediate && typeof leaf.view.sort === "function") {
        leaf.view.sort();
      } else if (typeof leaf.view.requestSort === "function") {
        leaf.view.requestSort();
      } else if (typeof leaf.view.sort === "function") {
        leaf.view.sort();
      }
    }
  }

  unload(): void {
    while (this.uninstallers.length > 0) {
      const uninstall = this.uninstallers.pop();
      uninstall?.();
    }
    this.patchedPrototypes = new WeakSet<object>();
    this.deps.resolver.dispose();
    this.refreshAll(true);
  }

  private patchPrototype(proto: FileExplorerViewLike): void {
    const { deps } = this;

    const factories: {
      sort?: (
        next: FileExplorerViewLike["sort"],
      ) => (this: FileExplorerViewLike) => void;
      getSortedFolderItems: (
        next: FileExplorerViewLike["getSortedFolderItems"],
      ) => (this: FileExplorerViewLike, folder: FolderLike) => FileExplorerItemLike[];
    } = {
      getSortedFolderItems(next) {
        return function (
          this: FileExplorerViewLike,
          folder: FolderLike,
        ): FileExplorerItemLike[] {
          const baseItems = next ? next.call(this, folder) : [];
          if (this.app !== undefined && this.app !== deps.getApp()) {
            return baseItems;
          }
          const settings = deps.getSettings();
          if (!settings.enabled) {
            return baseItems;
          }
          const folderRule = resolveFolderSortRule(
            settings.folderSortRules,
            folder.path,
          );
          if (folderRule !== undefined) {
            return sortExplorerItems(
              baseItems,
              folderRule.sortOrder,
              settings,
              (item, metric) =>
                deps.resolver.resolveItemTimestamp(item, metric, settings),
              { forceSortOrder: true },
            );
          }
          if (!shouldInterceptSortOrder(this.sortOrder, settings)) {
            return baseItems;
          }
          return sortExplorerItems(baseItems, this.sortOrder, settings, (item, metric) =>
            deps.resolver.resolveItemTimestamp(item, metric, settings),
          );
        };
      },
    };

    if (typeof proto.sort === "function") {
      factories.sort = (next) => {
        return function (this: FileExplorerViewLike): void {
          if (this.app === undefined || this.app === deps.getApp()) {
            deps.resolver.clearRecursiveCache();
          }
          next?.call(this);
        };
      };
    }

    const uninstall = around(proto, factories);
    this.uninstallers.push(uninstall);
  }
}
