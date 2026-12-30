/*
  Moving pixel backgrounds and full-avatar outfits from the coin shop.
  Scenes are 32 tall and any width; the person stands in the middle 32 columns.
  Everything is drawn where it looks right standing still, because shared cards
  and "reduce motion" show it without animation.
  Lists show many Veils at once, so small things (drops, stars) move in a few layers, not one by one.
  Each drawing is built once as SVG text and reused. It never contains user input.
*/
const rect = ([x, y, w, h], fill, more = "") => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}" ${more}/>`;
// Many still blocks of one colour as a single element
const blocks = (list, fill, more = "") => `<path fill="${fill}" ${more} d="${list.map(([x, y, w, h]) => `M${x} ${y}h${w}v${h}h-${w}z`).join("")}"/>`;
const move = (name, seconds, offset = 0, vars = "") => `class="mav-${name}" style="animation-duration:${seconds.toFixed(2)}s;animation-delay:-${offset.toFixed(2)}s;${vars}"`;
const group = (more, ...parts) => `<g ${more}>${parts.join("")}</g>`;
const times = (n, draw) => Array.from({ length: Math.floor(n) }, (_, i) => draw(i));
// Deals the parts out over n groups that move together: motion(i) is group i's move()
const layers = (parts, n, motion) => times(n, (i) => group(motion(i), ...parts.filter((_, k) => k % n === i))).join("");

// The same numbers every time, so a scene never changes between visits
const random = (seed) => {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
};
const mix = (a, b, t) => "#" + [1, 3, 5].map((i) => {
  const from = parseInt(a.slice(i, i + 2), 16);
  return Math.round(from + (parseInt(b.slice(i, i + 2), 16) - from) * t).toString(16).padStart(2, "0");
}).join("");

const sky = (W, colors) => times(8, (i) => {
  const at = (i / 7) * (colors.length - 1);
  const k = Math.min(colors.length - 2, Math.floor(at));
  return rect([0, i * 4, W, 4], mix(colors[k], colors[k + 1], at - k));
}).join("");
const stars = (W, n, color, seed, height = 20) => {
  const r = random(seed);
  return layers(times(n, () => rect([Math.floor(r() * W), Math.floor(r() * height), 1, 1], color)), 4, (i) => move("twinkle", 2 + i * 0.6, i * 1.1));
};
// n things spread evenly over the width: draw(x, random)
const spread = (W, n, seed, draw) => {
  const r = random(seed);
  return times(n, (i) => draw(Math.floor(((i + r() * 0.8) * W) / Math.floor(n)), r));
};
const across = (...args) => spread(...args).join("");
const city = (W, seed, wall, light, low, high) => {
  const r = random(seed);
  const walls = [];
  const lit = [];
  const blinking = [];
  for (let x = 0; x < W;) {
    const w = Math.min(W - x, 4 + Math.floor(r() * 4));
    const h = low + Math.floor(r() * (high - low));
    walls.push([x, 32 - h, w, h]);
    for (let y = 33 - h; y < 31; y += 3) {
      for (let i = x + 1; i < x + w - 1; i += 2) {
        if (r() > 0.55) continue;
        if (r() < 0.2) blinking.push(rect([i, y, 1, 1], light));
        else lit.push([i, y, 1, 1]);
      }
    }
    x += w;
  }
  return blocks(walls, wall) + blocks(lit, light) + layers(blinking, 2, (i) => move("twinkle", 3.5 + i * 1.5, i * 2));
};
// A disc as one row of blocks per line
const disc = (cx, cy, radius, skip = () => false) => times(radius * 2, (i) => i)
  .filter((i) => cy - radius + i >= 0 && !skip(cy - radius + i))
  .map((i) => {
    const w = Math.round(Math.sqrt(Math.max(0, radius * radius - (i - radius + 0.5) ** 2)));
    return [cx - w, cy - radius + i, w * 2, 1];
  });
