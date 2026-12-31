import sharp from "sharp";
// Original deterministic screen prints, rendered once on first launch.
export async function printArt(n: number) {
  let seed = 895 + n;
  function rand() {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  }
  let s = "";
  function path(d: string, c: string) {
    s += '<path d="' + d + '" fill="' + c + '"/>';
  }
  function sun(x: number, y: number, r: number, c: string) {
    s +=
      '<circle cx="' + x + '" cy="' + y + '" r="' + r + '" fill="' + c + '"/>';
  }
  const paper = "#f5e7ca",
    ink = "#161b29",
    red = "#ff4924",
    blue = "#203ed7";
  path(
    "M0 0H1400V1100H0Z",
    [paper, "#ff7847", "#e2c9f4", "#b4d4b6", ink, paper][n]!,
  );
  if (n === 0 || n === 3) {
    sun(850, 350, 250, n ? paper : red);
    for (let j = 0; j < 9; j++) {
      let d = "M0 1100",
        drift = 0;
      for (let x = 0; x <= 1400; x++) {
        drift = drift * 0.987 + (rand() - 0.5) * 6;
        let y =
          450 +
          j * 66 +
          Math.cos(x / 245 + j * 2) * 114 +
          Math.sin(x / 88 + j) * 27 +
          Math.cos(x / 29) * 8 +
          drift;
        if (j === 0) y += Math.min(0, (x - 480) * 0.59);
        d += "L" + x + " " + Math.round(y);
      }
      path(
        d + "V1100Z",
        (n
          ? [
              "#96ae95",
              "#829e82",
              "#668775",
              "#54786a",
              "#417165",
              "#275c50",
              "#194640",
              "#183739",
              "#11252a",
            ]
          : [
              "#b7c3ce",
              "#8caacb",
              "#618ac4",
              "#396cbc",
              "#2355b3",
              "#123e99",
              "#112e73",
              "#0b214e",
              "#0a152d",
            ])[j]!,
      );
    }
    for (let j = 0; j < 10; j++) {
      let x = 300 + rand() * 380,
        y = 120 + rand() * 190,
        r = 9 + rand() * 26;
      path(
        "M" +
          x +
          " " +
          y +
          " q" +
          r +
          " 3 " +
          r +
          " 14 q8 -16 " +
          r +
          " -18 q-15 10 -" +
          r +
          " 26Z",
        ink,
      );
    }
  } else if (n === 1 || n === 4) {
    for (let i = 0; i < 18; i++)
      s +=
        '<ellipse transform="rotate(' +
        i * 20 +
        ' 700 550)" cx="700" cy="280" rx="102" ry="318" fill="' +
        (n === 1 ? ink : "#fdafbd") +
        '"/>';
    sun(700, 550, 152, n === 1 ? paper : red);
  } else {
    for (let j = 0; j < 5; j++)
      for (let i = 0; i < 80; i++)
        s +=
          '<path d="M-30 ' +
          (i * 7 + j * 220) +
          " C500 " +
          (-800 + j * 220) +
          " 850 " +
          (1450 + j * 220) +
          " 1450 " +
          (i * 9 + j * 210 - 240) +
          '" stroke="' +
          (n === 2 ? blue : [red, ink, blue, ink, red][j]) +
          '" stroke-width="4" fill="none"/>';
  }
  let raw = await sharp(
    Buffer.from(
      '<svg width="1400" height="1100" xmlns="http://www.w3.org/2000/svg">' +
        s +
        "</svg>",
    ),
  )
    .removeAlpha()
    .raw()
    .toBuffer();
  for (let i = 0; i < raw.length; i += 3) {
    let shift = (rand() - 0.5) * 38 + (rand() < 0.02 ? 65 : 0);
    for (let j = i; j < i + 3; j++)
      raw[j] = Math.min(255, Math.max(0, raw[j]! + shift));
  }
  return sharp(raw, { raw: { width: 1400, height: 1100, channels: 3 } })
    .jpeg({ quality: 90 })
    .toBuffer();
}
