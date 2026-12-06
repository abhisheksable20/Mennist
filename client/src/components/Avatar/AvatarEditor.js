import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import Avatar from "./Avatar";
import AvatarLoading from "./AvatarLoading";
import { AVATAR_CATEGORIES, AVATAR_OPTIONS, DEFAULT_AVATAR, HAIR_COLORS } from "./avatarOptions";
import { loadAvatar, saveAvatar } from "./avatarService";
import { fetchShop, TIER_LABELS } from "../Coins/coinApi";
import TierBadge from "../Coins/TierBadge";
import "../../styles/Veil.css";

const PREMIUM_SLOTS = [
  { id: "set", label: "Full set" },
  { id: "aura", label: "Aura" },
  { id: "background", label: "Background" },
  { id: "frame", label: "Frame" },
  { id: "hairFx", label: "Hair colour" },
  { id: "eyes", label: "Eyes" },
  { id: "accessories", label: "Accessory" },
];
// What "None" means for each premium slot: empty, or back to a regular choice
const NONE_VALUE = {
  set: null, aura: null, background: null, frame: null, hairFx: null,
  accessories: "accessory-00",
  eyes: DEFAULT_AVATAR.eyes,
};
// Regular tabs where tapping the selected option again takes it off
const REMOVABLE = { accessories: "accessory-00", facialHair: "beard-00" };
const TIER_RANK = { rare: 1, epic: 2, legendary: 3, mythic: 4 };

const CATEGORIES = [...AVATAR_CATEGORIES, { id: "premium", label: "Premium" }];
const HINTS = {
  style: "The overall look your other choices build on.",
  skin: "Pick the tone that feels like you.",
  hair: "Pick a style, then a colour. A premium colour replaces the plain one.",
  eyes: "Premium eyes you own are under Premium.",
  nose: "A small detail that changes a lot.",
  mouth: "How your Veil looks at people.",
  accessories: "Tap the one you're wearing again to take it off.",
  facialHair: "Tap the one you're wearing again to take it off.",
  premium: "Items you unlocked in the shop. Tap one you're wearing to take it off.",
};
// id -> label for every regular choice, built once
const LABEL = Object.fromEntries(Object.values(AVATAR_OPTIONS).flat().map((o) => [o.id, o.label]));
const COLOR_LABEL = Object.fromEntries(HAIR_COLORS.map((c) => [c.color, c.label]));
// Fields that make up the look (what Undo, Randomize and "unsaved" care about)
const FIELDS = [...AVATAR_CATEGORIES.map((c) => c.id), "hairColor", ...PREMIUM_SLOTS.map((s) => s.id)];
const PART_LABEL = { ...Object.fromEntries(CATEGORIES.map((c) => [c.id, c.label])), hairColor: "Hair colour", set: "Full set", aura: "Aura", background: "Background", frame: "Frame", hairFx: "Hair colour" };

const pick = (list) => list[Math.floor(Math.random() * list.length)];
const changedParts = (a, b) => [...new Set(FIELDS.filter((f) => (a[f] ?? null) !== (b[f] ?? null)).map((f) => PART_LABEL[f]))];

const Icon = ({ d }) => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {d.map((p) => <path key={p} d={p} />)}
  </svg>
);
const UNDO = ["M3 12a9 9 0 1 0 3-6.7L3 8", "M3 3v5h5"];
const SHUFFLE = ["M16 3h5v5", "M4 20 21 3", "M21 16v5h-5", "m15 15 6 6", "M4 4l5 5"];

