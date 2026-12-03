// Retinex, a Safelight extension (GPL-3.0-or-later).
//
// A curve graph on core's node-curve editor, which owns the drawing and the
// gestures: it draws the curve as the passes apply it (curve-edit.ts
// curveFunction, RawTherapee's own interpolation), a flat curve's line at its
// identity value, and under a hue curve a bar of hues. Each change comes back
// as nodes and is written as the profile lists them.
//
// A flat curve's nodes carry tangents, which the editor doesn't show: two
// inputs under the graph edit those of the node a click picks, or of the one
// a gesture last added or moved. The editor's selecting keys pick a node it
// doesn't name, so they hide the inputs until a click or a gesture.

import type { KeyboardEvent, PointerEvent } from "react";
import { MAX_NODES, MIN_GAP, curveFunction, nodesOf, setTangents, withNodes, type Node } from "./curve-edit";
import { React, api } from "./rt";
import type { NodeCurvePlot } from "./safelight";

/** How near a node, in px, a click picks it: the editor's own reach. */
const REACH = 10;
const HUE_STOPS = 12;
/** The editor's keys that select another node without changing the curve. */
const SELECT_KEYS = new Set(["PageUp", "PageDown", "Home", "End"]);

const HUE_AXIS = `linear-gradient(to right, ${Array.from({ length: HUE_STOPS + 1 }, (_, i) => `hsl(${Math.round((i * 360) / HUE_STOPS)}, 55%, 50%)`).join(", ")})`;

export interface GraphProps {
  label: string;
  curve: readonly number[];
  flat: boolean;
  periodic: boolean;
  /** The value that changes nothing (diagonal curves: the diagonal). */
  identity: number;
  hueBar?: boolean;
  onChange: (curve: number[]) => void;
  onCommit: () => void;
  onReset: () => void;
}

const sameCurve = (a: readonly number[], b: readonly number[] | null): boolean => b !== null && a.length === b.length && a.every((v, i) => v === b[i]);

/** The node in `next` that isn't where it was in `prev`; -1 when a node went. */
function touched(prev: readonly Node[], next: readonly Node[]): number {
  if (next.length < prev.length) return -1;
  return next.findIndex((n) => !prev.some((q) => q.x === n.x && q.y === n.y));
}

const createNode = (x: number, y: number): Node => ({ x, y, left: 0.35, right: 0.35 });

export function CurveGraph(props: GraphProps) {
  const { curve, flat, periodic, identity, hueBar } = props;
  const { NodeCurveEditor } = api.components;
  const { NumberInput, Row } = api.ui;
  const [selected, setSelected] = React.useState(-1);
  const own = React.useRef<readonly number[] | null>(null);
  const seen = React.useRef<readonly number[]>(curve);
  // Pointer moves outrun renders: each change is measured from the last one.
  const latest = React.useRef<readonly number[]>(curve);
  latest.current = curve;
  const plot = React.useRef<NodeCurvePlot | null>(null);
  const nodes = nodesOf(curve, flat);
  const value = curveFunction(curve, flat, periodic, identity);

  // A curve from elsewhere (undo, a preset, a reset) drops the picked node.
  React.useEffect(() => {
    if (sameCurve(curve, seen.current)) return;
    seen.current = curve;
    if (sameCurve(curve, own.current)) return;
    setSelected(-1);
  });

  const write = (next: number[]) => {
    own.current = next;
    latest.current = next;
    props.onChange(next);
  };

  const onChange = (edited: Node[]) => {
    const prev = nodesOf(latest.current, flat);
    const next = withNodes(latest.current[0] ?? 0, edited, flat);
    const k = touched(prev, nodesOf(next, flat));
    if (k >= 0 || edited.length < prev.length) setSelected(k);
    write(next);
  };

  const pick = (e: PointerEvent<HTMLDivElement>) => {
    const at = plot.current;
    const canvas = e.target;
    if (!flat || e.button !== 0 || !at || !(canvas instanceof HTMLCanvasElement)) return;
    const r = canvas.getBoundingClientRect();
    if (!(r.width > 0 && r.height > 0)) return;
    const px = ((e.clientX - r.left) * canvas.offsetWidth) / r.width;
    const py = ((e.clientY - r.top) * canvas.offsetHeight) / r.height;
    let best = REACH * REACH;
    let nearest = -1;
    nodes.forEach((n, k) => {
      const d = (at.x(n.x) - px) ** 2 + (at.y(n.y) - py) ** 2;
      if (d <= best) {
        best = d;
        nearest = k;
      }
    });
    if (nearest >= 0) setSelected(nearest);
  };

  const unpick = (e: KeyboardEvent<HTMLDivElement>) => {
    if (SELECT_KEYS.has(e.key) && e.target instanceof HTMLCanvasElement) setSelected(-1);
  };

  const node = flat && selected >= 0 ? nodes[selected] : undefined;
  const tangents = (left: number, right: number) => {
    write(setTangents(curve, selected, left, right));
    props.onCommit();
  };
  return (
    <div onPointerDownCapture={pick} onKeyDownCapture={unpick}>
      <NodeCurveEditor<Node>
        label={props.label}
        nodes={nodes}
        createNode={createNode}
        evaluate={(x) => Math.min(Math.max(value(x), 0), 1)}
        baseline={flat ? identity : undefined}
        periodic={periodic}
        minGap={MIN_GAP}
        minNodes={flat ? 1 : 2}
        maxNodes={flat ? MAX_NODES.flat : MAX_NODES.diagonal}
        hoverRadius={REACH}
        axisGradient={hueBar ? HUE_AXIS : undefined}
        paintOverlay={(_ctx, at) => {
          plot.current = at;
        }}
        onChange={onChange}
        onCommit={() => props.onCommit()}
        onReset={props.onReset}
      />
      {node ? (
        <Row gap={6}>
          <NumberInput aria-label="Left tangent" value={node.left} min={0} max={1} step={0.01} onChange={(v) => tangents(v, node.right)} />
          <NumberInput aria-label="Right tangent" value={node.right} min={0} max={1} step={0.01} onChange={(v) => tangents(node.left, v)} />
        </Row>
      ) : null}
    </div>
  );
}
