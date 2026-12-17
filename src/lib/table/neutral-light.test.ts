import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { neutralLight, restoreNeutralLight, setNeutralLight } from "./neutral-light.ts";

test("neutral light stays in this tab and does not rewrite the lamp", () => {
  const css = readFileSync(new URL("../../styles.css", import.meta.url), "utf8");
  const table = readFileSync(new URL("../../components/reading-table.tsx", import.meta.url), "utf8");
  assert.match(css, /\.table-overhead::before \{[^}]*ellipse 400% 400% at 140% -30%/s);
  assert.match(css, /\.marble-slab::before \{[^}]*height: 4px/s);
  assert.match(table, /rgb\(var\(--lamp-cast\) \/ \$\{table\.vignette \/ 180\}\)/);
  assert.match(css, /html\[data-neutral-light="on"\] \.table-overhead::before/);
  assert.equal(css.includes("html[data-neutral-light=\"on\"] .table-overhead::before") && css.includes("ellipse 400% 400% at 140% -30%"), true);
  const storage = new Map<string, string>();
  const dataset: Record<string, string> = {};
  const previousWindow = globalThis.window;
  const previousDocument = globalThis.document;
  Object.assign(globalThis, {
    window: {
      sessionStorage: {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => storage.set(key, value),
        removeItem: (key: string) => storage.delete(key),
      },
    },
    document: { documentElement: { dataset } },
  });
  try {
    setNeutralLight(true);
    assert.equal(neutralLight(), true);
    assert.equal(storage.get("solace-neutral-light"), "on");
    assert.equal(dataset.neutralLight, "on");
    assert.equal(storage.has("solace-theme"), false);
    setNeutralLight(false);
    restoreNeutralLight();
    assert.equal(neutralLight(), false);
    assert.equal("neutralLight" in dataset, false);
  } finally {
    Object.assign(globalThis, { window: previousWindow, document: previousDocument });
    setNeutralLight(false);
  }
});
