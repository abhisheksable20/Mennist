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

test("moving scenes stand still on small Veils and use only defined animations", () => {
  const css = fs.readFileSync(path.join(__dirname, "../styles/AvatarAnimations.css"), "utf8");
  const scenes = items.filter((i) => hasScene({ [i.slot]: i.value }));
  expect(scenes).toHaveLength(10);
  expect(hasScene({ background: "sea", frame: "gold" })).toBe(false);
  for (const i of scenes) {
    const html = draw({ [i.slot]: i.value }, 112);
    expect(html).not.toMatch(/NaN|undefined|is-still/);
    for (const [, name] of html.matchAll(/class="(mav-[a-z0-9]+)"/g)) expect(css).toContain(`.${name} {`);
    expect(draw({ [i.slot]: i.value }, 36)).toContain("is-still");
  }
});
