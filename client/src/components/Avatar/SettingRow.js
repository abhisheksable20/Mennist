// One row of a Veil settings list; children is its switch or buttons
export default function SettingRow({ tone = "plain", icon, title, pill, desc, children }) {
    return (
        <div className="veil-row">
            <span className={`veil-row-icon is-${tone}`} aria-hidden="true">{icon}</span>
            <div className="veil-row-body">
                <h3 className="veil-row-title">{title}{pill}</h3>
                <p className="veil-row-desc">{desc}</p>
            </div>
            {children}
        </div>
    );
}
