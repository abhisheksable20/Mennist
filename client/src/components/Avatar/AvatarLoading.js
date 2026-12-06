import "../../styles/Veil.css"

const SIX = [0, 1, 2, 3, 4, 5];

// Placeholder in the shape of the Veil editor while the avatar loads
function AvatarLoading() {
    return (
        <section className="veil-editor" role="status" aria-label="Loading your Veil">
            <header className="veil-head">
                <div className="veil-head-text">
                    <div className="veil-skel" style={{ width: 120, height: 28 }} />
                    <div className="veil-skel" style={{ width: 260, maxWidth: "100%", height: 14 }} />
                </div>
            </header>
            <div className="veil-panel veil-work">
                <aside className="veil-preview">
                    <div className="veil-stage"><div className="veil-skel" style={{ width: 120, height: 120 }} /></div>
                </aside>
                <div className="veil-cats">
                    {SIX.map((i) => <div key={i} className="veil-skel veil-skel-cat" />)}
                </div>
                <div className="veil-main">
                    <div className="veil-skel" style={{ width: 90, height: 18 }} />
                    <div className="veil-tiles">
                        {SIX.map((i) => <div key={i} className="veil-tile"><div className="veil-skel" style={{ width: 56, height: 56 }} /></div>)}
                    </div>
                </div>
            </div>
            <span className="veil-sr">Preparing your pixel identity…</span>
        </section>
    )
}

export default AvatarLoading
