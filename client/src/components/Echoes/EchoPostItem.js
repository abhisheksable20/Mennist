import '../../styles/Echo.css'
import { Link } from 'react-router-dom';
import { convertTimestampToReadable } from '../../dataProcessing/dataProcessing';
import { echoStatus } from '../../utils/echoStatus';
import { ChevronRightIcon } from '../icons';

function EchoPostItem({ echo: { id, timestamp, echo, status, matchCount } }) {
    const { tone, label, hint } = echoStatus(status, matchCount);

    return (
        <div className="col-12 col-md-6 col-lg-4">
            <Link className="card post-card echo-card h-100" to={`/echoes/${id}`}>
                <div className="card-body d-flex flex-column">
                    <div className="d-flex justify-content-between align-items-center mb-2">
                        <span className={`echo-status ${tone}`}>{label}</span>
                        <small className="post-meta">{convertTimestampToReadable(timestamp)}</small>
                    </div>

                    <p className="card-text post-excerpt echo-excerpt">{echo}</p>

                    <div className="post-footer mt-auto">
                        {hint}
                        <ChevronRightIcon size={16} className="ms-auto" />
                    </div>
                </div>
            </Link>
        </div>
    )
}

export default EchoPostItem
