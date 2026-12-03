// Retinex, a Safelight extension (GPL-3.0-or-later).
//
// The panel, in the order of the tool it ports: the switch and complexity,
// method and colour space, the main sliders, the process view, the mask, then
// the settings (equalizer, tone mapping, transmission, gain and offset) and a
// reset. Which controls show follows the original's rules (docs/SPEC.md §3.1):
// by complexity, method, colour space, gamma, mask method and process view.
//
// A drag writes the value and the derived values live and commits on release,
// so one gesture is one undo step; switches, choices and curve gestures
// commit when they end. The process view is a view value, never part of the
// edit (view.ts). Tooltips paraphrase the original's.

import { DCT, FCT } from "./curves";
import { startCurve } from "./curve-edit";
import { CurveGraph } from "./Graph";
import { DEFAULT_PARAMS, RANGES, VIEWS, snapTo, type CurveKey, type NumericKey, type Params } from "./model";
import { editPatch, readParams, type EditKey } from "./params";
import { React, api } from "./rt";
import { LABELS } from "./stage";
import { setView, useView } from "./view";

export const TITLE = "Retinex";

const METHOD_OPTIONS = [
  { value: "low", label: "Low" },
  { value: "uniform", label: "Uniform" },
  { value: "high", label: "High" },
  { value: "highlight", label: "Highlight" },
  { value: "highlightsPlus", label: "Highlights+" },
];
const SPACE_OPTIONS = [
  { value: "lab", label: "L*a*b*" },
  { value: "hslLog", label: "HSL logarithmic" },
  { value: "hslLinear", label: "HSL linear" },
];
const GAMMA_OPTIONS = [
  { value: "none", label: "None" },
  { value: "low", label: "Low" },
  { value: "middle", label: "Middle" },
  { value: "high", label: "High" },
  { value: "free", label: "Free" },
];
const MASK_OPTIONS = [
  { value: "none", label: "None" },
  { value: "gaussian", label: "Gaussian mask" },
  { value: "partial", label: "Sharp mask (partial)" },
  { value: "total", label: "Sharp mask (total)" },
];
const VIEW_OPTIONS = [
  { value: "standard", label: "Standard" },
  { value: "unsharp", label: "Unsharp mask" },
  { value: "mask", label: "Mask" },
  { value: "transmissionAuto", label: "Transmission (auto)" },
  { value: "transmissionFixed", label: "Transmission (fixed)" },
];
const DIAGONAL_TYPES = [
  { value: String(DCT.linear), label: "Linear" },
  { value: String(DCT.spline), label: "Custom" },
  { value: String(DCT.parametric), label: "Parametric" },
  { value: String(DCT.nurbs), label: "Control cage" },
  { value: String(DCT.catmullRom), label: "Flexible" },
];
const FLAT_TYPES = [
  { value: String(FCT.linear), label: "Linear" },
  { value: String(FCT.controlPoints), label: "Control points" },
];
const PARAMETRIC = ["Highlights", "Lights", "Darks", "Shadows"];
/** Each split's slider label and its full name, which history keeps. */
const SPLITS = [
  { label: "Low split", name: "Shadows split" },
  { label: "Mid split", name: "Midtones split" },
  { label: "High split", name: "Highlights split" },
];
const SPLIT_RANGE = { min: 5, max: 95, step: 1 };

/** Slider labels that stay on one line in core's 80 px label column under
 *  Larger text, as the core panels' do, and are distinct from each other and
 *  from the choices and the parametric curves' sliders, since core's Slider
 *  takes its accessible name from the label; LABELS keeps the full names for
 *  the uniforms, the history steps and the tooltips. */
const SLIDER_LABELS: Partial<Record<NumericKey, string>> = {
  highlightThreshold: "Highlight",
  maskHighlights: "Mask highs",
  maskHighlightsWidth: "Highs width",
  maskShadows: "Mask lows",
  maskShadowsWidth: "Lows width",
  gammaValue: "Free gamma",
  gammaSlope: "Slope",
  scaleGradient: "Gaussian",
  transmissionGradient: "Transmission",
  strengthGradient: "Mix gradient",
};