const loop = (W, seconds, tile) => group(move("slide", seconds, 0, `--w:-${W}px`), tile, group(`transform="translate(${W} 0)"`, tile));
const firework = ([x, y, color, offset]) => {
  const ring = (size) => [[0, -4], [3, -3], [4, 0], [3, 3], [0, 4], [-3, 3], [-4, 0], [-3, -3]].map(([dx, dy]) => [x + dx * size, y + dy * size, 1, 1]);
  return group(move("burst", 2.6, offset), blocks(ring(1), color), blocks(ring(0.5), "#FFF3C4"));
};
const floating = (W, n, seed, colors, size, name, slow) => layers(spread(W, n, seed, (x, r) => {
  const s = r() < 0.3 ? size : 1;
  return rect([x, Math.floor(r() * 30), s, name === "petal" ? 1 : s], colors[Math.floor(r() * colors.length)]);
}), 4, (i) => move(name, slow * (1.1 + i * 0.25), slow * i * 0.4));

const SCENES = {
  monsoon: (W) => sky(W, ["#0C1826", "#1B3346", "#28485C"])
    + city(W, 77, "#0E1B28", "#F2C66D", 7, 15)
    + blocks([[0, 0, 9, 2], [2, 2, 5, 1], [W - 11, 0, 11, 2], [W - 8, 2, 6, 1], [W / 2 - 6, 0, 14, 1]], "#38546A")
    + rect([0, 0, W, 32], "#CFE6FF", `opacity="0" ${move("lightning", 7, 2)}`)
    + layers(spread(W, W * 0.6, 5, (x, r) => rect([x, Math.floor(r() * 29), 1, 3], "#7DA6C4")), 4, (i) => move("rain", 1.3 + i * 0.2, i * 0.45))
    + layers(spread(W, W / 4, 9, (x) => rect([x, 31, 2, 1], "#BFE0F7")), 2, (i) => move("twinkle", 0.7 + i * 0.3, i * 0.4)),

  diwali: (W) => sky(W, ["#150B2E", "#2C1446", "#4A1D4A"])
    + stars(W, W / 4, "#C9B8FF", 31, 18)
    + [[4, 5, "#FF5D8F", 0], [W - 5, 4, "#FFD23F", 0.9], ...(W > 40 ? [[15, 10, "#5BE7C4", 1.6], [W - 17, 11, "#6CB6FF", 2.2]] : [])].map(firework).join("")
    + rect([0, 30, W, 2], "#241033")
    + across(W, W / 5.4, 3, (x) => rect([x, 28, 4, 1], "#D9763A") + rect([x + 1, 29, 2, 1], "#A84F22"))
    + layers(spread(W, W / 5.4, 3, (x) => rect([x + 1, 25, 2, 3], "#FFB02E") + rect([x + 1, 26, 1, 1], "#FFF3C4")), 2, (i) => move("flick", 0.6, i * 0.2)),

  train: (W) => sky(W, ["#0F1330", "#2B2458", "#6B3A66", "#D9725B"])
    + rect([W - 6, 3, 3, 3], "#FFF1C9")
    + loop(W, W / 2, city(W, 41, "#231C40", "#FFC76B", 9, 17))
    + loop(W, W / 10, across(W, Math.max(2, W / 18), 8, (x) => blocks([[x, 16, 1, 14], [x - 1, 16, 3, 1]], "#0E0B1E") + rect([x + 1, 17, 1, 1], "#FFE08A")))
    + rect([0, 30, W, 2], "#0E0B1E")
    + blocks([[0, 0, W, 1], [0, 31, W, 1], [0, 0, 1, 32], [W - 1, 0, 1, 32]], "#3A4258"),

  sea: (W) => sky(W, ["#0B5C78", "#083D5C", "#04182C"])
    + [[2, 3], [W / 2 - 4, 4], [W - 8, 3]].map(([x, w], i) => rect([x, 0, w, 24], "#7FE3F0", `opacity=".12" ${move("ray", 5, i * 1.7)}`)).join("")
    + [[1, 3, "#FFB43C", "#FFF3C4", 9], [W - 6, 13, "#FF6B85", "#FFD9E0", 12], [W > 40 ? 9 : 1, 20, "#7CFFCB", "#E8FFF5", 10]].map(([x, y, body, eye, t]) => group(
      move("swim", t, t / 2, `--from:${-x - 6}px;--to:${W - x + 2}px`),
      blocks([[x, y, 4, 2], [x - 1, y - 1, 1, 1], [x - 1, y + 2, 1, 1]], body), rect([x + 3, y, 1, 1], eye))).join("")
    + floating(W, W / 4, 12, ["#8DC4D6"], 2, "rise", 5)
    + times(6, (k) => group(move("sway", 2, k * 0.25), ...[1, 3, W - 5, W - 3, ...(W > 40 ? [12, 14, W - 15] : [])].map((x, i) =>
      (k < 4 + (i % 3) ? rect([x + (k % 2), 29 - k * 2, 1, 2], i % 2 ? "#1E9E6A" : "#2FC987") : "")))).join("")
    + rect([0, 31, W, 1], "#C9A66B"),

  aurora: (W) => {
    const hills = times(W, (x) => {
      const h = 5 + Math.round(3 * Math.abs(Math.sin(x * 0.42)) + 2 * Math.abs(Math.sin(x * 0.17 + 1)));
      return [x, 32 - h, 1, h];
    });
    return sky(W, ["#050B1C", "#0A1B33", "#12304A"])
      + stars(W, W / 2.5, "#FFFFFF", 17)
      + times(W / 4, (pair) => group(move("aurora", 4, pair * 0.54), ...[pair * 2, pair * 2 + 1].map((i) => {
        const y = 3 + Math.round(3 * Math.sin(i * 0.55));
        const color = ["#3DFFB0", "#4DE8D0", "#8C7BFF"][Math.floor((Math.sin(i * 0.35) + 1) * 1.49)];
        return [[0, 3, 0.75], [3, 4, 0.4], [7, 5, 0.16]].map(([dy, h, o]) => rect([i * 2, y + dy, 2, h], color, `opacity="${o}"`)).join("");
      }))).join("")
      + blocks(hills, "#0B1624") + blocks(hills.map(([x, y]) => [x, y, 1, 2]), "#DCEBFA");
  },

  retro: (W) => {
    const c = W / 2;
    const sun = disc(c, 14, 14, (y) => y > 20 || (y > 11 && y % 3 === 0));
    const palm = (x) => [[0, 13, 1, 12], [-2, 12, 2, 1], [-3, 13, 1, 2], [1, 12, 2, 1], [3, 13, 1, 2], [0, 11, 1, 2], [-1, 10, 1, 1], [1, 10, 1, 1]].map(([dx, y, w, h]) => [x + dx, y, w, h]);
    return sky(W, ["#1A0B3D", "#5B1A78", "#D13B8A", "#FF9A4D"])
      + sun.map((row) => rect(row, mix("#FFE66D", "#FF5D8F", row[1] / 20))).join("")
      + rect([0, 21, W, 11], "#1A0B3D") + rect([0, 21, W, 1], "#5CF2FF")
      + `<path d="${times(17, (i) => `M${c + (i - 8) * 3} 21L${c + (i - 8) * 12} 32`).join("")}" stroke="#B14DFF" stroke-width=".5"/>`
      + [21, 22, 24, 28].map((y, i) => rect([0, y, W, 0.7], "#5CF2FF", move("road", 2.4, i * 0.6, `--up:${21 - y}px;--down:${32 - y}px`))).join("")
      + blocks([...palm(2), ...palm(W - 3)], "#120726");
  },

  // These four come with a full avatar
  space: (W) => sky(W, ["#05060F", "#0B0E22"])
    + stars(W, W * 0.6, "#FFFFFF", 23, 30)
    + (W > 40
      ? blocks([[0, 24, 18, 8], [0, 22, 12, 2]], "#2F7FD6") + blocks([[1, 25, 3, 2], [8, 27, 6, 3]], "#4CC27A")
      : blocks([[0, 24, 5, 8], [0, 22, 3, 2]], "#2F7FD6") + rect([1, 25, 3, 2], "#4CC27A"))
    + [0, 1].map((i) => group(move("shoot", 5, i * 2.4), rect([W - 5, 1 + i * 7, 2, 1], "#FFFFFF"), rect([W - 3, 1 + i * 7, 3, 1], "#3A6391"))).join(""),
  redmoon: (W) => sky(W, ["#1B0F1F", "#3A1526", "#6B1F2E"])
    + blocks(disc(W / 2, 12, 13), "#F2D9B0") + blocks([[W / 2 + 8, 5, 2, 2], [W / 2 - 12, 8, 2, 3]], "#D9BC90")
    + rect([0, 28, W, 4], "#160A14")
    + floating(W, W / 3, 6, ["#FF8FB0"], 2, "petal", 5),
  lava: (W) => sky(W, ["#14070A", "#2B0C0C", "#5A160C"])
    + blocks([[0, 14, 3, 18], [3, 20, 3, 12], [W - 3, 12, 3, 20], [W - 7, 21, 4, 11]], "#1C0A0A")
    + rect([0, 29, W, 3], "#FF5A1A")
    + layers(spread(W, W / 3, 21, (x, r) => rect([x, 28, 2, 1], r() < 0.5 ? "#FFB02E" : "#FF7A1A")), 2, (i) => move("flick", 0.9, i * 0.3))
    + floating(W, W / 2.2, 14, ["#FFD23F", "#FF7A1A"], 1, "rise", 3),
  neonlane: (W) => sky(W, ["#0C0A1E", "#17123A"])
    + (W > 40 ? city(W, 19, "#0A0818", "#8C7BFF", 6, 12) : "")
    + blocks([[0, 0, 5, 32], [W - 5, 0, 5, 32]], "#120E2A") + rect([0, 30, W, 2], "#0A0818")
    + blocks([[1, 4, 3, 1], [1, 6, 1, 4], [3, 6, 1, 4], [1, 11, 3, 1], [1, 31, 3, 1]], "#FF4DD8", move("neon", 3))
    + blocks([[W - 4, 3, 1, 7], [W - 2, 3, 1, 7], [W - 3, 6, 1, 1], [W - 4, 31, 3, 1]], "#22E1FF", move("neon", 4, 1.5)),
};

