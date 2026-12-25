import '../styles/LandingPage.css'
import '../styles/Recovery.css'
import creatAccSVG from "../assets/right_arrow_svg.svg"
import { Link } from 'react-router-dom'
import { useEffect } from 'react'
import { db } from '../internalDatabase/db'
import { deleteUserInternalData } from '../internalDatabase/UserData'
import { fetchKeyStatus } from './Recovery/recoveryApi'
import useSetupUser from './useSetupUser'
import { KeyIcon } from "./icons";

// Written for this page: real posts are only shown to signed-in people or by link (see the Privacy Policy)
const EXAMPLES = [
  ["Family", "#C49A6C", "I still set two cups of chai every morning", "It's been eight months since he passed. My mother saw it once and didn't say anything. She just drank the second one."],
  ["Career", "#818CF8", "Everyone thinks I got promoted", "I got laid off. I leave at 9 with my laptop bag and sit in a café till 6."],
  ["Confession", "#D97777", "My roommate thinks the cat is a stray", "I bought him. I paid 4000 rupees and pretended he followed me home."],
];

function LandingPage(props) {
  const { setupUser, busy: btnDisabled } = useSetupUser(props.alert);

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

  return (
    <div className='landing-page d-flex justify-content-center'>
      <div className='text-center'>
        {/* Logo */}
        <h1 className='logo mb-4'>MENNIST</h1>

        {/* Custom Badge */}
        <div className="badge-custom mb-4">
          <span className="dot"></span>
          {" "}
          Share anonymously
        </div>

        {/* Heading Hero Title */}
        <h1 className='hero-title fw-bold'>
          Thoughts deserve
          <br />
          <span>freedom</span>.
        </h1>

        {/* Subtitle */}
        <p className="hero-subtitle mx-auto mt-4">
          Share your thoughts, stories and ideas with the world — no
          account, no name, no trace.
        </p>

        {/* Create account button */}
        <div className="landing-actions">
          <button className="btn create-acc justify-content-center gap-2 mt-4" onClick={setupUser} disabled={btnDisabled}>
            Get Started
            {" "}
            <img src={creatAccSVG} alt="submitButton" width="28px" height="28px" />
          </button>

          {/* Coming back on a new device */}
          <Link to="/recover" className="recover-link-btn">
            <KeyIcon style={{ color: "#22C55E" }} />
            I have a recovery key
          </Link>
        </div>

        <p className="mt-3 px-2">
          By clicking <strong>Get Started</strong>, you agree to our{" "}
          <Link className='terms-link' to="/terms-and-conditions">Terms & Conditions</Link>
          {" "}and acknowledge our{" "}
          <Link className="terms-link" to="/privacy-policy">Privacy Policy</Link>.
        </p>

        {/* Bottom text */}
        <div className="bottom-text mt-4 mb-5">
          <span>No account required · Completely anonymous</span>
        </div>

        <section className="landing-examples" aria-labelledby="examples-title">
          <h2 id="examples-title">The kind of thing people share here</h2>
          <p>Examples only, not real posts.</p>
          <div className="landing-examples-grid">
            {EXAMPLES.map(([category, color, title, text]) => (
              <article key={title} className="landing-example">
                <span className="post-category" style={{ color }}>{category}</span>
                <h3>{title}</h3>
                <p>{text}</p>
              </article>
            ))}
          </div>
        </section>
      </div>
    </div>
  )
}

export default LandingPage