/** Tooltips, by control. */
export const TIPS: Partial<Record<NumericKey | "method" | "space" | "gamma" | "maskMethod" | "view", string>> = {
  method:
    "Where Retinex acts most: Low on dark tones, Uniform evenly, High on bright tones. Highlight, for the magenta cast of highlights, also scales chroma by the Strength=f(H) curve; Highlights+ eases the effect off over the brightest tones.",
  space: "The lightness Retinex works on: L*a*b* lightness, or HSL lightness through a logarithmic or a linear map.",
  gamma: "Restores tones with a gamma applied before Retinex and undone after it. Free sets your own gamma and slope.",
  maskMethod: "Limits the effect by the photo's own tones, against halos: a blurred mask, or a sharp mask on the smaller scales (partial) or on every scale (total).",
  view: "Shows a step of the process in place of the result, to tune it: the unsharp mask, the mask, or the transmission map, scaled to its range (auto) or not (fixed). Only the live view shows it.",
  strength: "How much of the result is mixed into the photo.",
  radius: "The largest blur Retinex compares each pixel with. Larger radii take in more of the surroundings.",
  contrast: "Low values raise local contrast and saturation but can bring artifacts; high values give a softer result.",
  scales: "How many blur sizes Retinex combines, from the smallest to the radius.",
  threshold: "Limits how far a pixel may differ from its surroundings in each blur. Higher values allow stronger local changes.",
  iterations: "Runs Retinex again on its own result, up to five times. The gradients then change the radius, the transmission and the strength from one run to the next.",
  offset: "Moves the result's lightness up or down.",
  highlightThreshold: "Highlight threshold: sizes the blurs Highlight and Highlights+ compare each pixel with.",
  maskHighlights: "Highlights: how much the mask's highlights are toned down.",
  maskHighlightsWidth: "Highlights tonal width: how far the mask's highlights reach down into the midtones.",
  maskShadows: "Shadows: how much the mask's shadows are lifted.",
  maskShadowsWidth: "Shadows tonal width: how far the mask's shadows reach up into the midtones.",
  gammaValue: "Free gamma: the gamma applied before Retinex and undone after it.",
  gammaSlope: "Free gamma slope: the slope of the gamma's linear toe, near black.",
  scaleGradient: "Gaussian gradient: how the radius and the number of blurs change from one iteration to the next.",
  transmissionGradient: "Transmission gradient: how the contrast and the threshold change from one iteration to the next.",
  strengthGradient: "Strength gradient: how the strength changes from one iteration to the next.",
};

/** What switching to Standard resets (retinex.cc 713-729). */
const STANDARD_RESET: readonly EditKey[] = ["iterations", "maskMethod", "lightnessCurve", "lightnessCurveHsl", "hueCurve", "transmissionCurve", "median"];

