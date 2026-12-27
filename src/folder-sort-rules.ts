import type { SortOrder } from "./types.ts";

export const SORT_ORDERS: readonly SortOrder[] = [
  "alphabetical",
  "alphabeticalReverse",
  "byModifiedTime",
  "byModifiedTimeReverse",
  "byCreatedTime",
  "byCreatedTimeReverse",
];

export const SORT_ORDER_LABELS: Record<SortOrder, string> = {
  alphabetical: "File name (A to Z)",
  alphabeticalReverse: "File name (Z to A)",
  byModifiedTime: "Modified time (new to old)",
  byModifiedTimeReverse: "Modified time (old to new)",
  byCreatedTime: "Created time (new to old)",
  byCreatedTimeReverse: "Created time (old to new)",
};

export const FOLDER_RULE_CONTROL_PREFIX = "folderSortRule:";

export const SORT_ORDER_OPTIONS: Record<string, string> = Object.fromEntries(
  SORT_ORDERS.map(
    (sortOrder) => [sortOrder, SORT_ORDER_LABELS[sortOrder]] as const,
  ),
);

export function isSortOrder(value: unknown): value is SortOrder {
  return (
    typeof value === "string" &&
    (SORT_ORDERS as readonly string[]).includes(value)
  );
}

export function normalizeFolderPath(path: string): string | null {
  const segments = path
    .trim()
    .replace(/\\/g, "/")
    .split("/")
    .filter((segment) => segment.length > 0);
  if (segments.length === 0) {
    return null;
  }
  return segments.join("/");
}

export function getParentFolderPath(path: string): string | null {
  const slashIndex = path.lastIndexOf("/");
  if (slashIndex === -1) {
    return null;
  }
  return path.slice(0, slashIndex);
}

export function getDirectFolderSortRule(
  rules: Readonly<Record<string, SortOrder>>,
  folderPath: string,
): SortOrder | undefined {
  const normalized = normalizeFolderPath(folderPath);
  if (normalized === null) {
    return undefined;
  }
  if (!Object.prototype.hasOwnProperty.call(rules, normalized)) {
    return undefined;
  }
  return rules[normalized];
}

export interface ResolvedFolderSortRule {
  path: string;
  sortOrder: SortOrder;
}

export function resolveFolderSortRule(
  rules: Readonly<Record<string, SortOrder>> | undefined,
  folderPath: string,
): ResolvedFolderSortRule | undefined {
  if (!rules) {
    return undefined;
  }
  let current = normalizeFolderPath(folderPath);
  while (current !== null) {
    if (Object.prototype.hasOwnProperty.call(rules, current)) {
      return { path: current, sortOrder: rules[current] };
    }
    current = getParentFolderPath(current);
  }
  return undefined;
}
