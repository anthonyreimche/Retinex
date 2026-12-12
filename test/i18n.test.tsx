// Retinex in the interface's language (Safelight 3.2.11, #326). Its text is
// keyed by the English: the panel reads it through api.i18n, and what it
// registers (the panel's title) Safelight translates under the same keys.
// Every locale file translates every key the extension shows.

import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { nodesOf } from "../src/curve-edit";
import { activate, deactivate } from "../src/index";
import { DEFAULT_TRANSMISSION } from "../src/model";
import { RetinexPanel, TIPS } from "../src/Panel";
import { qualified } from "../src/params";
import { React } from "../src/rt";
import manifest from "../safelight.json";
import { fakeApi } from "./support/fake-api";

const LOCALES = join(dirname(fileURLToPath(import.meta.url)), "..", "locales");
const locale = (code: string): Record<string, string> => JSON.parse(readFileSync(join(LOCALES, `${code}.json`), "utf8"));
const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

beforeAll(() => {
  const context = new Proxy({}, { get: (_t, key) => (key === "canvas" ? null : () => undefined), set: () => true });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context as CanvasRenderingContext2D);
  vi.stubGlobal(
    "Path2D",
    class {
      moveTo(): void {}
      lineTo(): void {}
    },
  );
});

afterEach(() => {
  cleanup();
  deactivate();
});

const select = (root: ParentNode, label: string) => {
  const found = root.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`);
  if (!found) throw new Error(`no select ${label}`);
  return found;
};

/** Every key Retinex shows: what it registers, and what its panel asks for in
 *  every state it has. */
function shownKeys(): Set<string> {
  const keys = new Set<string>();
  const rig = fakeApi({ [qualified("on")]: true });
  activate(rig.api);
  for (const p of rig.panels) keys.add(p.title);
  keys.add(manifest.name);
  const { container, getByText } = render(<RetinexPanel />);
  fireEvent.click(getByText("Advanced"));
  fireEvent.change(select(container, "Method"), { target: { value: "highlightsPlus" } });
  fireEvent.change(select(container, "Gamma"), { target: { value: "free" } });
  fireEvent.change(select(container, "Mask method"), { target: { value: "gaussian" } });
  fireEvent.change(select(container, "L=f(L) type"), { target: { value: "2" } });
  const node = nodesOf(DEFAULT_TRANSMISSION, true)[1];
  act(() => rig.editor("Transmission map").onChange(nodesOf(DEFAULT_TRANSMISSION, true).map((n, i) => (i === 1 ? { ...n, y: node.y + 0.05 } : n))));
  expect(container.querySelector('input[aria-label="Left tangent"]')).not.toBeNull();
  fireEvent.change(select(container, "Colour space"), { target: { value: "hslLog" } });
  for (const k of rig.asked) keys.add(k);
  return keys;
}

describe("Retinex in other languages", () => {
  it("declares the languages it ships, and needs the Safelight that reads them", () => {
    const files = readdirSync(LOCALES).map((f) => f.replace(/\.json$/, "")).sort();
    expect([...manifest.languages.available].sort()).toEqual(files);
    expect(manifest.minAppVersion).toBe("3.2.11");
  });

  it("translates every key it shows, in every language, with the same placeholders", () => {
    const keys = [...shownKeys()].sort();
    for (const code of manifest.languages.available) {
      const table = locale(code);
      expect(keys.filter((k) => !(k in table)), `${code} is missing`).toEqual([]);
      expect(Object.keys(table).filter((k) => !keys.includes(k)), `${code} has unused`).toEqual([]);
      for (const k of keys) expect(placeholders(table[k]), `${code} ${k}`).toEqual(placeholders(k));
    }
  });

  it("labels its controls in the language in use, and keeps Undo's step names in English", () => {
    const fr = locale("fr");
    const rig = fakeApi({ [qualified("on")]: true }, { language: "fr", messages: fr });
    activate(rig.api);
    const { container, getByText } = render(<RetinexPanel />);
    const labels = rig.sliders(container).map((s) => s.label);
    expect(labels).toContain(fr.Strength);
    expect(labels).not.toContain("Strength");
    expect(select(container, fr.Method).title).toBe(fr[TIPS.method ?? ""]);
    expect(getByText(fr.Reset)).toBeTruthy();
    expect([...container.querySelectorAll("section")].map((s) => s.getAttribute("aria-label"))).toContain(fr.Settings);
    const strength = rig.sliders(container).find((s) => s.label === fr.Strength);
    act(() => strength?.onCommit?.());
    expect(rig.commits).toEqual(["Retinex: strength"]);
  });

  it("names a curve's type and its tangents in the language in use", () => {
    const de = locale("de");
    const rig = fakeApi({ [qualified("on")]: true }, { language: "de", messages: de });
    activate(rig.api);
    const { container, getByText } = render(<RetinexPanel />);
    fireEvent.click(getByText(de.Advanced));
    const typeLabel = de["{curve} type"].replace("{curve}", de["Transmission map"]);
    expect(select(container, typeLabel)).toBeTruthy();
    const options = [...select(container, typeLabel).options].map((o) => o.textContent);
    expect(options).toContain(de["Control points"]);
    const node = nodesOf(DEFAULT_TRANSMISSION, true)[1];
    act(() => rig.editor(de["Transmission map"]).onChange(nodesOf(DEFAULT_TRANSMISSION, true).map((n, i) => (i === 1 ? { ...n, y: node.y + 0.05 } : n))));
    expect(container.querySelector(`input[aria-label="${de["Left tangent"]}"]`)).not.toBeNull();
  });
});