// Drawn over the person
const OUTFITS = {
  stargazer: () => rect([6, 2, 20, 23], "#7FD8FF", 'opacity=".13"')
    + blocks([[4, 27, 24, 5]], "#E8ECF4") + blocks([[9, 25, 14, 3], [2, 11, 2, 7], [28, 11, 2, 7]], "#C3CAD9")
    + rect([7, 29, 4, 2], "#D0342C") + rect([20, 29, 2, 1], "#4ADE80", move("twinkle", 1.6)) + rect([23, 29, 2, 1], "#FFD23F", move("twinkle", 1.6, 0.8))
    + blocks([[9, 1, 14, 1], [6, 2, 3, 1], [23, 2, 3, 1], [5, 3, 1, 2], [26, 3, 1, 2], [4, 5, 1, 17], [27, 5, 1, 17], [5, 22, 1, 2], [26, 22, 1, 2], [6, 24, 3, 1], [23, 24, 3, 1], [9, 25, 14, 1]], "#FFFFFF")
    + blocks([[7, 4, 2, 6], [7, 11, 1, 2]], "#FFFFFF", 'opacity=".75"')
    + rect([6, 3, 2, 20], "#FFFFFF", `opacity=".2" ${move("shine", 4)}`),
  ninja: () => blocks([[5, 3, 22, 6], [8, 2, 16, 1], [4, 8, 3, 16], [25, 8, 3, 16]], "#15151C")
    + blocks([[7, 17, 18, 7], [9, 24, 14, 2]], "#1F1F2B") + rect([8, 19, 16, 1], "#2D2D3D")
    + rect([5, 8, 22, 3], "#D0342C") + rect([12, 8, 8, 3], "#C3CAD9") + blocks([[14, 9, 1, 1], [17, 9, 1, 1]], "#5A6274")
    + rect([27, 9, 3, 2], "#D0342C", move("flick", 0.9)) + rect([29, 11, 3, 2], "#B52B24", move("flick", 0.9, 0.3))
    + rect([3, 22, 2, 10], "#6B4A2B") + rect([2, 20, 4, 2], "#F4C542"),
  magma: () => layers([[[9, 8, 1, 4], [10, 11, 2, 1]], [[22, 9, 1, 3], [20, 11, 2, 1]], [[8, 18, 3, 1], [10, 19, 1, 3]], [[21, 18, 3, 1], [21, 19, 1, 2]], [[15, 20, 2, 1], [14, 21, 1, 2]], [[12, 28, 1, 3], [13, 29, 3, 1], [19, 28, 1, 3]]]
    .map((crack) => blocks(crack, "#FF7A1A")), 2, (i) => move("glow", 2, i * 0.8))
    + blocks([[10, 13, 4, 2], [18, 13, 4, 2]], "#FFD23F") + blocks([[12, 13, 1, 2], [19, 13, 1, 2]], "#FFF8DC")
    + blocks([[7, 2, 3, 6], [14, 1, 3, 6], [22, 2, 3, 6]], "#FF7A1A", move("flick", 0.5)) + blocks([[10, 0, 3, 7], [18, 0, 3, 7]], "#FFB02E", move("flick", 0.5, 0.25)),
  neoncat: () => [[blocks([[6, 2, 5, 4], [6, 0, 2, 2]], "#6C5CE7"), rect([7, 3, 2, 3], "#FF8FD0")], [blocks([[21, 2, 5, 4], [24, 0, 2, 2]], "#6C5CE7"), rect([23, 3, 2, 3], "#FF8FD0")]]
    .map((ear, i) => group(move("twitch", 3.4, i * 1.2), ...ear)).join("")
    + [9, 18].map((x) => group(move("blink", 4), rect([x, 13, 5, 3], "#22E1FF"), rect([x + 2, 13, 1, 3], "#0D0D0D"), rect([x + 1, 13, 1, 1], "#FFFFFF"))).join("")
    + rect([15, 17, 2, 1], "#FF8FD0") + blocks([[14, 18, 1, 1], [17, 18, 1, 1]], "#713D39")
    + blocks([[3, 17, 5, 1], [3, 19, 5, 1], [24, 17, 5, 1], [24, 19, 5, 1]], "#FFFFFF", 'opacity=".8"')
    + group(move("flick", 1.4), blocks([[29, 20, 2, 3], [28, 23, 2, 5]], "#6C5CE7"), rect([29, 18, 2, 2], "#FF8FD0"))
    + rect([13, 27, 6, 1], "#FF4DD8") + rect([15, 28, 2, 2], "#F4C542"),
};

const made = new Map();
const once = (key, draw) => {
  if (!made.has(key)) made.set(key, { __html: draw() });
  return made.get(key);
};

export const isScene = (kind) => Object.prototype.hasOwnProperty.call(SCENES, kind || "");
export const sceneSvg = (kind, width) => once(`${kind}/${width}`, () => SCENES[kind](width));
export const outfitSvg = (kind) => once(kind, OUTFITS[kind]);
