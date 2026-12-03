// A curve as its profile lists it (src/curve-edit.ts): nodes read and written
// back in order, the node limits the bag's packed lists hold, how a type switch
// starts a curve, and tangents in range.

import { describe, expect, it } from "vitest";
import { DCT, FCT } from "../src/curves";
import { MAX_NODES, MIN_GAP, nodesOf, setTangents, startCurve, withNodes } from "../src/curve-edit";

const diagonal = startCurve(DCT.spline, false, 0);
const flat = startCurve(FCT.controlPoints, true, 0.5);

describe("the profile's lists", () => {
  it("reads a curve's nodes and writes them back sorted by x", () => {
    const nodes = nodesOf(flat, true);
    expect(withNodes(FCT.controlPoints, [nodes[2], nodes[0], nodes[1]], true)).toEqual(flat);
    expect(nodesOf(diagonal, false).map((n) => [n.x, n.y])).toEqual([
      [0, 0],
      [0.5, 0.5],
      [1, 1],
    ]);
    expect(withNodes(DCT.spline, nodesOf(diagonal, false), false)).toEqual(diagonal);
  });

  it("lists no nodes for a linear or parametric curve", () => {
    expect(nodesOf([DCT.linear], false)).toEqual([]);
    expect(nodesOf(startCurve(DCT.parametric, false, 0), false)).toEqual([]);
    expect(nodesOf([FCT.linear], true)).toEqual([]);
  });

  it("holds 33 nodes on a diagonal curve and 24 on a flat one, a thousandth apart", () => {
    expect(MAX_NODES).toEqual({ diagonal: 33, flat: 24 });
    expect(MIN_GAP).toBe(1e-3);
  });

  it("starts a custom curve on the diagonal and a flat one level at its identity", () => {
    expect(diagonal).toEqual([DCT.spline, 0, 0, 0.5, 0.5, 1, 1]);
    expect(nodesOf(flat, true).map((n) => n.y)).toEqual([0.5, 0.5, 0.5]);
  });
});

describe("tangents", () => {
  it("keeps a flat node's tangents in 0…1", () => {
    const set = setTangents(flat, 1, -0.2, 1.7);
    expect(nodesOf(set, true)[1]).toMatchObject({ left: 0, right: 1 });
    expect(setTangents(flat, 9, 0.1, 0.1)).toEqual(flat);
  });
});
