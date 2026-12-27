import { isSortOrder, normalizeFolderPath } from "./folder-sort-rules.ts";
import type {
  SortWithFoldersSettings,
  FolderPlacement,
  FolderSortRules,
  RecursiveCreatedMode,
  SortOrder,
  TimestampSource,
} from "./types.ts";

export const DEFAULT_SETTINGS: SortWithFoldersSettings = {
  enabled: true,
  placement: "mixed",
  timestampSource: "recursive",
  recursiveCreatedMode: "earliest",
  sortFoldersReverseAlphabetical: false,
  folderSortRules: {},
};

const VALID_PLACEMENTS: readonly FolderPlacement[] = ["mixed", "folders-first"];
const VALID_TIMESTAMP_SOURCES: readonly TimestampSource[] = [
  "recursive",
  "hybrid",
  "filesystem",
];
const VALID_CREATED_MODES: readonly RecursiveCreatedMode[] = ["earliest", "latest"];

function isOneOf<T extends string>(value: unknown, allowed: readonly T[]): value is T {
  return typeof value === "string" && (allowed as readonly string[]).includes(value);
}

function sanitizeFolderSortRules(raw: unknown): FolderSortRules {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return {};
  }
  const entries: Array<[string, SortOrder]> = [];
  for (const [rawPath, rawOrder] of Object.entries(raw as Record<string, unknown>)) {
    if (!isSortOrder(rawOrder)) {
      continue;
    }
    const path = normalizeFolderPath(rawPath);
    if (path === null) {
      continue;
    }
    entries.push([path, rawOrder]);
  }
  return Object.fromEntries(entries);
}

export function sanitizeSettings(raw: unknown): SortWithFoldersSettings {
  const input =
    typeof raw === "object" && raw !== null
      ? (raw as Partial<Record<keyof SortWithFoldersSettings, unknown>>)
      : {};

  return Object.assign({}, DEFAULT_SETTINGS, {
    enabled:
      typeof input.enabled === "boolean" ? input.enabled : DEFAULT_SETTINGS.enabled,
    placement: isOneOf(input.placement, VALID_PLACEMENTS)
      ? input.placement
      : DEFAULT_SETTINGS.placement,
    timestampSource: isOneOf(input.timestampSource, VALID_TIMESTAMP_SOURCES)
      ? input.timestampSource
      : DEFAULT_SETTINGS.timestampSource,
    recursiveCreatedMode: isOneOf(input.recursiveCreatedMode, VALID_CREATED_MODES)
      ? input.recursiveCreatedMode
      : DEFAULT_SETTINGS.recursiveCreatedMode,
    sortFoldersReverseAlphabetical:
      typeof input.sortFoldersReverseAlphabetical === "boolean"
        ? input.sortFoldersReverseAlphabetical
        : DEFAULT_SETTINGS.sortFoldersReverseAlphabetical,
    folderSortRules: sanitizeFolderSortRules(input.folderSortRules),
  });
}
