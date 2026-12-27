import assert from "node:assert/strict";
import test from "node:test";
import {
  getDirectFolderSortRule,
  normalizeFolderPath,
  resolveFolderSortRule,
} from "../src/folder-sort-rules.ts";
import type { SortOrder } from "../src/types.ts";

test("normalizeFolderPath trims separators and rejects empty or root paths", () => {
  assert.equal(normalizeFolderPath(" Work/Archive "), "Work/Archive");
  assert.equal(normalizeFolderPath("/Work//Archive/"), "Work/Archive");
  assert.equal(normalizeFolderPath("Work\\Archive"), "Work/Archive");
  assert.equal(normalizeFolderPath(""), null);
  assert.equal(normalizeFolderPath("/"), null);
  assert.equal(normalizeFolderPath("  /  "), null);
});

test("folder sort rules resolve the nearest ancestor rule", () => {
  const rules: Record<string, SortOrder> = {
    Projects: "byModifiedTime",
    "Projects/Archive": "alphabetical",
    "Projects/Archive/2025": "byCreatedTimeReverse",
  };

  assert.deepEqual(resolveFolderSortRule(rules, "Projects"), {
    path: "Projects",
    sortOrder: "byModifiedTime",
  });
  assert.deepEqual(resolveFolderSortRule(rules, "Projects/Sub/Deep"), {
    path: "Projects",
    sortOrder: "byModifiedTime",
  });
  assert.deepEqual(resolveFolderSortRule(rules, "Projects/Archive"), {
    path: "Projects/Archive",
    sortOrder: "alphabetical",
  });
  assert.deepEqual(resolveFolderSortRule(rules, "Projects/Archive/2025/Q1"), {
    path: "Projects/Archive/2025",
    sortOrder: "byCreatedTimeReverse",
  });
  assert.equal(resolveFolderSortRule(rules, "Other"), undefined);
  assert.equal(resolveFolderSortRule(rules, "/"), undefined);
});

test("folder sort rule lookups ignore inherited object properties", () => {
  assert.equal(getDirectFolderSortRule({}, "toString"), undefined);
  assert.equal(getDirectFolderSortRule({}, "constructor"), undefined);
  assert.equal(resolveFolderSortRule({}, "toString/child"), undefined);
});
