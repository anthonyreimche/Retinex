// How wide core's Slider sets a label, to check it stays on one line as the
// core panels' do. Core sets labels in Afacad (SIL OFL 1.1) at 11px, 13px
// under Larger text, with a 120% size-adjust, in an 80 px column (w-20), and
// a label of more than one word wraps past it. The advances are Afacad's
// default instance's hmtx, in units of its 1440-unit em.

const ADVANCES: Readonly<Record<string, number>> = {"a": 760, "b": 760, "c": 630, "d": 760, "e": 710, "f": 450, "g": 760, "h": 720, "i": 300, "j": 300, "k": 630, "l": 300, "m": 1120, "n": 720, "o": 740, "p": 760, "q": 760, "r": 450, "s": 510, "t": 450, "u": 720, "v": 630, "w": 1000, "x": 600, "y": 650, "z": 530, "A": 800, "B": 750, "C": 900, "D": 960, "E": 630, "F": 600, "G": 940, "H": 800, "I": 390, "J": 540, "K": 780, "L": 600, "M": 1080, "N": 990, "O": 1060, "P": 720, "Q": 1060, "R": 780, "S": 660, "T": 690, "U": 800, "V": 750, "W": 1200, "X": 870, "Y": 690, "Z": 660, "0": 750, "1": 750, "2": 750, "3": 750, "4": 750, "5": 750, "6": 750, "7": 750, "8": 750, "9": 750, " ": 300, "(": 480, ")": 480, "+": 750, ".": 270, ",": 270, "-": 360, "=": 750, "*": 600, "/": 480, "%": 1080};

const UNITS_PER_EM = 1440;
const SIZE_ADJUST = 1.2;

/** Core's Slider label column. */
export const LABEL_COLUMN_PX = 80;

/** Larger text's size for core's 11px labels. */
export const LARGER_TEXT_PX = 13;

/** The label's width in px at `px`. */
export function labelWidth(label: string, px: number): number {
  let units = 0;
  for (const ch of label) {
    const advance = ADVANCES[ch];
    if (advance === undefined) throw new Error(`no advance for "${ch}" in ${label}`);
    units += advance;
  }
  return (units / UNITS_PER_EM) * px * SIZE_ADJUST;
}
