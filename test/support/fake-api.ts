// A stand-in for the part of Safelight's API this extension uses (src/rt.ts
// Host), over real React and zustand. Reading a member it lacks throws, naming
// it, so a test shows what to add here when the extension starts using more.
//
// The photo's edit is a param bag in a zustand store, so a panel re-renders
// when it changes. Reads fall back to the defaults of the registered stages'
// uniforms, as Safelight's do. Core's Slider is a stub that keeps the props it
// was last drawn with, so a test can drive a drag and its release. Core's
// NodeCurveEditor is a stub too: a canvas named by its label that keeps its
// props, so a test can call its gestures' callbacks, and after each render
// hands its paint callbacks the plot core lays out at the panel's starting
// width. The kit's controls are plain DOM, a Stack carrying its gap as
// data-gap. View values are recorded.

import * as React from "react";
import { create } from "zustand";
import type { DevelopView, Host } from "../../src/rt";
import type {
  ButtonProps,
  CurvePoint,
  FieldProps,
  NodeCurveEditorCommonProps,
  NodeCurveEditorProps,
  NodeCurvePlot,
  NumberInputProps,
  PanelContribution,
  ParamScope,
  ProcessingStageContribution,
  RowProps,
  SegmentedControlProps,
  SelectProps,
  SliderProps,
  SourcePixels,
  StackProps,
  TrackGradients,
  ToggleProps,
} from "../../src/safelight";

export interface Rig {
  api: Host;
  panels: PanelContribution[];
  stages: ProcessingStageContribution[];
  /** The photo's param bag, by qualified key, without defaults. */
  params(): Readonly<Record<string, unknown>>;
  /** The labels of the undo steps the extension made, in order. */
  commits: string[];
  /** The detail each undo step was committed with, by commit. */
  details: (string | undefined)[];
  /** Every setViewValues call, in order. */
  viewValues: (Record<string, unknown> | null)[];
  /** How many times the extension hinted that its stages are about to be needed. */
  prewarms(): number;
  /** The latest props of each slider drawn in `root`, in document order. */
  sliders(root: ParentNode): SliderProps[];
  /** The latest props of the curve editor labelled `label`. */
  editor(label: string): EditorProps;
  /** Replaces the photo's bag from outside the panel, as an undo or a paste would. */
  replace(params: Record<string, unknown>): void;
  /** Opens another photo. */
  openPhoto(id: string): void;
  /** The photo's source reaches the renderer, as onSourcePixels tells it. */
  sourceArrives(): void;
  /** How many onSourcePixels listeners are subscribed. */
  sourceListeners(): number;
  /** Every key the extension asked api.i18n for, in any language. */
  asked: Set<string>;
}

/** Fills `{name}` placeholders the way core does; plural forms aren't needed here. */
const fill = (text: string, values?: Readonly<Record<string, string | number>>): string =>
  text.replace(/\{(\w+)\}/g, (token, name: string) => (values?.[name] === undefined ? token : String(values[name])));

/** A curve editor's props, with the nodes its gestures make. */
export type EditorProps = NodeCurveEditorCommonProps<CurvePoint> & { createNode?: (x: number, y: number) => CurvePoint };

/** The plot core's editor lays out at the panel's starting width. */
export const PLOT: NodeCurvePlot = {
  left: 8,
  top: 8,
  width: 204,
  height: 122,
  x: (v) => 8 + v * 204,
  y: (v) => 8 + (1 - v) * 122,
};

