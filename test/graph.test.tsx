// The curve graph (src/Graph.tsx) on core's node-curve editor: the nodes as
// the profile lists them, the curve as the passes apply it, the limits the
// bag's packed lists hold, a flat curve's line and a hue curve's axis; each
// change written back as a curve and one commit a gesture; a flat node's
// tangents for the node a click picks or a gesture moves, dropped when the
// curve changes from elsewhere.

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { DCT, FCT } from "../src/curves";
import { MAX_NODES, MIN_GAP, curveFunction, nodesOf, startCurve, type Node } from "../src/curve-edit";
import { CurveGraph } from "../src/Graph";
import { React, initRuntime } from "../src/rt";
import { PLOT, fakeApi } from "./support/fake-api";
import { largestDifference } from "./support/gradient-colours";

const rig = fakeApi();

beforeAll(() => {
  initRuntime(rig.api);
  const context = new Proxy({}, { get: (_t, key) => (key === "canvas" ? null : () => undefined), set: () => true });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context as CanvasRenderingContext2D);
});

afterEach(cleanup);

function setup(start: number[], flat: boolean, options: { periodic?: boolean; hueBar?: boolean } = {}) {
  const changes: number[][] = [];
  let commits = 0;
  let resets = 0;
  let setOutside: (c: number[]) => void = () => undefined;
  function Harness() {
    const [curve, setCurve] = React.useState(start);
    setOutside = setCurve;
    return (
      <CurveGraph
        label="Curve"
        curve={curve}
        flat={flat}
        periodic={options.periodic ?? false}
        identity={flat ? 0.5 : 0}
        hueBar={options.hueBar}
        onChange={(next) => {
          changes.push(next);
          setCurve(next);
        }}
        onCommit={() => void commits++}
        onReset={() => {
          resets++;
          setCurve(start);
        }}
      />
    );
  }
  render(<Harness />);
  const canvas = screen.getByLabelText("Curve");
  if (!(canvas instanceof HTMLCanvasElement)) throw new Error("no canvas");
  const layout = { width: 220, height: PLOT.height + 16 };
  Object.defineProperty(canvas, "offsetWidth", { value: layout.width });
  Object.defineProperty(canvas, "offsetHeight", { value: layout.height });
  canvas.getBoundingClientRect = () =>
    ({ left: 0, top: 0, right: layout.width * 2, bottom: layout.height * 2, x: 0, y: 0, width: layout.width * 2, height: layout.height * 2, toJSON: () => ({}) }) as DOMRect;
  const editor = () => rig.editor("Curve");
  return {
    editor,
    /** A press at (x, y) on the curve, on a canvas shown at twice its layout size. */
    press: (x: number, y: number) => fireEvent.pointerDown(canvas, { clientX: PLOT.x(x) * 2, clientY: PLOT.y(y) * 2, pointerId: 1, button: 0 }),
    gesture: (nodes: Node[]) => act(() => editor().onChange(nodes)),
    commits: () => commits,
    resets: () => resets,
    last: () => changes.at(-1) ?? start,
    outside: (c: number[]) => act(() => setOutside(c)),
  };
}

const diagonal = startCurve(DCT.spline, false, 0);
const flat = startCurve(FCT.controlPoints, true, 0.5);