export default function AvatarEditor({ chatId, alert, sessionExpired }) {
  const [avatar, setAvatar] = useState(DEFAULT_AVATAR);
  const [saved, setSaved] = useState(DEFAULT_AVATAR);
  const [category, setCategory] = useState("hair");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [ownedItems, setOwnedItems] = useState(null);

  // Premium items this user has unlocked in the coin shop
  useEffect(() => {
    let active = true;
    fetchShop()
      .then((shop) => { if (active) setOwnedItems(shop.items.filter((i) => i.category === "avatar" && i.owned)); })
      .catch(() => { if (active) setOwnedItems([]); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    loadAvatar(chatId)
      .then((a) => { if (active) { setAvatar(a); setSaved(a); } })
      .catch((err) => {
        if (!active) return;
        if (err.response?.status === 401) {
          alert("Please start a new session.", "alert");
          sessionExpired();
        } else {
          alert("Couldn't load your avatar!", "alert");
        }
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chatId]);

  const changes = useMemo(() => changedParts(avatar, saved), [avatar, saved]);
  const dirty = changes.length > 0;

  // Badge for what is selected right now (before saving): the highest tier worn
  const liveTier = useMemo(() => ownedItems === null
    ? avatar.tier
    : ownedItems
      .filter((i) => avatar[i.slot] === i.value)
      .reduce((best, i) => (!best || TIER_RANK[i.tier] > TIER_RANK[best] ? i.tier : best), null),
  [ownedItems, avatar]);

  const itemName = (slot) => ownedItems?.find((i) => i.slot === slot && i.value === avatar[slot])?.name;

  function chooseOption(id) {
    setAvatar((cur) => ({
      ...cur,
      // Tapping the selected accessory or facial hair again removes it
      [category]: REMOVABLE[category] && cur[category] === id ? REMOVABLE[category] : id,
    }));
  }

  function wearPremium(slot, value) {
    // Tapping the item you're wearing again takes it off
    setAvatar((cur) => ({ ...cur, [slot]: cur[slot] === value ? NONE_VALUE[slot] : value }));
  }

  function randomize() {
    setAvatar((cur) => {
      const next = { ...cur, hairColor: pick(HAIR_COLORS).color, hairFx: null };
      for (const { id } of AVATAR_CATEGORIES) next[id] = pick(AVATAR_OPTIONS[id]).id;
      return next;
    });
  }

  async function handleSave() {
    if (!dirty || saving) return;
    setSaving(true);
    try {
      const { tier, mythicSeed, mythicEdition, ...toSave } = avatar;
      const result = await saveAvatar(toSave);
      setAvatar(result);
      setSaved(result);
      alert("Veil Profile Saved Successfully.", "success");
    } catch (err) {
      alert("Failed To Save Your Veil Profile!", "alert");
    } finally {
      setSaving(false);
    }
  }

  // Option previews only change with the look or the open part
  const tiles = useMemo(() => {
    if (category === "premium") return null;
    return AVATAR_OPTIONS[category].map((o) => (
      <Tile key={o.id} selected={avatar[category] === o.id} label={o.label} onClick={() => chooseOption(o.id)}>
        <Avatar avatar={{ ...avatar, [category]: o.id }} size={64} title={`${o.label} preview`} />
      </Tile>
    ));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [avatar, category]);

  if (loading) return <AvatarLoading />;

  const current = CATEGORIES.find((c) => c.id === category);
  const ownedHairFx = ownedItems?.filter((i) => i.slot === "hairFx") || [];
  const specs = [
    ["Skin", LABEL[avatar.skin]],
    ["Hair", avatar.hair === "hair-00" ? LABEL[avatar.hair]
      : `${LABEL[avatar.hair] || "Custom"} · ${itemName("hairFx") || COLOR_LABEL[avatar.hairColor] || "Custom"}`],
    ["Eyes", LABEL[avatar.eyes] || itemName("eyes") || "Premium"],
    ["Mouth", LABEL[avatar.mouth]],
    ["Accessory", LABEL[avatar.accessories] || itemName("accessories") || "Premium"],
    ["Facial hair", LABEL[avatar.facialHair]],
  ];
  const savingText = saving ? "Saving…" : "Save changes";

  return (
    <section className="veil-editor" aria-labelledby="veil-title">
      <header className="veil-head">
        <div className="veil-head-text">
          <nav aria-label="Breadcrumb" className="veil-crumbs"><Link to="/">Home</Link><span aria-hidden="true">/</span><span>Veil</span></nav>
          <h1 id="veil-title">Veil</h1>
          <p>Your pixel identity. It's the only face anyone on Mennist ever sees.</p>
        </div>
        <div className="veil-head-actions">
          {dirty && <span className="veil-unsaved"><span className="veil-dot" aria-hidden="true" />Unsaved changes</span>}
          <button type="button" className="veil-btn veil-btn-ghost" onClick={() => setAvatar(saved)} disabled={!dirty || saving} aria-label="Undo changes">
            <Icon d={UNDO} /><span className="veil-btn-text">Undo</span>
          </button>
          <button type="button" className="veil-btn veil-btn-sec" onClick={randomize} disabled={saving} aria-label="Randomize">
            <Icon d={SHUFFLE} /><span className="veil-btn-text">Randomize</span>
          </button>
          <button type="button" className="veil-btn veil-btn-pri veil-save-desktop" onClick={handleSave} disabled={!dirty || saving}>{savingText}</button>
        </div>
      </header>

      <div className="veil-panel veil-work">
        <aside className="veil-preview" aria-label="Preview">
          <div className="veil-preview-top"><span className="veil-label">Preview</span>{liveTier && <TierBadge tier={liveTier} edition={avatar.mythicEdition} />}</div>
          <div className="veil-stage">
            <Avatar avatar={avatar} size={192} title="Your Veil" />
          </div>
          <div className="veil-preview-name">
            <strong>{LABEL[avatar.style] || "Your Veil"}</strong>
            <span>Shown on your posts, Echoes and chats</span>
          </div>
          <dl className="veil-specs">
            {specs.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
          </dl>
        </aside>

        <nav className="veil-cats" aria-label="Veil parts">
          <span className="veil-label veil-cats-label">Customise</span>
          {CATEGORIES.map((c) => (
            <button key={c.id} type="button" className={c.id === category ? "veil-cat is-on" : "veil-cat"}
              aria-current={c.id === category ? "true" : undefined} onClick={() => setCategory(c.id)}>
              <span>{c.label}</span>
              <span className="veil-cat-n">{c.id === "premium" ? (ownedItems?.length ?? "") : AVATAR_OPTIONS[c.id].length}</span>
            </button>
          ))}
        </nav>

        <div className="veil-main">
          <div className="veil-main-head">
            <h2>{current.label}</h2>
            <p>{HINTS[category]}</p>
          </div>

          {category === "premium" ? (
            <PremiumPicker avatar={avatar} ownedItems={ownedItems} onWear={wearPremium} />
          ) : (
            <div className="veil-group">
              <div className="veil-group-head"><span className="veil-label">{category === "hair" ? "Style" : "Options"}</span><span className="veil-meta">{tiles.length} options</span></div>
              <div className="veil-tiles">{tiles}</div>
            </div>
          )}

          {category === "hair" && (
            <div className="veil-group">
              <div className="veil-group-head"><span className="veil-label">Colour</span><span className="veil-meta is-strong">{itemName("hairFx") || COLOR_LABEL[avatar.hairColor] || ""}</span></div>
              <div className="veil-swatches">
                {HAIR_COLORS.map((c) => {
                  const on = !avatar.hairFx && avatar.hairColor === c.color;
                  return (
                    <button key={c.id} type="button" className={on ? "veil-swatch is-on" : "veil-swatch"}
                      style={{ backgroundColor: c.color }} title={c.label} aria-label={c.label} aria-pressed={on}
                      // A plain colour replaces any premium hair colour
                      onClick={() => setAvatar((cur) => ({ ...cur, hairColor: c.color, hairFx: null }))} />
                  );
                })}
              </div>
            </div>
          )}

          {category === "hair" && (
            <div className="veil-group">
              <div className="veil-group-head"><span className="veil-label">Premium colours</span><Link to="/coins/shop" className="veil-link">Browse shop</Link></div>
              {ownedHairFx.length ? (
                <div className="veil-tiles">
                  {ownedHairFx.map((item) => (
                    <Tile key={item.id} selected={avatar.hairFx === item.value} label={item.name} tier={item.tier}
                      onClick={() => wearPremium("hairFx", item.value)}>
                      <Avatar avatar={{ ...avatar, hairFx: item.value }} size={64} title={`${item.name} preview`} />
                    </Tile>
                  ))}
                </div>
              ) : <p className="veil-empty">Unlock glowing and gradient hair with coins from your daily Ritzz.</p>}
            </div>
          )}
        </div>
      </div>

      <div className="veil-savebar">
        <span className="veil-savebar-text">
          {dirty
            ? <><strong><span className="veil-dot" aria-hidden="true" />Unsaved changes</strong><span>{changes.join(", ")}</span></>
            : <strong>All changes saved</strong>}
        </span>
        <button type="button" className="veil-btn veil-btn-pri" onClick={handleSave} disabled={!dirty || saving}>{saving ? "Saving…" : "Save"}</button>
      </div>
    </section>
  );
}

function Tile({ selected, label, tier, onClick, children }) {
  return (
    <button type="button" className={selected ? "veil-tile is-on" : "veil-tile"} aria-pressed={selected} onClick={onClick}
      title={tier ? `${label} · ${TIER_LABELS[tier]}` : undefined}>
      {selected && (
        <span className="veil-check" aria-hidden="true">
          <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12l5 5L20 7" /></svg>
        </span>
      )}
      {children}
      <span className="veil-tile-label">{label}</span>
    </button>
  );
}

// Lets the user wear or remove the premium items they own
function PremiumPicker({ avatar, ownedItems, onWear }) {
  if (ownedItems === null) return <p className="veil-empty">Loading your items…</p>;
  if (ownedItems.length === 0) {
    return (
      <div className="veil-empty-box">
        <p>You don't own any premium items yet. Earn Sakesnake Coins with your daily Ritzz and unlock auras, frames, glowing eyes and full sets.</p>
        <Link to="/coins/shop" className="veil-btn veil-btn-pri">Visit the shop</Link>
      </div>
    );
  }

  return (
    <>
      {PREMIUM_SLOTS.map((slot) => {
        const items = ownedItems.filter((i) => i.slot === slot.id);
        if (!items.length) return null;
        const wearingOne = items.some((i) => avatar[slot.id] === i.value);
        return (
          <div key={slot.id} className="veil-group">
            <div className="veil-group-head"><span className="veil-label">{slot.label}</span></div>
            <div className="veil-tiles">
              <Tile selected={!wearingOne} label={slot.id === "eyes" ? "Regular" : "None"}
                onClick={() => { if (wearingOne) onWear(slot.id, avatar[slot.id]); }}>
                <Avatar avatar={{ ...avatar, [slot.id]: NONE_VALUE[slot.id] }} size={64} title="Without" />
              </Tile>
              {items.map((item) => (
                <Tile key={item.id} selected={avatar[slot.id] === item.value} label={item.name} tier={item.tier}
                  onClick={() => onWear(slot.id, item.value)}>
                  <Avatar avatar={{ ...avatar, [slot.id]: item.value }} size={64} title={`${item.name} preview`} />
                </Tile>
              ))}
            </div>
          </div>
        );
      })}
      <Link to="/coins/shop" className="veil-link">Get more in the shop</Link>
    </>
  );
}
