export type FolderPlacement = "mixed" | "folders-first";

export type TimestampSource = "recursive" | "hybrid" | "filesystem";

export type RecursiveCreatedMode = "earliest" | "latest";

export type SortOrder =
  | "alphabetical"
  | "alphabeticalReverse"
  | "byModifiedTime"
  | "byModifiedTimeReverse"
  | "byCreatedTime"
  | "byCreatedTimeReverse";

export type TimestampMetric = "mtime" | "ctime";

export type SortDirection = "desc" | "asc";

export type FolderSortRules = Record<string, SortOrder>;

export interface SortWithFoldersSettings {
  enabled: boolean;
  placement: FolderPlacement;
  timestampSource: TimestampSource;
  recursiveCreatedMode: RecursiveCreatedMode;
  sortFoldersReverseAlphabetical: boolean;
  folderSortRules: FolderSortRules;
}

export interface FileStatLike {
  ctime: number;
  mtime: number;
  size?: number;
}

export interface AbstractFileLike {
  path: string;
  name: string;
  parent: FolderLike | null;
}

export interface FileLike extends AbstractFileLike {
  basename: string;
  extension?: string;
  stat: FileStatLike;
}

export interface FolderLike extends AbstractFileLike {
  children: AbstractFileLike[];
  isRoot?: () => boolean;
}

export interface AdapterStatResult {
  type: "file" | "folder";
  ctime: number;
  mtime: number;
  size?: number;
}

export interface FileExplorerItemLike {
  file: AbstractFileLike;
}

export interface FileExplorerViewLike {
  app?: unknown;
  sortOrder?: string;
  ready?: boolean;
  sort?: () => void;
  requestSort?: () => void;
  getSortedFolderItems?: (folder: FolderLike) => FileExplorerItemLike[];
}

export function isFolderLike(item: AbstractFileLike | null | undefined): item is FolderLike {
  return (
    item != null &&
    "children" in item &&
    Array.isArray((item as { children?: unknown }).children)
  );
}

export function isFileLike(item: AbstractFileLike | null | undefined): item is FileLike {
  return (
    item != null &&
    !isFolderLike(item) &&
    "stat" in item &&
    (item as { stat?: unknown }).stat != null &&
    typeof (item as { stat?: unknown }).stat === "object"
  );
}
