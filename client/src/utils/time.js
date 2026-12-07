const TIME = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
const WEEKDAY = new Intl.DateTimeFormat(undefined, { weekday: "short" });
const DATE = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });
const FULL_DATE = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" });

export const dayStart = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

// "2:31 PM" today, then "Yesterday", "Mon" this week, "Nov 16", and with the year once it's an older year
export function shortTime(timestamp, now = new Date()) {
  if (!timestamp) return "";
  const date = new Date(+timestamp);
  const days = Math.round((dayStart(now) - dayStart(date)) / 864e5);
  if (days <= 0) return TIME.format(date);
  if (days === 1) return "Yesterday";
  if (days < 7) return WEEKDAY.format(date);
  return (date.getFullYear() === now.getFullYear() ? DATE : FULL_DATE).format(date);
}

// "now", "12m", "3h" today, then the same as shortTime
export function agoTime(timestamp, now = new Date()) {
  if (!timestamp) return "";
  const minutes = Math.floor((now - timestamp) / 6e4);
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m`;
  if (+timestamp >= dayStart(now)) return `${Math.floor(minutes / 60)}h`;
  return shortTime(timestamp, now);
}
