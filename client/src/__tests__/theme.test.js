import fs from "fs";
import path from "path";

// Keeps the look consistent: greys come from styles/theme.css and sizes from its scale
const SRC = path.join(__dirname, "..");
const SKIP = ["theme.css", "AvatarAnimations.css"]; // the list itself, and artwork
const files = ["App.css", ...fs.readdirSync(path.join(SRC, "styles")).filter((f) => !SKIP.includes(f)).map((f) => `styles/${f}`)];
const css = files.map((f) => [f, fs.readFileSync(path.join(SRC, f), "utf8").replace(/\/\*[\s\S]*?\*\//g, "")]);

const TEXT = [11, 12, 13, 14, 15, 16, 17, 18, 20, 24, 28, 32, 40, 48, 64, 76, 100]; // 17: post text on phones, 76 and 100: the 404 page
const CORNER = [2, 3, 4, 8, 10, 12, 16, 20, 28, 999]; // 2 to 4: thin bars and tiny tags, 28: the message box

const find = (regex, wrong) => css.flatMap(([f, text]) => [...text.matchAll(regex)].filter(wrong).map((m) => `${f}: ${m[0]}`));

test("greys come from the shared list", () => {
  const isGrey = ([, hex]) => {
    const [r, g, b] = (hex.length === 3 ? [...hex].map((c) => c + c) : hex.match(/../g)).map((c) => parseInt(c, 16));
    return hex !== "000" && Math.max(r, g, b) - Math.min(r, g, b) < 6;
  };
  expect(find(/#([0-9a-f]{6}|[0-9a-f]{3})\b/gi, isGrey)).toEqual([]);
});

test("text sizes and corners stay on the scale", () => {
  expect(find(/font(?:-size)?: *(?:\d00 )?(\d+)px/g, (m) => !TEXT.includes(+m[1]))).toEqual([]);
  expect(find(/radius: *(\d+)px/g, (m) => !CORNER.includes(+m[1]))).toEqual([]);
});

test("every colour and font used is defined", () => {
  const all = css.map(([, text]) => text).join("") + fs.readFileSync(path.join(SRC, "styles/theme.css"), "utf8");
  const defined = new Set([...all.matchAll(/(--[a-z0-9-]+):/g)].map((m) => m[1]));
  expect(find(/var\((--(?!bs-)[a-z0-9-]+)\)/g, (m) => !defined.has(m[1]))).toEqual([]);
});
