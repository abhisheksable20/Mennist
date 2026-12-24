import { Link, useLocation } from "react-router-dom";
import logo from "../assets/Mennist_Logo_SVG.svg";
import { LockIcon, ShieldCheckIcon, ChevronLeftIcon, VeilIcon } from "./icons";
import "../styles/Footer.css";

const CONTACT = "vibetalks@mennist.com";

const COLUMNS = [
  ["Explore", [["Echoes", "/echoes"], ["Share a Vibe", "/submit-secret"], ["Invite friends", "/coins/invite"]]],
  ["Your space", [["Your Veil", "/veil"], ["My chats", "/my-chats"], ["Coins and Ritzz", "/coins"], ["Shop", "/coins/shop"]]],
  ["Help and legal", [["Recover your account", "/recover"], ["Contact us", `mailto:${CONTACT}`], ["Privacy policy", "/privacy-policy"], ["Terms and conditions", "/terms-and-conditions"]]],
];

const toTop = () => window.scrollTo({ top: 0, behavior: "smooth" });

function Footer() {
  const { pathname } = useLocation();
  // A link to the page you are already on changes nothing, so go to its top
  const topIfHere = (to) => (to === pathname ? toTop : undefined);

  return (
    <footer className="site-footer">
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
          <Link to="/submit-secret" className="site-footer-cta" onClick={topIfHere("/submit-secret")}><VeilIcon size={22} />Share a Vibe</Link>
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
