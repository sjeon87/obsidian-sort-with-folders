import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_SETTINGS, sanitizeSettings } from "../src/settings-schema.ts";

test("sanitizeSettings returns defaults for null, undefined, or non-object input", () => {
  assert.deepEqual(sanitizeSettings(null), DEFAULT_SETTINGS);
  assert.deepEqual(sanitizeSettings(undefined), DEFAULT_SETTINGS);
  assert.deepEqual(sanitizeSettings("invalid"), DEFAULT_SETTINGS);
  assert.notEqual(sanitizeSettings(null), DEFAULT_SETTINGS);
});

test("sanitizeSettings preserves valid values and falls back on invalid enum or type values", () => {
  const valid = sanitizeSettings({
    enabled: false,
    placement: "folders-first",
    timestampSource: "hybrid",
    recursiveCreatedMode: "latest",
    sortFoldersReverseAlphabetical: true,
    folderSortRules: {
      Work: "byModifiedTime",
      " Work/Archive ": "alphabetical",
    },
  });
  assert.deepEqual(valid, {
    enabled: false,
    placement: "folders-first",
    timestampSource: "hybrid",
    recursiveCreatedMode: "latest",
    sortFoldersReverseAlphabetical: true,
    folderSortRules: {
      Work: "byModifiedTime",
      "Work/Archive": "alphabetical",
    },
  });

  const invalid = sanitizeSettings({
    enabled: "yes",
    placement: "bottom",
    timestampSource: "cloud",
    recursiveCreatedMode: "median",
    sortFoldersReverseAlphabetical: 1,
    folderSortRules: {
      "/": "alphabetical",
      "": "alphabetical",
      Work: "random",
      Archive: 42,
      Valid: "byCreatedTimeReverse",
    },
  });
  assert.deepEqual(invalid, {
    ...DEFAULT_SETTINGS,
    folderSortRules: { Valid: "byCreatedTimeReverse" },
  });
});

test("sanitizeSettings drops invalid folder sort rule containers and keeps default map fresh", () => {
  for (const folderSortRules of [undefined, null, "rules", 42, [], ["Work"]]) {
    const sanitized = sanitizeSettings({ folderSortRules });
    assert.deepEqual(sanitized.folderSortRules, {});
  }

  const first = sanitizeSettings(null);
  const second = sanitizeSettings(null);
  assert.notEqual(first.folderSortRules, second.folderSortRules);
  assert.notEqual(first.folderSortRules, DEFAULT_SETTINGS.folderSortRules);
});
