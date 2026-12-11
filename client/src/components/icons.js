// Mennist's own icons (src/assets), as components that take the text colour (see .ui-icon in App.css)
import { ReactComponent as Alert } from "../assets/alert_svg.svg";
import { ReactComponent as Bell } from "../assets/notification_svg.svg";
import { ReactComponent as Chat } from "../assets/chat_round-svg.svg";
import { ReactComponent as Echo } from "../assets/echo_svg.svg";
import { ReactComponent as Heart } from "../assets/vibe_heart_full.svg";
import { ReactComponent as Report } from "../assets/report_svg.svg";
import { ReactComponent as RightArrow } from "../assets/right_arrow_svg.svg";
import { ReactComponent as Send } from "../assets/send_svg.svg";
import { ReactComponent as Share } from "../assets/share_svg.svg";
import { ReactComponent as Trash } from "../assets/delete_svg_icon.svg";
import { ReactComponent as Veil } from "../assets/anonymous_svg_icon.svg";

const make = (Svg) => function Icon({ size = 18, className = "", ...rest }) {
  return <Svg className={`ui-icon ${className}`.trim()} width={size} height={size} aria-hidden="true" focusable="false" {...rest} />;
};

export const AlertIcon = make(Alert);
export const BellIcon = make(Bell);
export const ChatIcon = make(Chat);
export const EchoIcon = make(Echo);
export const HeartIcon = make(Heart);
export const ReportIcon = make(Report);
export const ArrowRightIcon = make(RightArrow);
export const SendIcon = make(Send);
export const ShareIcon = make(Share);
export const TrashIcon = make(Trash);
export const VeilIcon = make(Veil);
