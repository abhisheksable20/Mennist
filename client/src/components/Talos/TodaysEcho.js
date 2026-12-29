import { useContext } from "react";
import { useNavigate } from "react-router-dom";
import PostContext from "../../context/posts/postContext";
import { EchoIcon } from "../icons";
import TalosBy from "./TalosBy";

// A character starts the topic on the Echoes page. Matches are always real members.
export default function TodaysEcho({ echo }) {
  const { setContentType } = useContext(PostContext);
  const navigate = useNavigate();

  const share = () => {
    setContentType(1);
    navigate("/submit-secret");
  };

  return (
    <section className="talos-echo" aria-labelledby="todays-echo">
      <h2 id="todays-echo">Today's Echo</h2>
      <p>{echo.text}</p>
      <TalosBy who={echo.who} />
      <small>Had one like this? Tell yours, and we'll look for a member who had it too.</small>
      <button type="button" className="talos-btn is-main" onClick={share}><EchoIcon size={18} />Share my Echo</button>
    </section>
  );
}