describe("the curve graph", () => {
  it("hands core's editor the nodes, the curve as the passes apply it and the bag's limits", () => {
    const e = setup(diagonal, false).editor();
    expect(e.nodes.map((n) => [n.x, n.y])).toEqual([
      [0, 0],
      [0.5, 0.5],
      [1, 1],
    ]);
    expect(e.baseline).toBeUndefined();
    expect(e.periodic).toBe(false);
    expect(e.minGap).toBe(MIN_GAP);
    expect(e.minNodes).toBe(2);
    expect(e.maxNodes).toBe(MAX_NODES.diagonal);
    const applied = curveFunction(diagonal, false, false, 0);
    for (const x of [0, 0.2, 0.7, 1]) expect(e.evaluate?.(x)).toBeCloseTo(applied(x), 9);
    expect(e.axisGradient).toBeUndefined();
  });

  it("draws its hue bar from core's hue gradient, as the colours the hand-built bar showed", () => {
    const old = `linear-gradient(to right, ${Array.from({ length: 13 }, (_, i) => `hsl(${Math.round((i * 360) / 12)}, 55%, 50%)`).join(", ")})`;
    const bar = setup(flat, true, { periodic: true, hueBar: true }).editor().axisGradient;
    expect(bar).toBeDefined();
    expect(largestDifference(bar as string, old)).toBeLessThanOrEqual(1);
  });

  it("draws a flat curve's line at its identity, keeps one node, and wraps a hue curve over a bar of hues", () => {
    const e = setup(flat, true, { periodic: true, hueBar: true }).editor();
    expect(e.baseline).toBe(0.5);
    expect(e.periodic).toBe(true);
    expect(e.minNodes).toBe(1);
    expect(e.maxNodes).toBe(MAX_NODES.flat);
    expect(e.axisGradient).toMatch(/^linear-gradient\(to right, rgb\(.*\)\)$/);
  });

  it("keeps the curve it draws in the unit square", () => {
    const e = setup([FCT.controlPoints, 0, 0.5, 0.35, 0.35, 0.5, 1, 0.35, 0.35, 1, 0.5, 0.35, 0.35], true).editor();
    for (let k = 0; k <= 20; k++) {
      const y = e.evaluate?.(k / 20) ?? -1;
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThanOrEqual(1);
    }
  });

  it("writes a gesture's nodes back as the profile lists them and commits once a gesture", () => {
    const g = setup(flat, true);
    const nodes = nodesOf(flat, true);
    g.gesture([nodes[0], nodes[1], { x: 0.75, y: 0.8, left: 0.35, right: 0.35 }, nodes[2]]);
    expect(g.last()).toEqual([FCT.controlPoints, 0, 0.5, 0.35, 0.35, 0.5, 0.5, 0.35, 0.35, 0.75, 0.8, 0.35, 0.35, 1, 0.5, 0.35, 0.35]);
    expect(g.commits()).toBe(0);
    act(() => g.editor().onCommit("add"));
    expect(g.commits()).toBe(1);
  });

  it("gives a node a gesture adds the original's tangents", () => {
    expect(setup(flat, true).editor().createNode?.(0.3, 0.6)).toEqual({ x: 0.3, y: 0.6, left: 0.35, right: 0.35 });
  });

  it("resets through the editor's double-click", () => {
    const g = setup(diagonal, false);
    act(() => g.editor().onReset?.());
    expect(g.resets()).toBe(1);
  });

  it("shows the tangents of the flat node a click picks and writes them in range, a commit each", () => {
    const g = setup(flat, true);
    expect(screen.queryByLabelText("Left tangent")).toBeNull();
    g.press(0.5, 0.5);
    fireEvent.change(screen.getByLabelText("Left tangent"), { target: { value: "0.2" } });
    fireEvent.change(screen.getByLabelText("Right tangent"), { target: { value: "1.5" } });
    expect(nodesOf(g.last(), true)[1]).toMatchObject({ left: 0.2, right: 1 });
    expect(g.commits()).toBe(2);
  });

  it("picks no node from a click away from every node", () => {
    const g = setup(flat, true);
    g.press(0.25, 0.9);
    expect(screen.queryByLabelText("Left tangent")).toBeNull();
  });

  it("shows no tangents on a diagonal curve", () => {
    const g = setup(diagonal, false);
    g.press(0.5, 0.5);
    expect(screen.queryByLabelText("Left tangent")).toBeNull();
  });

  it("follows the node a gesture adds or moves, and drops it when one is removed", () => {
    const g = setup(flat, true);
    const nodes = nodesOf(flat, true);
    g.gesture([nodes[0], { x: 0.2, y: 0.9, left: 0.35, right: 0.35 }, nodes[1], nodes[2]]);
    fireEvent.change(screen.getByLabelText("Left tangent"), { target: { value: "0.1" } });
    expect(nodesOf(g.last(), true)[1]).toMatchObject({ x: 0.2, left: 0.1 });
    const now = nodesOf(g.last(), true);
    g.gesture([now[0], now[1], { ...now[2], y: 0.7 }, now[3]]);
    fireEvent.change(screen.getByLabelText("Right tangent"), { target: { value: "0.6" } });
    expect(nodesOf(g.last(), true)[2]).toMatchObject({ x: 0.5, y: 0.7, right: 0.6 });
    g.gesture(nodesOf(g.last(), true).filter((_, i) => i !== 2));
    expect(screen.queryByLabelText("Left tangent")).toBeNull();
  });

  it("drops the picked node when the editor's keys select another, so the tangents never edit a node it hasn't selected", () => {
    const g = setup(flat, true);
    const canvas = screen.getByLabelText("Curve");
    for (const key of ["PageUp", "PageDown", "Home", "End"]) {
      g.press(0.5, 0.5);
      expect(screen.queryByLabelText("Left tangent"), key).not.toBeNull();
      fireEvent.keyDown(canvas, { key });
      expect(screen.queryByLabelText("Left tangent"), key).toBeNull();
    }
    g.press(0.5, 0.5);
    fireEvent.keyDown(canvas, { key: "ArrowUp" });
    expect(screen.queryByLabelText("Left tangent")).not.toBeNull();
  });

  it("drops the picked node when the curve changes from elsewhere, and keeps it through its own edits", () => {
    const g = setup(flat, true);
    g.press(0.5, 0.5);
    fireEvent.change(screen.getByLabelText("Left tangent"), { target: { value: "0.2" } });
    expect(screen.queryByLabelText("Left tangent")).not.toBeNull();
    g.outside([FCT.controlPoints, 0, 0.5, 0.35, 0.35, 1, 0.5, 0.35, 0.35]);
    expect(screen.queryByLabelText("Left tangent")).toBeNull();
  });
});
