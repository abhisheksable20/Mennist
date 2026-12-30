// The logo while the app itself loads. public/index.html shows the same one (and has its style) before any code runs.
export default function Splash() {
  return <div className="splash" role="status" aria-label="Loading Mennist"><img src={`${process.env.PUBLIC_URL}/Mennist_Logo_SVG.svg`} alt="" /></div>;
}
