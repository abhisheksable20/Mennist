import fs from "fs";
import path from "path";
import { render } from "@testing-library/react";
import Avatar, { hasScene } from "../components/Avatar/Avatar";
import { SHOP_ITEMS } from "../../../functions/config/coins";

const items = Object.values(SHOP_ITEMS).filter((i) => i.category === "avatar" && i.value !== "mythic");
const draw = (avatar, size) => render(<Avatar avatar={avatar} size={size} />).container.innerHTML.replace(/av[a-z0-9_]+-/gi, "");

test("every avatar item in the shop changes the Veil", () => {
  const plain = draw({}, 112);
  expect(items.filter((i) => draw({ [i.slot]: i.value }, 112) === plain).map((i) => i.name)).toEqual([]);
});

test("Veils draw on browsers without Object.hasOwn", () => {
  const { hasOwn } = Object;
  delete Object.hasOwn;
  try {
    expect(hasScene({ background: "sea" })).toBe(true);
    expect(hasScene({})).toBe(false);
  } finally {
    Object.defineProperty(Object, "hasOwn", { value: hasOwn, writable: true, configurable: true });
  }
});

test("moving scenes play on small Veils too, with few moving parts", () => {
  const css = fs.readFileSync(path.join(__dirname, "../styles/AvatarAnimations.css"), "utf8");
  const scenes = items.filter((i) => hasScene({ [i.slot]: i.value }));
  expect(scenes).toHaveLength(10);
  expect(hasScene({ background: "sea", frame: "gold" })).toBe(false);
  for (const i of scenes) {
    const html = draw({ [i.slot]: i.value }, 36);
    expect(html).not.toMatch(/NaN|undefined/);
    const moving = [...html.matchAll(/class="(mav-[a-z0-9]+)"/g)].map(([, name]) => name);
    for (const name of moving) expect(css).toContain(`.${name} {`);
    // Every moving part costs a phone work, and lists show many Veils at once
    expect(moving.length).toBeGreaterThan(0);
    expect(moving.length).toBeLessThanOrEqual(16);
  }
});
