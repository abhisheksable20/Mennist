import { useNavigate } from "react-router-dom";

// Back to the page before, or to `fallback` when this one was opened straight from a link
export default function useGoBack(fallback) {
  const navigate = useNavigate();
  return () => (window.history.state?.idx > 0 ? navigate(-1) : navigate(fallback, { replace: true }));
}
