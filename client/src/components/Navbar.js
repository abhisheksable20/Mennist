import AppNav from './AppNav'
import useGoBack from './utils/useGoBack'
import NotificationCenter from './utils/NotificationCenter';
import NavCoins from './Coins/NavCoins';
import MenuCoinsCard from './Coins/MenuCoinsCard';
import CoinsContext from '../context/coins/CoinsContext';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { useState, useEffect, useContext } from 'react';
import { db } from '../internalDatabase/db';
import { ChevronLeftIcon, LockIcon } from "./icons";

function Navbar() {
    const navigate = useNavigate();
    const location = useLocation();
    const goBack = useGoBack('/');

    const [moreOpen, setMoreOpen] = useState(false);
    // Visitors without an account in this browser get no post or notification buttons
    const [hasAccount, setHasAccount] = useState(false);
    const coins = useContext(CoinsContext);
    const coinsWaiting = coins && coins.wallet ? coins.wallet.transfers.incoming.length : 0;

    const isMinimalPage = ["/terms-and-conditions", "/privacy-policy"].includes(location.pathname);

    useEffect(() => {
        setMoreOpen(false);
        // location.key also changes when someone joins without leaving the page
        db.keys.get("user-keypair").then((k) => setHasAccount(!!k?.chatId)).catch(() => {});
    }, [location.key]);

    const isSubmitPage = location.pathname === '/submit-secret';

    const navigateToHome = () => {
        navigate("/")
    }

    return (
        <nav className="navbar">
            <div className="container-fluid">

                {hasAccount && location.pathname.startsWith('/post/') && (
                    <button type="button" className="back-btn" aria-label="Back" onClick={goBack}>
                        <ChevronLeftIcon size={24} />
                    </button>
                )}

                <span
                    className="navbar-brand navbar-title mb-0 h1 px-2 py-3"
                    onClick={navigateToHome}
                >
                    Mennist{""}
                    <span className="beta-badge">BETA</span>
                </span>

                {!isMinimalPage && hasAccount && <AppNav />}

                {!isMinimalPage && hasAccount && (
                    <div className="navbar-actions">

                        <NavCoins />

                        <NotificationCenter />

                        <div className={`navbar-more-menu ${moreOpen ? 'is-open' : ''}`}>
                            <button
                                type="button"
                                className="navbar-more-toggle"
                                aria-label={coinsWaiting ? "More options, coins waiting for you" : "More options"}
                                aria-expanded={moreOpen}
                                onClick={() => setMoreOpen(prev => !prev)}
                            >
                                &#8942;
                                {coinsWaiting > 0 && <span className="navbar-more-dot" aria-hidden="true" />}
                            </button>

                            <div className="navbar-more-content">
                                <div className="mobile-coins-menu">
                                    <MenuCoinsCard />
                                </div>
                                {!isSubmitPage && (
                                    <Link to="/submit-secret" className="btn submit-button navbar-new-post">+ Post</Link>
                                )}

                                <Link to="/veil?tab=privacy" className="navbar-privacy-link" onClick={() => setMoreOpen(false)}>
                                    <span className="navbar-privacy-icon" aria-hidden="true">
                                        <LockIcon />
                                    </span>
                                    <span className="navbar-privacy-copy">
                                        <strong>Privacy</strong>
                                        <small>Chats, read receipts, blocked users</small>
                                    </span>
                                </Link>
                            </div>
                        </div>

                    </div>
                )}

            </div>
        </nav>
    )
}

export default Navbar
