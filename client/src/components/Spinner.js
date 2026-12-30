// Under a list, while more of it loads
export default function Spinner() {
    return (
        <div className="d-flex justify-content-center m-3">
            <div className="spinner-border custom-spinner" role="status">
                <span className="visually-hidden">Loading...</span>
            </div>
        </div>
    )
}
