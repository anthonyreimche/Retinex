// The panel draws core's Slider and the kit's controls over the scope's bag,
// shows what the original shows for the current complexity, method, colour
// space, gamma, mask method and process view, writes the edit and its derived
// values live, and keeps the process view out of the edit.

import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { nodesOf } from "../src/curve-edit";
import { activate, deactivate } from "../src/index";
import { DEFAULT_PARAMS, DEFAULT_TRANSMISSION } from "../src/model";
import { RetinexPanel, TIPS } from "../src/Panel";
import { LABELS } from "../src/stage";
import { packCurve, qualified, readParams } from "../src/params";
import { React } from "../src/rt";
import { currentView, setView } from "../src/view";
import { fakeApi } from "./support/fake-api";
import { LABEL_COLUMN_PX, LARGER_TEXT_PX, labelWidth } from "./support/label-width";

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

function setup(params: Record<string, unknown> = {}) {
  const rig = fakeApi(params);
  activate(rig.api);
  const view = render(<RetinexPanel />);
  const labels = () => rig.sliders(view.container).map((s) => s.label);
  const slider = (label: string) => {
    const found = rig.sliders(view.container).find((s) => s.label === label);
    if (!found) throw new Error(`no slider ${label}`);
    return found;
  };
  const select = (label: string) => {
    const found = view.container.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`);
    if (!found) throw new Error(`no select ${label}`);
    return found;
  };
  const button = (label: string) => {
    const found = [...view.container.querySelectorAll("button")].find((b) => b.textContent === label);
    if (!found) throw new Error(`no button ${label}`);
    return found;
  };
  const sections = () => [...view.container.querySelectorAll("section")].map((s) => s.getAttribute("aria-label"));
  const sliderElements = () => [...view.container.querySelectorAll("[data-slider]")];
  const tip = (label: string) => slider(label).title ?? null;
  const sectionLabels = (title: string) => {
    const section = view.container.querySelector(`section[aria-label="${title}"]`);
    return section ? rig.sliders(section).map((s) => s.label) : [];
  };
  return { rig, view, labels, slider, select, button, sections, sliderElements, tip, sectionLabels };
}

afterEach(() => {
  act(() => setView("standard"));
  cleanup();
  deactivate();
});

describe("the panel", () => {
  it("draws no switch or title row of its own, since core's panel header carries the switch", () => {
    const { view } = setup({ [qualified("on")]: true });
    expect(view.container.querySelector('input[type="checkbox"]')).toBeNull();
    expect(view.container.textContent).not.toContain(LABELS.on);
    expect(view.container.querySelector('section[aria-label="Retinex"]')).toBeNull();
  });

  it("shows Standard's controls by default", () => {
    const { labels, sections, view } = setup();
    expect(labels()).toEqual(["Strength", "Radius", "Contrast", "Scale", "Threshold", "Offset"]);
    expect(sections()).toEqual(["Settings", "Transmission", "Gain and offset"]);
    expect(view.container.querySelector('select[aria-label="Process"]')).toBeNull();
  });

  it("shows the Highlight threshold for Highlight and Highlights+, and Highlights+'s protection", () => {
    const { labels, select } = setup();
    fireEvent.change(select("Method"), { target: { value: "highlight" } });
    expect(labels().slice(0, 4)).toEqual(["Strength", "Radius", "Contrast", "Highlight"]);
    expect(labels()).not.toContain("Protect from");
    fireEvent.change(select("Method"), { target: { value: "highlightsPlus" } });
    expect(labels().slice(0, 7)).toEqual(["Strength", "Radius", "Contrast", "Highlight", "Protect from", "Softness", "Protection"]);
  });

  it("commits the switch between Standard and Advanced with what it did, whatever it reset", () => {
    const { rig, button } = setup({ [qualified("on")]: true });
    fireEvent.click(button("Advanced"));
    fireEvent.click(button("Standard"));
    expect(rig.commits).toEqual(["Retinex: advanced", "Retinex: standard"]);
    expect(rig.details).toEqual(["Advanced", "Standard"]);
  });

  it("shows Advanced's mask, equalizer and tone mapping", () => {
    const { button, sections, select, labels, sectionLabels } = setup();
    fireEvent.click(button("Advanced"));
    expect(sections()).toEqual(["Mask", "Settings", "Equalizer", "Tone mapping", "Transmission", "Gain and offset"]);
    fireEvent.change(select("Mask method"), { target: { value: "gaussian" } });
    expect(sectionLabels("Mask")).toEqual(["Mask highs", "Highs width", "Mask lows", "Lows width", "Mask radius"]);
    fireEvent.change(select("Mask method"), { target: { value: "total" } });
    expect(labels()).not.toContain("Mask radius");
    fireEvent.change(select("Gamma"), { target: { value: "free" } });
    expect(sectionLabels("Equalizer")).toEqual(["Free gamma", "Slope"]);
  });

  it("keeps slider labels short and names each in full in its tooltip", () => {
    const { button, select, tip } = setup({ [qualified("iterations")]: 3 });
    fireEvent.change(select("Method"), { target: { value: "highlight" } });
    fireEvent.click(button("Advanced"));
    fireEvent.change(select("Mask method"), { target: { value: "gaussian" } });
    fireEvent.change(select("Gamma"), { target: { value: "free" } });
    const full: [string, string][] = [
      ["Highlight", LABELS.highlightThreshold],
      ["Mask highs", LABELS.maskHighlights],
      ["Highs width", LABELS.maskHighlightsWidth],
      ["Mask lows", LABELS.maskShadows],
      ["Lows width", LABELS.maskShadowsWidth],
      ["Free gamma", LABELS.gammaValue],
      ["Slope", LABELS.gammaSlope],
      ["Gaussian", LABELS.scaleGradient],
      ["Transmission", LABELS.transmissionGradient],
      ["Mix gradient", LABELS.strengthGradient],
    ];
    for (const [label, name] of full) expect(tip(label)?.startsWith(`${name}:`), label).toBe(true);
  });

  it("names every slider and choice uniquely, so each has its own accessible name", () => {
    const { button, select, labels, view } = setup({ [qualified("iterations")]: 3 });
    fireEvent.change(select("Method"), { target: { value: "highlightsPlus" } });
    fireEvent.click(button("Advanced"));
    fireEvent.change(select("Mask method"), { target: { value: "gaussian" } });
    fireEvent.change(select("Gamma"), { target: { value: "free" } });
    fireEvent.change(select("L=f(L) type"), { target: { value: "2" } });
    const choices = [...view.container.querySelectorAll("select")].map((s) => s.getAttribute("aria-label") ?? "");
    const seen = [...labels(), ...labels().map((label) => `${label} value`), ...choices];
    expect(seen.filter((label, i) => seen.indexOf(label) !== i)).toEqual([]);
  });

  it("keeps every slider label on one line in core's label column, under Larger text too", () => {
    const { button, select, labels } = setup({ [qualified("iterations")]: 3 });
    fireEvent.change(select("Method"), { target: { value: "highlightsPlus" } });
    fireEvent.click(button("Advanced"));
    fireEvent.change(select("Mask method"), { target: { value: "gaussian" } });
    fireEvent.change(select("Gamma"), { target: { value: "free" } });
    fireEvent.change(select("L=f(L) type"), { target: { value: "2" } });
    const wraps = labels().filter((label) => labelWidth(label, LARGER_TEXT_PX) > LABEL_COLUMN_PX);
    expect(wraps).toEqual([]);
  });

  it("insets its content by 12 px, as the core panels in the dock do", () => {
    const { view } = setup();
    expect((view.container.firstElementChild as HTMLElement).style.padding).toBe("12px");
  });

  it("hints its stages as soon as it shows, so their programs build before the tool is turned on", () => {
    const { rig } = setup();
    expect(rig.prewarms()).toBe(1);
  });

  it("hints its stages again when the photo's source reaches the renderer, while the tool is off", () => {
    const { rig, view } = setup();
    act(() => rig.sourceArrives());
    expect(rig.prewarms()).toBe(2);
    act(() => rig.replace({ [qualified("on")]: true }));
    act(() => rig.sourceArrives());
    expect(rig.prewarms()).toBe(2);
    view.unmount();
    expect(rig.sourceListeners()).toBe(0);
  });

  it("sets every run of sliders in a gap-2 stack, as the core panels do", () => {
    const { button, select, sliderElements } = setup({ [qualified("iterations")]: 3 });
    fireEvent.change(select("Method"), { target: { value: "highlightsPlus" } });
    fireEvent.click(button("Advanced"));
    fireEvent.change(select("Mask method"), { target: { value: "gaussian" } });
    fireEvent.change(select("Gamma"), { target: { value: "free" } });
    fireEvent.change(select("L=f(L) type"), { target: { value: "2" } });
    const loose = sliderElements()
      .filter((el) => el.closest("[data-stack]")?.getAttribute("data-gap") !== "2")
      .map((el) => el.textContent);
    expect(loose).toEqual(["Offset 0"]);
  });

  it("snaps a slider's value to its step, as typed and as the bag holds it", () => {
    const { rig, slider, select } = setup({ [qualified("on")]: true, [qualified("advanced")]: true, [qualified("gamma")]: 4, [qualified("gammaValue")]: 1.2345 });
    expect(slider("Free gamma").value).toBe(1.23);
    act(() => slider("Strength").onChange(20.6));
    expect(rig.params()[qualified("strength")]).toBe(21);
    act(() => slider("Slope").onChange(3.04));
    expect(rig.params()[qualified("gammaSlope")]).toBe(3);
    act(() => slider("Strength").onChange(500));
    expect(rig.params()[qualified("strength")]).toBe(100);
    fireEvent.change(select("L=f(L) type"), { target: { value: "2" } });
    act(() => slider("Lights").onChange(30.4));
    expect(readParams(rig.params()).lightnessCurve[5]).toBe(30);
    act(() => slider("Lights").onChange(500));
    expect(readParams(rig.params()).lightnessCurve[5]).toBe(100);
    act(() => slider("Mid split").onChange(50.37));
    expect(readParams(rig.params()).lightnessCurve[2]).toBe(0.5);
    act(() => slider("High split").onChange(200));
    expect(readParams(rig.params()).lightnessCurve[3]).toBe(0.95);
  });

  it("shows the L=f(L) curve of the colour space in use", () => {
    const { button, select, view } = setup();
    fireEvent.click(button("Advanced"));
    expect(view.container.querySelector('select[aria-label="L=f(L) type"]')).not.toBeNull();
    fireEvent.change(select("Colour space"), { target: { value: "hslLog" } });
    expect(view.container.querySelector('select[aria-label="L=f(L), HSL type"]')).not.toBeNull();
    expect(view.container.querySelector('select[aria-label="L=f(L) type"]')).toBeNull();
  });

  it("hides what the mask and unsharp views don't use", () => {
    const { button, select, labels, sections } = setup();
    fireEvent.click(button("Advanced"));
    fireEvent.change(select("Process"), { target: { value: "mask" } });
    expect(sections()).not.toContain("Tone mapping");
    expect(labels()).not.toContain("Threshold");
    expect(labels()).not.toContain("Offset");
  });

  it("keeps the process view out of the edit, as a view value", () => {
    const { rig, button, select } = setup();
    fireEvent.click(button("Advanced"));
    const before = { ...rig.params() };
    fireEvent.change(select("Process"), { target: { value: "transmissionFixed" } });
    expect(rig.viewValues.at(-1)).toEqual({ [qualified("view")]: 4, [qualified("viewP1")]: 4 });
    expect(rig.params()).toEqual(before);
  });

  it("gives the first pass the view only with one iteration, following the count", () => {
    const { rig, select } = setup({ [qualified("on")]: true, [qualified("advanced")]: true, [qualified("iterations")]: 3 });
    fireEvent.change(select("Process"), { target: { value: "transmissionFixed" } });
    expect(rig.viewValues.at(-1)).toEqual({ [qualified("view")]: 4, [qualified("viewP1")]: 0 });
    act(() => rig.replace({ ...rig.params(), [qualified("iterations")]: 1 }));
    expect(rig.viewValues.at(-1)).toEqual({ [qualified("view")]: 4, [qualified("viewP1")]: 4 });
    const calls = rig.viewValues.length;
    act(() => rig.replace({ ...rig.params(), [qualified("strength")]: 30 }));
    expect(rig.viewValues).toHaveLength(calls);
  });

  it("ignores a view the list doesn't have", () => {
    const { rig, button, select } = setup();
    fireEvent.click(button("Advanced"));
    const calls = rig.viewValues.length;
    fireEvent.change(select("Process"), { target: { value: "" } });
    expect(rig.viewValues).toHaveLength(calls);
    expect(currentView()).toBe("standard");
  });

  it("labels every choice where it can be read, with a tooltip on the tool's own", () => {
    const { button, select } = setup();
    fireEvent.click(button("Advanced"));
    for (const label of ["Method", "Colour space", "Process", "Mask method", "Gamma", "L=f(L) type", "Gain transmission type"]) {
      const field = select(label).closest("[data-field]");
      expect(field?.querySelector("span")?.textContent, label).toBe(label.replace(/ type$/, ""));
    }
    for (const label of ["Method", "Colour space", "Process", "Mask method", "Gamma"]) expect(select(label).title, label).not.toBe("");
  });

  it("writes its tooltips in Canadian English, naming no other program", () => {
    const text = Object.values(TIPS).join(" ");
    expect(text).not.toMatch(/rawtherapee|darktable|lightroom|photoshop/i);
    expect(text).not.toMatch(/\b(?:color|center|gray|behavior|analyse)s?\b/i);
  });

  it("puts the view back to Standard on Reset", () => {
    const { rig, button, select } = setup();
    fireEvent.click(button("Advanced"));
    fireEvent.change(select("Process"), { target: { value: "mask" } });
    fireEvent.click(button("Reset"));
    expect(rig.viewValues.at(-1)).toBeNull();
    expect(select("Process").value).toBe("standard");
  });

  it("forgets the view when the extension stops", () => {
    const { button, select } = setup();
    fireEvent.click(button("Advanced"));
    fireEvent.change(select("Process"), { target: { value: "mask" } });
    act(() => deactivate());
    expect(currentView()).toBe("standard");
  });

  it("edits a parametric curve's sliders and keeps its splits in order", () => {
    const { rig, button, select, labels, slider } = setup();
    fireEvent.click(button("Advanced"));
    fireEvent.change(select("L=f(L) type"), { target: { value: "2" } });
    expect(labels()).toEqual(expect.arrayContaining(["Highlights", "Lights", "Darks", "Shadows", "Low split", "Mid split", "High split"]));
    act(() => slider("Lights").onChange(30));
    expect(readParams(rig.params()).lightnessCurve[5]).toBe(30);
    act(() => slider("Low split").onChange(60));
    expect(readParams(rig.params()).lightnessCurve[1]).toBe(0.25);
    act(() => slider("Low split").onChange(40));
    expect(readParams(rig.params()).lightnessCurve[1]).toBe(0.4);
    act(() => slider("Lights").onCommit?.());
    expect(rig.commits.at(-1)).toBe("Retinex: L=f(L) lights");
    act(() => slider("Low split").onCommit?.());
    expect(rig.commits.at(-1)).toBe("Retinex: L=f(L) shadows split");
    expect(rig.details.slice(-2)).toEqual(["Lights 30", "Low split 40"]);
  });

  it("names each split in full in its tooltip", () => {
    const { button, select, tip } = setup();
    fireEvent.click(button("Advanced"));
    fireEvent.change(select("L=f(L) type"), { target: { value: "2" } });
    expect([tip("Low split"), tip("Mid split"), tip("High split")]).toEqual(["Shadows split", "Midtones split", "Highlights split"]);
  });

  it("writes a flat node's tangents from the transmission graph", () => {
    const { rig, button, view } = setup({ [qualified("on")]: true });
    fireEvent.click(button("Advanced"));
    const node = nodesOf(DEFAULT_TRANSMISSION, true)[1];
    act(() => rig.editor("Transmission map").onChange(nodesOf(DEFAULT_TRANSMISSION, true).map((n, i) => (i === 1 ? { ...n, y: node.y + 0.05 } : n))));
    act(() => rig.editor("Transmission map").onCommit("move"));
    expect(rig.commits.at(-1)).toBe("Retinex: Transmission map");
    expect(rig.details.at(-1)).toBe("Control points");
    const left = view.container.querySelector<HTMLInputElement>('input[aria-label="Left tangent"]');
    if (!left) throw new Error("no tangent input");
    fireEvent.change(left, { target: { value: "0.1" } });
    expect(nodesOf(readParams(rig.params()).transmissionCurve, true)[1]).toMatchObject({ y: node.y + 0.05, left: 0.1 });
    expect(rig.commits.at(-1)).toBe("Retinex: Transmission map");
  });

  it("puts the view back to Standard when another photo opens", () => {
    const { rig, button, select } = setup();
    fireEvent.click(button("Advanced"));
    fireEvent.change(select("Process"), { target: { value: "mask" } });
    act(() => rig.openPhoto("p2"));
    expect(rig.viewValues.at(-1)).toBeNull();
  });

  it("greys the gradients out at one iteration, as the original does, with their tooltips kept", () => {
    const { rig, button, view } = setup();
    fireEvent.click(button("Advanced"));
    const toneMapping = () => {
      const section = view.container.querySelector('section[aria-label="Tone mapping"]');
      if (!section) throw new Error("no Tone mapping section");
      return rig.sliders(section);
    };
    expect(toneMapping().map((s) => s.label)).toEqual(["Iterations", "Gaussian", "Transmission", "Mix gradient"]);
    expect(toneMapping().map((s) => s.disabled)).toEqual([false, true, true, true]);
    expect(toneMapping().map((s) => s.title)).toEqual([TIPS.iterations, TIPS.scaleGradient, TIPS.transmissionGradient, TIPS.strengthGradient]);
    act(() => rig.replace({ ...rig.params(), [qualified("iterations")]: 2 }));
    expect(toneMapping().map((s) => s.disabled)).toEqual([false, false, false, false]);
  });

  it("puts each slider's tooltip on core's Slider, with no wrapper of its own", () => {
    const { button, select, slider, sliderElements } = setup({ [qualified("iterations")]: 3 });
    fireEvent.click(button("Advanced"));
    fireEvent.change(select("L=f(L) type"), { target: { value: "2" } });
    expect(slider("Strength").title).toBe(TIPS.strength);
    expect(sliderElements().filter((el) => el.parentElement?.hasAttribute("title"))).toEqual([]);
  });

  it("writes a drag live, with no derived value, and commits on release", () => {
    const { rig, slider } = setup({ [qualified("on")]: true });
    act(() => slider("Strength").onChange(55));
    expect(rig.params()[qualified("strength")]).toBe(55);
    expect(rig.params()).not.toHaveProperty(qualified("rtIters"));
    expect(rig.commits).toEqual([]);
    act(() => slider("Strength").onCommit?.());
    expect(rig.commits).toEqual(["Retinex: strength"]);
  });

  it("resets what Standard hides when switching back to it, as the original does", () => {
    const { rig, button, select } = setup();
    fireEvent.click(button("Advanced"));
    fireEvent.change(select("Mask method"), { target: { value: "gaussian" } });
    act(() => rig.replace({ ...rig.params(), [qualified("iterations")]: 3, [qualified("transmissionCurve")]: packCurve("transmissionCurve", [0]) }));
    fireEvent.click(button("Standard"));
    const p = readParams(rig.params());
    expect(p.advanced).toBe(false);
    expect(p.iterations).toBe(1);
    expect(p.maskMethod).toBe("none");
    expect(p.transmissionCurve).toEqual(DEFAULT_TRANSMISSION);
  });

  it("resets everything but the switch and complexity", () => {
    const { rig, button, slider } = setup({ [qualified("on")]: true });
    act(() => slider("Radius").onChange(30));
    fireEvent.click(button("Reset"));
    const p = readParams(rig.params());
    expect(p.on).toBe(true);
    expect(p.radius).toBe(DEFAULT_PARAMS.radius);
  });

  it("starts a flat curve's control points from its default, not from a line at 0", () => {
    const { rig, button, select } = setup();
    fireEvent.click(button("Advanced"));
    for (const [label, key] of [
      ["Transmission map type", "transmissionCurve"],
      ["Gain transmission type", "gainCurve"],
    ] as const) {
      fireEvent.change(select(label), { target: { value: "0" } });
      expect(readParams(rig.params())[key]).toEqual([0]);
      fireEvent.change(select(label), { target: { value: "1" } });
      expect(readParams(rig.params())[key], label).toEqual(DEFAULT_PARAMS[key]);
    }
  });

  it("leaves a curve alone when its own type is picked again", () => {
    const { rig, button, select } = setup({ [qualified("on")]: true });
    fireEvent.click(button("Advanced"));
    const before = { ...rig.params() };
    const commits = rig.commits.length;
    fireEvent.change(select("Transmission map type"), { target: { value: "1" } });
    fireEvent.change(select("Gain transmission type"), { target: { value: "1" } });
    fireEvent.change(select("L=f(L) type"), { target: { value: "0" } });
    expect(rig.params()).toEqual(before);
    expect(rig.commits).toHaveLength(commits);
  });

  it("switches a curve's type and starts it as the original's editor does", () => {
    const { rig, button, select } = setup();
    fireEvent.click(button("Advanced"));
    fireEvent.change(select("L=f(L) type"), { target: { value: "1" } });
    expect(readParams(rig.params()).lightnessCurve).toEqual([1, 0, 0, 0.5, 0.5, 1, 1]);
    fireEvent.change(select("L=f(L) type"), { target: { value: "2" } });
    expect(readParams(rig.params()).lightnessCurve[0]).toBe(2);
  });
});
