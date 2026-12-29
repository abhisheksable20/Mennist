import { Link } from "react-router-dom";
import Avatar from "../Avatar/Avatar";
import { TALOS } from "../../config/talos";
import "../../styles/Talos.css";

// A character's Veil and name with a line under them (the TALOS tag unless told otherwise). Opens their page.
export default function TalosBy({ who, size = 34, className = "", children }) {
  const { name, avatar } = TALOS[who];
  return (
    <Link to={`/talos/${who}`} className={`talos-by ${className}`} onClick={(e) => e.stopPropagation()}>
      <span className="talos-veil"><Avatar avatar={avatar} size={size} title="" /></span>
      <span>
        <b>{name}</b>
        {children || <span className="talos-tag">TALOS</span>}
      </span>
    </Link>
  );
}
