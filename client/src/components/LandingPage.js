import '../styles/LandingPage.css'
import logo from '../assets/Mennist_Logo_SVG.svg'
import emotionalSVG from '../assets/emotional_svg.svg'
import relatableSVG from '../assets/relatable_svg.svg'
import sadSVG from '../assets/sad_svg.svg'
import wholesomeSVG from '../assets/wholesome_svg.svg'
import { Link } from 'react-router-dom'
import { useEffect } from 'react'
import { db } from '../internalDatabase/db'
import { deleteUserInternalData } from '../internalDatabase/UserData'
import { fetchKeyStatus } from './Recovery/recoveryApi'
import useSetupUser from './useSetupUser'
import Avatar from './Avatar/Avatar'
import { HAIR_COLORS } from './Avatar/avatarOptions'
import { ChevronRightIcon, KeyIcon, LockIcon, ShieldCheckIcon, TrashIcon } from './icons'

// Twenty different Veils, mixed from the free options
const STYLES = ["feminine", "masculine", "neutral"];
const HAIR = ["10", "04", "03", "08", "01", "06", "09", "05", "02", "07"];
const MOUTHS = [1, 2, 4, 1, 3, 4];
const EXTRAS = [0, 1, 0, 3, 2, 0, 0, 4, 5, 0];
const BEARDS = [2, 0, 3, 1];
const VEILS = Array.from({ length: 20 }, (_, i) => ({
  style: STYLES[i % 3],
  skin: `skin-0${1 + ((i * 3 + 1) % 5)}`,
  hair: `hair-${HAIR[i % 10]}`,
  hairColor: HAIR_COLORS[(i * 5 + Math.floor(i / 7)) % 7].color,
  eyes: `eyes-0${1 + ((i * 3) % 4)}`,
  nose: `nose-0${1 + (i % 3)}`,
  mouth: `mouth-0${MOUTHS[i % 6]}`,
  accessories: `accessory-0${EXTRAS[i % 10]}`,
  facialHair: `beard-0${i % 3 === 1 ? BEARDS[i % 4] : 0}`,
}));
const WRITER = 7; // the Veil whose post is open on the first screen
VEILS[WRITER] = { hair: "hair-03", eyes: "eyes-03", mouth: "mouth-02" };

// Written for this page: real posts are only shown to signed-in people or by link (see the Privacy Policy)
const EXAMPLES = [
  ["Career", "#818CF8", 1, "Everyone thinks I got promoted", "I got laid off. I leave at 9 with my laptop bag and sit in a café till 6."],
  ["Confession", "#D97777", 12, "My roommate thinks the cat is a stray", "I bought him. I paid 4000 rupees and pretended he followed me home."],
  ["Love", "#E87991", 8, "I know her coffee order by heart", "We've never spoken. I just stand behind her in the queue every Tuesday."],
];

const PRIVACY = [
  [ShieldCheckIcon, "No name, email or phone number", "We don't ask for them, so they are never linked to what you post."],
  [KeyIcon, "A recovery key only you hold", "It brings your account back on a new device. It's optional."],
  [TrashIcon, "Delete everything, any time", "One button removes your account, posts and Echoes."],
];

const Face = ({ n }) => <span className="lp-face" aria-hidden="true"><Avatar avatar={VEILS[n]} size="100%" title="" /></span>;

const Chip = ({ icon, on, children }) => (
  <span className={`lp-chip ${on ? "is-on" : ""}`}><img src={icon} alt="" width="18" height="18" />{children}</span>
);

const Post = ({ veil, category, color, title, text, tag, children }) => (
  <article className="lp-card">
    <div className="lp-card-top">
      <Face n={veil} /><b>Anonymous</b>{tag && <small>{tag}</small>}
      <span className="post-category" style={{ color }}>{category}</span>
    </div>
    <h3>{title}</h3>
    <p>{text}</p>
    {children}
  </article>
);

