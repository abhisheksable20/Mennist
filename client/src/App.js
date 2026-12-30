import './App.css';
import './styles/Coins.css';
import Navbar from './components/Navbar';
import Footer from './components/Footer';
import PostState from './context/posts/PostState';
import { Routes, Route, Outlet, matchPath, useLocation } from "react-router-dom";
import ToastComponent from './components/ToastComponent';
import { lazy, memo, Suspense, useCallback, useDeferredValue, useEffect, useRef, useState } from 'react';
import ChatsState from './context/chats/ChatsState';
import EchoState from './context/posts/EchoState';
import PathContext from './context/pathContext';
import Splash from './components/utils/Splash';
import ScrollToTop from './components/utils/ScrollToTop';
import ErrorBoundary from './components/utils/ErrorBoundary';
import CoinsState from './context/coins/CoinsState';
import StreakRewardModal from './components/Coins/StreakRewardModal';
import IncomingCoinsAlert from './components/Coins/IncomingCoinsAlert';
import InviteRewardModal from './components/Coins/InviteRewardModal';


// Each page's code is its own file, loaded the first time it's needed
const page = (load) => Object.assign(lazy(load), { load });

const PAGES = [
  ['/', page(() => import('./components/Home'))],
  ['/terms-and-conditions', page(() => import('./components/TermsAndConditions'))],
  ['/privacy-policy', page(() => import('./components/PrivacyPolicy'))],
  ['/submit-secret', page(() => import('./components/SubmitSecret'))],
  ['/post/:id', page(() => import('./components/PostContent'))],
  ['/my-chats', page(() => import('./components/ChatsPage'))],
  ['/user-chat/:chatId', page(() => import('./components/ConversationPage'))],
  ['/blocked-users', page(() => import('./components/BlockedUsersPage'))],
  ['/echoes', page(() => import('./components/Echoes/EchoesComponent'))],
  ['/echoes/:id', page(() => import('./components/Echoes/EchoContent'))],
  ['/veil', page(() => import('./components/Avatar/VeilProfile'))],
  ['/talos', page(() => import('./components/Talos/TalosApproval'))],
  ['/talos/:who', page(() => import('./components/Talos/TalosPage'))],
  ['/coins', page(() => import('./components/Coins/WalletPage'))],
  ['/coins/shop', page(() => import('./components/Coins/ShopPage'))],
  ['/coins/invite', page(() => import('./components/Coins/InvitePage'))],
  ['/ritzz/share', page(() => import('./components/Coins/ShareRitzzPage'))],
  ['/i/:code', page(() => import('./components/Coins/InviteWelcomePage'))],
];
// Without the navbar and footer
const BARE_PAGES = [
  ['/setup-user', page(() => import('./components/LandingPage'))],
  ['/recover', page(() => import('./components/Recovery/RecoverPage'))],
  ['*', page(() => import('./components/utils/PageNotFound'))],
];

// A finger or mouse on a link (or a post card) starts loading that page's code, so it's often there by the tap
const loadEarly = ({ target }) => {
  const hit = target.closest?.('a[href^="/"], .post-card');
  const link = hit?.matches('a') ? hit : hit?.querySelector('a');
  if (!link) return;
  const [, Page] = PAGES.concat(BARE_PAGES).find(([path]) => matchPath(path, link.pathname));
  Page.load().catch(() => {}); // the page itself reports it, if it's opened
};

function Layout() {
  const location = useLocation();
  // A crash inside a page keeps the navbar, so people can still leave the page
  return (
    <>
      <Navbar />
      <ErrorBoundary resetKey={location.pathname}>
        <Outlet />
      </ErrorBoundary>
      {/* A conversation fills the screen, so it has no footer */}
      {!location.pathname.startsWith('/user-chat/') && <Footer />}
    </>
  );
}

const routes = (pages, alert) => pages.map(([path, Page]) => <Route key={path} path={path} element={<Page alert={alert} />} />);

const PageRoutes = memo(({ location, alert }) => (
  <Routes location={location}>
    {routes(BARE_PAGES, alert)}
    <Route element={<Layout />}>{routes(PAGES, alert)}</Route>
  </Routes>
));

// While the next page's code loads, the old page stays on screen with a loading bar above it
function Pages({ alert }) {
  const location = useLocation();
  const shown = useDeferredValue(location);

  useEffect(() => {
    document.addEventListener('pointerover', loadEarly);
    return () => document.removeEventListener('pointerover', loadEarly);
  }, []);

  return (
    <PathContext.Provider value={location.pathname}>
      {location.pathname !== shown.pathname && <div className="page-bar" role="progressbar" aria-label="Loading page" />}
      <ErrorBoundary resetKey={shown.pathname}>
        <Suspense fallback={<Splash />}>
          <ScrollToTop pathname={shown.pathname} />
          <PageRoutes location={shown} alert={alert} />
        </Suspense>
      </ErrorBoundary>
    </PathContext.Provider>
  );
}

function App() {
  const [alerts, setAlerts] = useState([]);
  const toastRef = useRef(null);

  const showAlert = useCallback((msg, type) => {
    const id = Date.now();
    setAlerts((prev) => [...prev, { id, msg, type }]);

    // auto remove after 3 sec
    setTimeout(() => setAlerts((prev) => prev.filter((alert) => alert.id !== id)), 3000);
  }, []);

  useEffect(() => {
    if (alerts && toastRef.current) {
      // Bootstrap comes from the CDN script in index.html. Importing the npm copy too
      // ran two Bootstraps at once, so every modal got two backdrops.
      const BSToast = window.bootstrap?.Toast;
      if (BSToast) BSToast.getOrCreateInstance(toastRef.current).show();
    }
  }, [alerts]);

  return (
    <CoinsState>
    <PostState>
      <EchoState>
        <ChatsState>
          <div className="position-fixed end-0 p-3" style={{ zIndex: 99999, bottom: "var(--bottom-bar)" }}>
            {
              alerts.map((alert) => {
                return <ToastComponent key={alert.id} toastRef={toastRef} alert={alert} />
              })
            }
          </div>
          <Pages alert={showAlert} />
          <StreakRewardModal />
          <InviteRewardModal />
          <IncomingCoinsAlert alert={showAlert} />
        </ChatsState>
      </EchoState>
    </PostState>
    </CoinsState>
  );
}

export default App;
