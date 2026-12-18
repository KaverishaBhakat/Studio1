/**
 * 5×7 dot-matrix lettering (square dots) used for "See Risk. Stop Spread."
 * and the 01 / S/01 / W/04 / A/01 / Trace labels.
 * Each glyph is 5 columns × 9 rows (7 rows + 2 descender rows); advance = 6 columns.
 * Size is controlled with the CSS custom property --dot (the dot pitch).
 */

const G: Record<string, string[]> = {
  " ": [],
  S: ["01110", "10001", "10000", "01110", "00001", "10001", "01110"],
  R: ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
  A: ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
  T: ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
  W: ["10001", "10001", "10001", "10101", "10101", "10101", "01010"],
  a: ["00000", "00000", "01110", "00001", "01111", "10001", "01111"],
  c: ["00000", "00000", "01110", "10000", "10000", "10001", "01110"],
  d: ["00001", "00001", "01101", "10011", "10001", "10001", "01111"],
  e: ["00000", "00000", "01110", "10001", "11111", "10000", "01110"],
  i: ["00100", "00000", "01100", "00100", "00100", "00100", "01110"],
  k: ["10000", "10000", "10010", "10100", "11000", "10100", "10010"],
  o: ["00000", "00000", "01110", "10001", "10001", "10001", "01110"],
  p: ["00000", "00000", "11110", "10001", "10001", "10001", "11110", "10000", "10000"],
  r: ["00000", "00000", "10110", "11001", "10000", "10000", "10000"],
  s: ["00000", "00000", "01111", "10000", "01110", "00001", "11110"],
  t: ["01000", "01000", "11100", "01000", "01000", "01001", "00110"],
  ".": ["00000", "00000", "00000", "00000", "00000", "01100", "01100"],
  "/": ["00001", "00001", "00010", "00100", "01000", "10000", "10000"],
  "0": ["01110", "10001", "10011", "10101", "11001", "10001", "01110"],
  "1": ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
  "4": ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
};

const ROWS = 9;
const ADV = 6;
const DOT = 0.76; // dot size relative to pitch

type Props = {
  text: string;
  className?: string;
  as?: "span" | "h1";
};

export default function DotMatrix({ text, className = "", as = "span" }: Props) {
  const chars = text.split("");
  const w = chars.length * ADV - 1;
  const rects: React.ReactNode[] = [];
  const off = (1 - DOT) / 2;

  chars.forEach((ch, ci) => {
    const rows = G[ch] ?? [];
    rows.forEach((row, ry) => {
      for (let cx = 0; cx < row.length; cx++) {
        if (row[cx] === "1") {
          rects.push(
            <rect
              key={`${ci}-${ry}-${cx}`}
              x={ci * ADV + cx + off}
              y={ry + off}
              width={DOT}
              height={DOT}
            />
          );
        }
      }
    });
  });

  const Tag = as;
  return (
    <Tag className={`dots ${className}`} aria-label={text}>
      <svg
        viewBox={`0 0 ${w} ${ROWS}`}
        style={{ width: `calc(var(--dot) * ${w})`, height: `calc(var(--dot) * ${ROWS})` }}
        fill="currentColor"
        aria-hidden="true"
      >
        {rects}
      </svg>
    </Tag>
  );
}
