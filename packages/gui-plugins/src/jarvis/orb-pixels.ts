// Draw at the icon's native size so the dotted surface and tilted equator stay sharp.
const rows = [
  ".......ca.......",
  "....aacacaac....",
  "...acbcbdbcac...",
  "..ccbcbcbdacac..",
  ".bcbcbcbdacacac.",
  ".cbcbfbeddfefea.",
  ".bcbcefefeefefa.",
  "ccbceeefdcacacca",
  "bccfefcdcacacaac",
  ".beeabadabababc.",
  ".cfabadabababaa.",
  ".bcbabadababaca.",
  "..babadabababa..",
  "...bcbddabacc...",
  "....bcbccbcb....",
  ".......bc.......",
]

export function orbPixels() {
  const palette = new Map([
    ["a", "#102c69"],
    ["b", "#194b9b"],
    ["c", "#247dd8"],
    ["d", "#39adeb"],
    ["e", "#73deff"],
    ["f", "#d1f9ff"],
  ])

  return rows
    .flatMap((row, y) =>
      Array.from(row).flatMap((pixel, x) => {
        const color = palette.get(pixel)

        return color ? [`${x}px ${y}px ${color}`] : []
      }),
    )
    .join(", ")
}
