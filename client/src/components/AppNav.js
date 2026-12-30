import { useContext } from "react";
import { Link, useLocation } from "react-router-dom";
import PathContext from "../context/pathContext";
import { AddIcon, ChatIcon, EchoIcon, HomeIcon, VeilIcon } from "./icons";
import "../styles/AppNav.css";

const LINKS = [
  ["Home", "/", HomeIcon, /^\/$/],
  ["Echoes", "/echoes", EchoIcon, /^\/echoes/],
  ["Post", "/submit-secret", AddIcon, /^\/submit-secret/],
  ["Chats", "/my-chats", ChatIcon, /^\/(my-chats|user-chat)/],
  ["Veil", "/veil", VeilIcon, /^\/veil/],
];
// These have their own buttons at the bottom of a phone
const OWN_BAR = /^\/(post|user-chat)\//;

// The main menu: links in the header on desktop, a bar at the bottom on phones (AppNav.css)
export default function AppNav() {
  const { pathname } = useLocation();
  const tapped = useContext(PathContext); // its tab lights up right away
  return (
    <div className={`app-nav ${OWN_BAR.test(pathname) ? "is-header-only" : ""}`}>
      {LINKS.map(([label, to, Icon, here]) => (
        <Link key={to} to={to} className={label === "Post" ? "app-nav-post" : undefined}
          aria-current={here.test(tapped) ? "page" : undefined}
          onClick={to === pathname ? () => window.scrollTo({ top: 0, behavior: "smooth" }) : undefined}>
          <span className="app-nav-icon"><Icon size={24} /></span>
          {label}
        </Link>
      ))}
    </div>
  );
}
