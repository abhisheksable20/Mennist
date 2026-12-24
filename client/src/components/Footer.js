import { Link, useLocation } from "react-router-dom";
import logo from "../assets/Mennist_Logo_SVG.svg";
import { LockIcon, ShieldCheckIcon, ChevronLeftIcon } from "./icons";
import "../styles/Footer.css";

const CONTACT = "vibetalks@mennist.com";

const COLUMNS = [
  ["Explore", [["Echoes", "/echoes"], ["Share a Vibe", "/submit-secret"], ["Invite friends", "/coins/invite"]]],
  ["Your space", [["Your Veil", "/veil"], ["My chats", "/my-chats"], ["Coins and Ritzz", "/coins"], ["Shop", "/coins/shop"]]],
  ["Help and legal", [["Recover your account", "/recover"], ["Contact us", `mailto:${CONTACT}`], ["Privacy policy", "/privacy-policy"], ["Terms and conditions", "/terms-and-conditions"]]],
];

// Mask from assets/anonymous__submit_svg.svg, inlined so it can follow the text colour
const MaskIcon = () => (
  <svg width="22" height="22" viewBox="0 0 512 512" fill="currentColor" aria-hidden="true" focusable="false">
    <path d="M497.6 134s-30.4 30.4-96.4 30.4c-49.9 0-107.2 5-145.2 55.9-38.1-50.9-95.3-55.9-145.2-55.9C44.8 164.4 14.4 134 14.4 134s-39.6 83.7 12.7 170.3c41.1 68 121.8 83.7 175 68.2 26.4-7.7 47.7-27.4 53.9-33.6 6.2 6.2 27.6 25.9 53.9 33.6 53.3 15.5 133.9-.2 175-68.2 52.3-86.6 12.7-170.3 12.7-170.3zM142.2 292.1c-30.3-6.8-48.5-30.7-45.6-46.2 2.3-12.4 48.8-15.2 69-7.6 20.2 7.6 36.4 18.1 36.6 30 .2 11.8-29.7 30.5-60 23.8zm227.6 0c-30.3 6.7-60.2-12-60-23.8.2-11.9 16.4-22.4 36.6-30s66.7-4.8 69 7.6c2.9 15.5-15.3 39.4-45.6 46.2z" />
  </svg>
);

const toTop = () => window.scrollTo({ top: 0, behavior: "smooth" });

function Footer({ withBar }) {
  const { pathname } = useLocation();
  // A link to the page you are already on changes nothing, so go to its top
  const topIfHere = (to) => (to === pathname ? toTop : undefined);

  return (
    <footer className={`site-footer${withBar ? " site-footer--bar" : ""}`}>
      <div className="site-footer-inner">
        <div className="site-footer-brand">
          <Link to="/" className="site-footer-logo" onClick={topIfHere("/")}>
            <img src={logo} alt="" width="32" height="32" />
            <span>Mennist</span>
          </Link>
          <p className="site-footer-tagline">
            Share what you can't say anywhere else, find people who feel the same, and talk privately.
          </p>
          <ul className="site-footer-trust">
            <li><ShieldCheckIcon size={16} />No name, email or phone number needed</li>
            <li><LockIcon size={16} />Private, encrypted chats</li>
          </ul>
          <Link to="/submit-secret" className="site-footer-cta" onClick={topIfHere("/submit-secret")}><MaskIcon />Share a Vibe</Link>
        </div>

        <nav className="site-footer-links" aria-label="Footer">
          {COLUMNS.map(([title, links]) => (
            <div key={title} className="site-footer-col">
              <h2>{title}</h2>
              {links.map(([label, to]) =>
                to.startsWith("mailto:")
                  ? <a key={label} href={to}>{label}</a>
                  : <Link key={label} to={to} onClick={topIfHere(to)}>{label}</Link>
              )}
            </div>
          ))}
        </nav>
      </div>

      <div className="site-footer-bottom">
        <span>© {new Date().getFullYear()} Mennist. All rights reserved.</span>
        <a href={`mailto:${CONTACT}`} className="site-footer-mail">{CONTACT}</a>
        <button type="button" className="site-footer-top" onClick={toTop} aria-label="Back to top">
          <ChevronLeftIcon size={16} /><span>Back to top</span>
        </button>
      </div>
    </footer>
  );
}

export default Footer;