function LandingPage(props) {
  const { setupUser, busy } = useSetupUser(props.alert);

  useEffect(() => {
    document.title = "Mennist - Anonymous Chats & Posts";
  }, [])

  // This browser's account may have been recovered on another device. If so,
  // its key here was replaced: remove the local copy (keys, chats, settings).
  useEffect(() => {
    let cancelled = false;
    const checkKey = async () => {
      try {
        const keys = await db.keys.get("user-keypair");
        if (!keys?.publicKey) return;
        if ((await fetchKeyStatus(keys.publicKey)) !== "replaced" || cancelled) return;
        await deleteUserInternalData(true);
        props.alert("Your account was moved to another device with a recovery key. Its data on this browser was removed.", "alert");
      } catch (keyCheckErr) {
        // Offline or server busy: try again next visit
      }
    };
    checkKey();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const startButton = (
    <button type="button" className="lp-btn" onClick={setupUser} disabled={busy}>
      {busy ? "One moment…" : <>Get started<ChevronRightIcon size={20} /></>}
    </button>
  );

  return (
    <div className="landing-page">
      <header className="lp-wrap lp-header">
        <img src={logo} alt="" width="32" height="32" />
        <span className="lp-brand">Mennist<span className="beta-badge">BETA</span></span>
        {startButton}
      </header>

      <main>
        <section className="lp-wrap lp-hero">
          <div className="lp-intro">
            <h1>Thoughts deserve<br />freedom.</h1>
            <p>Say the thing you can't say anywhere else. No name, no email, no phone number. People only see your pixel face.</p>
            <div className="lp-actions">
              {startButton}
              {/* Coming back on a new device */}
              <Link to="/recover" className="lp-btn lp-btn-quiet"><KeyIcon size={20} />I have a recovery key</Link>
            </div>
            <small>
              By continuing, you agree to our <Link to="/terms-and-conditions">Terms</Link> and
              acknowledge our <Link to="/privacy-policy">Privacy Policy</Link>.
            </small>
          </div>

          <div className="lp-picture">
            <div className="lp-wall" aria-hidden="true">
              {VEILS.map((veil, i) => (
                <span key={i} className={i === WRITER ? "is-writer" : undefined}><Avatar avatar={veil} size="100%" title="" /></span>
              ))}
            </div>
            <Post veil={WRITER} category="Family" color="#C49A6C" tag="Example" title="I still set two cups of chai every morning"
              text="It's been eight months since he passed. My mother saw it once and didn't say anything.">
              <div className="lp-chips"><Chip icon={emotionalSVG} on>Emotional</Chip><Chip icon={relatableSVG}>Relatable</Chip></div>
            </Post>
          </div>
        </section>

        <section className="lp-band">
          <div className="lp-wrap">
            <h2>One thought. <span>Three ways to be heard.</span></h2>
            <p className="lp-sub">Post it, find someone who feels the same, or talk about it in private.</p>
            <div className="lp-three">
              <div className="lp-card lp-feature">
                <div className="lp-preview">
                  <div className="lp-say"><Face n={1} />I told my parents I love this job. I&nbsp;don't.</div>
                  <div className="lp-chips">
                    <Chip icon={relatableSVG} on>Relatable</Chip><Chip icon={sadSVG}>Sad</Chip><Chip icon={wholesomeSVG}>Wholesome</Chip>
                  </div>
                </div>
                <h3>Share a Vibe</h3>
                <p>Post a thought or a secret. People react and reply, all of them anonymous.</p>
              </div>
              <div className="lp-card lp-feature">
                <div className="lp-preview">
                  <div className="lp-say"><Face n={3} />I keep dreaming about a station with no trains.</div>
                  <div className="lp-match">92% match</div>
                  <div className="lp-say"><Face n={13} />There's a station in my dreams too.</div>
                </div>
                <h3>Find your Echo</h3>
                <p>Write a dream or a feeling, and find someone who had almost the same one.</p>
              </div>
              <div className="lp-card lp-feature">
                <div className="lp-preview">
                  <span className="lp-bubble">I read yours twice. Same here.</span>
                  <span className="lp-bubble is-mine">I didn't think anyone would get it.</span>
                  <span className="lp-lock"><LockIcon size={16} />End-to-end encrypted</span>
                </div>
                <h3>Talk privately</h3>
                <p>Take it to a chat. Only the two of you can read the messages.</p>
              </div>
            </div>
          </div>
        </section>

        <section className="lp-band">
          <div className="lp-wrap">
            <h2>The kind of thing people share here</h2>
            <p className="lp-sub">Examples only, not real posts.</p>
            <div className="lp-three">
              {EXAMPLES.map(([category, color, veil, title, text]) => (
                <Post key={title} {...{ category, color, veil, title, text }} />
              ))}
            </div>
          </div>
        </section>

        <section className="lp-band">
          <div className="lp-wrap">
            <h2>We can't leak what we never ask for</h2>
            <p className="lp-sub">Signing up takes one tap. There is no form to fill in.</p>
            <ul className="lp-three lp-privacy">
              {PRIVACY.map(([Icon, title, text]) => (
                <li key={title}><span className="lp-privacy-icon"><Icon size={24} /></span><h3>{title}</h3><p>{text}</p></li>
              ))}
            </ul>
          </div>
        </section>

        <section className="lp-wrap lp-end">
          <div className="lp-row">{[0, 5, 3, 7, 6, 14, 8].map((n) => <Face key={n} n={n} />)}</div>
          <h2>Say it without being seen</h2>
          <p className="lp-sub">You need to be at least 13 to use Mennist.</p>
          {startButton}
        </section>
      </main>

      <footer className="lp-footer">
        <div className="lp-wrap">
          <span>© {new Date().getFullYear()} Mennist</span>
          <Link to="/privacy-policy">Privacy policy</Link>
          <Link to="/terms-and-conditions">Terms and conditions</Link>
          <a href="mailto:vibetalks@mennist.com">vibetalks@mennist.com</a>
        </div>
      </footer>
    </div>
  )
}

export default LandingPage
