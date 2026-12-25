import {
  isFileLike,
  isFolderLike,
  type AbstractFileLike,
  type FileExplorerItemLike,
  type SortWithFoldersSettings,
  type SortDirection,
  type TimestampMetric,
} from "./types.ts";

export interface ParsedDateSortOrder {
  metric: TimestampMetric;
  direction: SortDirection;
}

const naturalCollator = new Intl.Collator(undefined, {
  usage: "sort",
  sensitivity: "base",
  numeric: true,
});

export function compareNatural(a: string, b: string): number {
  return naturalCollator.compare(a, b);
}

export function parseDateSortOrder(sortOrder: string | undefined): ParsedDateSortOrder | null {
  switch (sortOrder) {
    case "byModifiedTime":
      return { metric: "mtime", direction: "desc" };
    case "byModifiedTimeReverse":
      return { metric: "mtime", direction: "asc" };
    case "byCreatedTime":
      return { metric: "ctime", direction: "desc" };
    case "byCreatedTimeReverse":
      return { metric: "ctime", direction: "asc" };
    default:
      return null;
  }
}

export function shouldInterceptSortOrder(
  sortOrder: string | undefined,
  settings: SortWithFoldersSettings,
): boolean {
  if (!settings.enabled) {
    return false;
  }
  if (parseDateSortOrder(sortOrder) !== null) {
    return true;
  }
  return sortOrder === "alphabeticalReverse" && settings.sortFoldersReverseAlphabetical;
}

function getItemSortName(item: AbstractFileLike): string {
  if (isFileLike(item)) {
    return item.basename;
  }
  return item.name;
}

function compareByNameTieBreaker(a: AbstractFileLike, b: AbstractFileLike): number {
  const byDisplayName = compareNatural(getItemSortName(a), getItemSortName(b));
  if (byDisplayName !== 0) {
    return byDisplayName;
  }
  const byFullName = compareNatural(a.name, b.name);
  if (byFullName !== 0) {
    return byFullName;
  }
  const aIsFolder = isFolderLike(a);
  const bIsFolder = isFolderLike(b);
  if (aIsFolder !== bIsFolder) {
    return aIsFolder ? -1 : 1;
  }
  return 0;
}

export function sortExplorerItems<T extends FileExplorerItemLike>(
  items: T[],
  sortOrder: string | undefined,
  settings: SortWithFoldersSettings,
  resolveTimestamp: (item: AbstractFileLike, metric: TimestampMetric) => number | null,
): T[] {
  if (!settings.enabled || items.length <= 1) {
    return items;
  }

  if (sortOrder === "alphabeticalReverse") {
    if (!settings.sortFoldersReverseAlphabetical) {
      return items;
    }
    const folders: T[] = [];
    const nonFolders: T[] = [];
    for (const item of items) {
      if (isFolderLike(item.file)) {
        folders.push(item);
      } else {
        nonFolders.push(item);
      }
    }
    folders.sort((a, b) => -compareNatural(a.file.name, b.file.name));
    return [...folders, ...nonFolders];
  }

  const dateSort = parseDateSortOrder(sortOrder);
  if (!dateSort) {
    return items;
  }

  const entries = items.map((item) => ({
    item,
    isFolder: isFolderLike(item.file),
    timestamp: resolveTimestamp(item.file, dateSort.metric),
  }));

  entries.sort((a, b) => {
    if (settings.placement === "folders-first" && a.isFolder !== b.isFolder) {
      return a.isFolder ? -1 : 1;
    }

    if (a.timestamp !== null && b.timestamp !== null) {
      if (a.timestamp !== b.timestamp) {
        return dateSort.direction === "desc"
          ? b.timestamp - a.timestamp
          : a.timestamp - b.timestamp;
      }
    } else if (a.timestamp !== null) {
      return -1;
    } else if (b.timestamp !== null) {
      return 1;
    }

    return compareByNameTieBreaker(a.item.file, b.item.file);
  });

  return entries.map((entry) => entry.item);
}
