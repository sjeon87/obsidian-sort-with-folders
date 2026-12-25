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
  });
  assert.deepEqual(valid, {
    enabled: false,
    placement: "folders-first",
    timestampSource: "hybrid",
    recursiveCreatedMode: "latest",
    sortFoldersReverseAlphabetical: true,
  });

  const invalid = sanitizeSettings({
    enabled: "yes",
    placement: "bottom",
    timestampSource: "cloud",
    recursiveCreatedMode: "median",
    sortFoldersReverseAlphabetical: 1,
  });
  assert.deepEqual(invalid, DEFAULT_SETTINGS);
});
