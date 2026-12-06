// Reads a plain `linear-gradient(to right, ...)` of evenly spaced rgb() and
// hsl() stops and gives its colour at a place along it, as a browser blends
// it, so two gradients drawn from different stops can be compared by what
// they show.

type Rgb = [number, number, number];

function hslToRgb(hue: number, saturation: number, lightness: number): Rgb {
  const s = saturation / 100;
  const l = lightness / 100;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + hue / 30) % 12;
    return (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))) * 255;
  };
  return [f(0), f(8), f(4)];
}

function stopsOf(css: string): Rgb[] {
  const body = /^linear-gradient\(to right, (.*)\)$/.exec(css)?.[1];
  if (!body) throw new Error(`not a left-to-right gradient: ${css}`);
  const colours = body.match(/(?:rgb|hsl)\([^)]*\)/g) ?? [];
  return colours.map((c) => {
    const numbers = (c.match(/[\d.]+/g) ?? []).map(Number);
    return c.startsWith("rgb") ? [numbers[0], numbers[1], numbers[2]] : hslToRgb(numbers[0], numbers[1], numbers[2]);
  });
}

export function colourAt(css: string, t: number): Rgb {
  const stops = stopsOf(css);
  const x = Math.min(Math.max(t, 0), 1) * (stops.length - 1);
  const i = Math.min(Math.floor(x), stops.length - 2);
  const f = x - i;
  return [0, 1, 2].map((k) => stops[i][k] + (stops[i + 1][k] - stops[i][k]) * f) as Rgb;
}

/** The largest channel difference, in 0 to 255, between two gradients along their length. */
export function largestDifference(a: string, b: string, samples = 61): number {
  let worst = 0;
  for (let i = 0; i < samples; i++) {
    const ca = colourAt(a, i / (samples - 1));
    const cb = colourAt(b, i / (samples - 1));
    for (let k = 0; k < 3; k++) worst = Math.max(worst, Math.abs(ca[k] - cb[k]));
  }
  return worst;
}