export function RetinexPanel() {
  const { Slider } = api.components;
  const { Button, Field, Section, SegmentedControl, Select, Stack, Toggle } = api.ui;
  const scope = api.develop.useParamScope();
  const p = readParams(scope.getParams());
  const view = useView();
  // A hint before the renderer holds the photo is dropped, so a panel open
  // before the photo hints again once the photo's source reaches the renderer.
  React.useEffect(() => {
    api.develop.prewarmStages();
    return api.develop.onSourcePixels(() => {
      if (!readParams(scope.getParams()).on) api.develop.prewarmStages();
    });
  }, []);

  const current = (): Params => readParams(scope.getParams());
  const write = (next: Params, keys: readonly EditKey[]) => scope.setParams(editPatch(next, keys));
  const commit = (what: string) => scope.commit(`${TITLE}: ${what}`);

  const slider = (key: NumericKey, disabled = false) => {
    const range = RANGES[key];
    return (
      <Slider
        key={key}
        label={SLIDER_LABELS[key] ?? LABELS[key]}
        title={TIPS[key]}
        disabled={disabled}
        value={p[key]}
        min={range.min}
        max={range.max}
        step={range.step}
        defaultValue={DEFAULT_PARAMS[key]}
        onChange={(v) => write({ ...current(), [key]: snapTo(v, range) }, [key])}
        onCommit={() => commit(LABELS[key].toLowerCase())}
      />
    );
  };

  const choice = <K extends "method" | "space" | "gamma" | "maskMethod">(key: K, options: { value: string; label: string }[]) => (
    <Field key={key} label={LABELS[key]}>
      <Select
        ariaLabel={LABELS[key]}
        title={TIPS[key]}
        value={p[key]}
        options={options}
        onChange={(v) => {
          if (!options.some((o) => o.value === v)) return;
          write({ ...current(), [key]: v }, [key]);
          commit(LABELS[key].toLowerCase());
        }}
      />
    </Field>
  );

  const curve = (key: CurveKey, flat: boolean, periodic: boolean, identity: number, hueBar = false) => {
    const value = p[key];
    const type = value[0] ?? 0;
    const label = LABELS[key];
    return (
      <Stack key={key} gap={4}>
        <Field label={label}>
          <Select
            ariaLabel={`${label} type`}
            value={String(type)}
            options={flat ? FLAT_TYPES : DIAGONAL_TYPES}
            onChange={(v) => {
              const picked = Number(v);
              if (picked === (current()[key][0] ?? 0)) return;
              write({ ...current(), [key]: curveStart(key, picked, flat, identity) }, [key]);
              commit(label);
            }}
          />
        </Field>
        {type === DCT.parametric && !flat ? (
          parametric(key)
        ) : type !== 0 ? (
          <CurveGraph
            label={label}
            curve={value}
            flat={flat}
            periodic={periodic}
            identity={identity}
            hueBar={hueBar}
            onChange={(next) => write({ ...current(), [key]: next }, [key])}
            onCommit={() => commit(label)}
            onReset={() => {
              write({ ...current(), [key]: DEFAULT_PARAMS[key] }, [key]);
              commit(label);
            }}
          />
        ) : null}
      </Stack>
    );
  };

  const parametric = (key: CurveKey) => {
    const value = p[key];
    const set = (i: number, v: number) => {
      const next = [...current()[key]];
      next[i] = v;
      write({ ...current(), [key]: next }, [key]);
    };
    return (
      <Stack gap={2}>
        {PARAMETRIC.map((name, k) => (
          <Slider
            key={name}
            label={name}
            value={Math.round(value[4 + k] ?? 0)}
            min={-100}
            max={100}
            step={1}
            defaultValue={0}
            onChange={(v) => set(4 + k, Math.round(Math.min(Math.max(v, -100), 100)))}
            onCommit={() => commit(`${LABELS[key]} ${name.toLowerCase()}`)}
          />
        ))}
        {SPLITS.map(({ label, name }, k) => (
          <Slider
            key={name}
            label={label}
            title={name}
            value={Math.round((value[1 + k] ?? 0) * 100)}
            min={SPLIT_RANGE.min}
            max={SPLIT_RANGE.max}
            step={SPLIT_RANGE.step}
            defaultValue={[25, 50, 75][k]}
            onChange={(v) => {
              const split = snapTo(v, SPLIT_RANGE) / 100;
              const splits = [value[1], value[2], value[3]];
              splits[k] = split;
              if (splits[0] < splits[1] && splits[1] < splits[2]) set(1 + k, split);
            }}
            onCommit={() => commit(`${LABELS[key]} ${name.toLowerCase()}`)}
          />
        ))}
      </Stack>
    );
  };

  const advanced = p.advanced;
  const plainView = view === "standard";
  const maskOrUnsharp = view === "mask" || view === "unsharp";
  const highlightMethod = p.method === "highlight" || p.method === "highlightsPlus";

  return (
    <Stack gap={6} style={{ padding: 12 }}>
      <Toggle
        checked={p.on}
        label={LABELS.on}
        onChange={(checked) => {
          write({ ...current(), on: checked }, ["on"]);
          commit(checked ? "on" : "off");
        }}
      />
      <SegmentedControl
        size="sm"
        value={advanced ? "advanced" : "standard"}
        options={[
          { value: "standard", label: "Standard" },
          { value: "advanced", label: "Advanced" },
        ]}
        onChange={(v) => {
          const on = v === "advanced";
          const next: Params = { ...current(), advanced: on };
          if (!on) for (const key of STANDARD_RESET) copyKey(next, DEFAULT_PARAMS, key);
          write(next, on ? ["advanced"] : ["advanced", ...STANDARD_RESET]);
          if (!on) setView("standard");
          commit(on ? "advanced" : "standard");
        }}
      />
      {choice("method", METHOD_OPTIONS)}
      {choice("space", SPACE_OPTIONS)}
      <Stack gap={2}>
        {slider("strength")}
        {slider("radius")}
        {slider("contrast")}
        {highlightMethod ? slider("highlightThreshold") : null}
        {p.method === "highlightsPlus" ? (
          <>
            {slider("protectFrom")}
            {slider("protectSoftness")}
            {slider("protectAmount")}
          </>
        ) : null}
      </Stack>
      {advanced ? (
        <Field label="Process">
          <Select
            ariaLabel="Process"
            title={TIPS.view}
            value={view}
            options={VIEW_OPTIONS}
            onChange={(v) => {
              const next = VIEWS.find((option) => option === v);
              if (next) setView(next);
            }}
          />
        </Field>
      ) : null}
      {advanced ? (
        <Section title="Mask">
          <Stack gap={6}>
            {choice("maskMethod", MASK_OPTIONS)}
            {p.maskMethod !== "none" ? (
              <>
                {curve("maskCurve", false, false, 0)}
                <Stack gap={2}>
                  {slider("maskHighlights")}
                  {slider("maskHighlightsWidth")}
                  {slider("maskShadows")}
                  {slider("maskShadowsWidth")}
                  {p.maskMethod === "gaussian" ? slider("maskRadius") : null}
                </Stack>
              </>
            ) : null}
          </Stack>
        </Section>
      ) : null}
      <Section title="Settings">
        <Stack gap={6}>
          {advanced ? (
            <Section title="Equalizer">
              <Stack gap={6}>
                {p.space === "lab" ? curve("lightnessCurve", false, false, 0) : curve("lightnessCurveHsl", false, false, 0)}
                {plainView ? curve("hueCurve", true, true, 0.5, true) : null}
                {choice("gamma", GAMMA_OPTIONS)}
                {p.gamma === "free" ? (
                  <Stack gap={2}>
                    {slider("gammaValue")}
                    {slider("gammaSlope")}
                  </Stack>
                ) : null}
              </Stack>
            </Section>
          ) : null}
          {advanced && !maskOrUnsharp ? (
            <Section title="Tone mapping">
              <Stack gap={2}>
                {slider("iterations")}
                {slider("scaleGradient", p.iterations <= 1)}
                {slider("transmissionGradient", p.iterations <= 1)}
                {slider("strengthGradient", p.iterations <= 1)}
              </Stack>
            </Section>
          ) : null}
          <Section title="Transmission">
            <Stack gap={6}>
              {advanced && !maskOrUnsharp ? curve("transmissionCurve", true, false, 0) : null}
              <Stack gap={2}>
                {slider("scales")}
                {!maskOrUnsharp ? slider("threshold") : null}
              </Stack>
              {advanced && !maskOrUnsharp ? (
                <Toggle
                  checked={p.median}
                  label={LABELS.median}
                  onChange={(checked) => {
                    write({ ...current(), median: checked }, ["median"]);
                    commit(LABELS.median.toLowerCase());
                  }}
                />
              ) : null}
            </Stack>
          </Section>
          <Section title="Gain and offset">
            <Stack gap={6}>
              {curve("gainCurve", true, false, 0)}
              {plainView ? slider("offset") : null}
            </Stack>
          </Section>
        </Stack>
      </Section>
      <Button
        size="sm"
        onClick={() => {
          const next: Params = { ...DEFAULT_PARAMS, on: current().on, advanced: current().advanced };
          write(next, Object.keys(DEFAULT_PARAMS).filter((k) => k !== "on" && k !== "advanced") as EditKey[]);
          setView("standard");
          commit("reset");
        }}
      >
        Reset
      </Button>
    </Stack>
  );
}

/** A curve's own default when the type picked is its default's, as the
 *  original's editor keeps a profile's curve per type; otherwise the type's
 *  start. */
const curveStart = (key: CurveKey, type: number, flat: boolean, identity: number): number[] =>
  DEFAULT_PARAMS[key][0] === type ? [...DEFAULT_PARAMS[key]] : startCurve(type, flat, identity);

const copyKey = <K extends EditKey>(to: Params, from: Params, key: K): void => {
  to[key] = from[key];
};