export function fakeApi(initial: Record<string, unknown> = {}, { language = "en", messages = {} as Record<string, string> } = {}): Rig {
  const asked = new Set<string>();
  const t = (key: string, values?: Readonly<Record<string, string | number>>): string => {
    asked.add(key);
    return fill(messages[key] ?? key, values);
  };
  const panels: PanelContribution[] = [];
  const stages: ProcessingStageContribution[] = [];
  const commits: string[] = [];
  const details: (string | undefined)[] = [];
  const viewValues: (Record<string, unknown> | null)[] = [];
  let prewarms = 0;
  const sourceListeners = new Set<(pixels: SourcePixels) => void>();
  const defaults = new Map<string, unknown>();
  const develop = create<DevelopView>()((set) => ({
    paramBag: { ...initial },
    photoId: "p1",
    setDynParams: (patch) =>
      set((s) => {
        const next = { ...s.paramBag, ...patch };
        for (const [key, value] of Object.entries(patch)) if (value === undefined) delete next[key];
        return { paramBag: next };
      }),
    commitEdit: async (label) => void commits.push(label),
  }));
  const sliderProps = new Map<number, SliderProps>();
  const editorProps = new Map<string, EditorProps>();
  let nextSlider = 0;

  function useParamScope(): ParamScope {
    const params = develop((s) => s.paramBag);
    return {
      maskId: null,
      getParam: (key) => (key in params ? params[key] : defaults.get(key)),
      getParams: () => develop.getState().paramBag,
      setParams: (patch) => develop.getState().setDynParams(patch),
      commit: (label, options) => void (commits.push(label), details.push(options?.detail)),
    };
  }

  function Slider(props: SliderProps) {
    const id = React.useRef(nextSlider++).current;
    sliderProps.set(id, props);
    return React.createElement("div", { "data-slider": id }, `${props.label} ${props.value}`);
  }

  function NodeCurveEditor<N extends CurvePoint = CurvePoint>(props: NodeCurveEditorProps<N>) {
    editorProps.set(props.label, props);
    const ref = React.useRef<HTMLCanvasElement | null>(null);
    React.useEffect(() => {
      const ctx = ref.current?.getContext("2d");
      if (!ctx) return;
      props.paintBackground?.(ctx, PLOT);
      props.paintOverlay?.(ctx, PLOT);
    });
    return React.createElement("canvas", { ref, "aria-label": props.label });
  }

  const host: Host = {
    react: React,
    i18n: {
      t,
      useT: () => t,
      language: () => language,
      useLanguage: () => language,
      onChange: () => () => {},
    },
    registerPanel: (c) => void panels.push(c),
    registerProcessingStage: (c) => {
      stages.push(c);
      for (const u of c.uniforms) defaults.set(`${c.id}.${u.key}`, u.default);
    },
    components: { Slider, NodeCurveEditor },
    ui,
    develop: {
      useParamScope,
      setViewValues: (values) => void viewValues.push(values),
      prewarmStages: () => void prewarms++,
      onSourcePixels: (listener) => {
        sourceListeners.add(listener);
        return () => void sourceListeners.delete(listener);
      },
    },
    stores: { useDevelopStore: develop },
  };

  return {
    api: strict(host, "api"),
    panels,
    stages,
    params: () => develop.getState().paramBag,
    commits,
    details,
    viewValues,
    prewarms: () => prewarms,
    replace: (params) => develop.setState({ paramBag: { ...params } }),
    openPhoto: (id) => develop.setState({ photoId: id }),
    sourceArrives: () => {
      const pixels: SourcePixels = { data: new Uint8ClampedArray(4), width: 1, height: 1 };
      for (const listener of [...sourceListeners]) listener(pixels);
    },
    sourceListeners: () => sourceListeners.size,
    asked,
    editor: (label) => {
      const props = editorProps.get(label);
      if (!props) throw new Error(`no curve editor ${label}`);
      return props;
    },
    sliders: (root) =>
      [...root.querySelectorAll("[data-slider]")].map((el) => {
        const props = sliderProps.get(Number(el.getAttribute("data-slider")));
        if (!props) throw new Error("a slider without props");
        return props;
      }),
  };
}

const e = React.createElement;

/** Core's track gradients (src/ui/track-gradients.ts), as the host draws them. */
const byte = (v: number) => Math.round(Math.min(Math.max(v, 0), 1) * 255);
const cssRgb = (c: readonly number[]) => `rgb(${c.map(byte).join(", ")})`;
const hslToRgb = (hue: number, saturation: number, lightness: number): [number, number, number] => {
  const s = saturation / 100;
  const l = lightness / 100;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + hue / 30) % 12;
    return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return [f(0), f(8), f(4)];
};
const gradients: Pick<TrackGradients, "hue"> = {
  hue: ({ saturation = 100, lightness = 50, from = 0, to = 360, stops = 13, toRgb = hslToRgb } = {}) =>
    `linear-gradient(to right, ${Array.from({ length: stops }, (_, i) => cssRgb(toRgb(from + ((to - from) * i) / (stops - 1), saturation, lightness))).join(", ")})`,
};

const ui: Host["ui"] = {
  gradients,
  Stack: (props: StackProps) => e("div", { "data-stack": "", "data-gap": props.gap, style: props.style }, props.children),
  Row: (props: RowProps) => e("div", { "data-row": "" }, props.children),
  Field: (props: FieldProps) => e("label", { "data-field": "" }, e("span", null, props.label), props.children),
  Section: (props) => e("section", { "aria-label": String(props.title) }, e("h3", null, props.title), props.children),
  Button: (props: ButtonProps) => e("button", { onClick: props.onClick }, props.children),
  NumberInput: (props: NumberInputProps) =>
    e("input", { type: "number", value: props.value, "aria-label": props["aria-label"], onChange: (ev: { target: { value: string } }) => props.onChange(Number(ev.target.value)) }),
  Toggle: (props: ToggleProps) =>
    e(
      "label",
      null,
      e("input", { type: "checkbox", checked: props.checked, onChange: (ev: { target: { checked: boolean } }) => props.onChange(ev.target.checked) }),
      props.label,
    ),
  SegmentedControl: (props: SegmentedControlProps) =>
    e(
      "div",
      { role: "radiogroup" },
      props.options.map((o) =>
        e("button", { key: o.value, role: "radio", "aria-checked": o.value === props.value, onClick: () => props.onChange(o.value) }, o.label),
      ),
    ),
  Select: (props: SelectProps) =>
    e(
      "select",
      { value: props.value, "aria-label": props.ariaLabel, title: props.title, onChange: (ev: { target: { value: string } }) => props.onChange(ev.target.value) },
      e("option", { value: "" }, props.placeholder),
      (props.options ?? []).map((o) => e("option", { key: o.value, value: o.value }, o.label)),
    ),
};

/** Wraps a plain object so reading a member it lacks throws, naming the member. */
function strict<T extends object>(target: T, path: string): T {
  return new Proxy(target, {
    get(obj, key, receiver) {
      if (typeof key === "symbol" || key === "then" || key === "toJSON") return Reflect.get(obj, key, receiver);
      if (!(key in obj)) throw new Error(`The fake API has no ${path}.${key}. Add it to test/support/fake-api.ts.`);
      const value: unknown = Reflect.get(obj, key, receiver);
      const isPlainObject = typeof value === "object" && value !== null && Object.getPrototypeOf(value) === Object.prototype;
      return isPlainObject && key !== "react" ? strict(value, `${path}.${key}`) : value;
    },
  });
}
