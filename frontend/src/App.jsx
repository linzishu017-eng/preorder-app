import ImportData from './ImportData';
import Help, {WelcomeHelp} from './Help';
import { tr, useLanguage } from "./i18n";
import { useState, useEffect, useRef, Component } from 'react';
import { Package, LayoutDashboard, Boxes, CreditCard, Tags, Store, ArrowUpRight, Bell, Settings as SettingsIcon, Search, LogOut, Menu, X } from 'lucide-react';
import { currentSession, subscribe, restoreSession, signOut } from './api';
import { ErrorBox, Button, Loading } from './ui';
import Auth from './Auth';
import Overview from './Overview';
import Reports from './Reports';
import RecordDetail from './RecordDetail';
import Wishlist from './Wishlist';
import Orders, { NewOrder } from './Orders';
import Catalog from './Catalog';
import { Inventory, Payments, Sales, Notifications, Settings, GlobalSearch } from './WorkspacePages';
const navigation = [['overview', 'Overview', LayoutDashboard], ['preorders', 'Preorders', Package], ['inventory', 'Inventory', Boxes], ['payments', 'Payments', CreditCard], ['products', 'Products', Tags], ['sellers', 'Sellers', Store], ['sales', 'Sales', ArrowUpRight], ['wishlist', 'Wishlist', Tags], ['reports', 'Reports', LayoutDashboard], ['notifications', 'Notifications', Bell], ['imports','Import records',Tags], ['help','Help',Tags]];
export class ErrorBoundary extends Component {
  state = {
    error: null
  };
  static getDerivedStateFromError(error) {
    return {
      error
    };
  }
  render() {
    return this.state.error ? <main className="padded"><ErrorBox error={new Error('This page could not be displayed. Reload the workspace to try again.')} /><Button onClick={() => location.reload()}>{tr("Reload workspace")}</Button></main> : this.props.children;
  }
}
export default function App() {
  useLanguage();
  const [session, setSession] = useState(currentSession()),
    [boot, setBoot] = useState(true),
    [error, setError] = useState(null),
    [route, setRoute] = useState(location.hash.slice(1) || 'overview'),
    [drawer, setDrawer] = useState(false),
    [creating, setCreating] = useState(false),
    [search, setSearch] = useState(''),
    [revision, setRev] = useState(0);
  const sidebar = useRef();
  useEffect(() => {
    if (!drawer) return;
    const previous = document.activeElement;
    const node = sidebar.current;
    node.querySelector('button').focus();
    const handle = e => {
      if (e.key === 'Escape') setDrawer(false);
      if (e.key === 'Tab') {
        const controls = [...node.querySelectorAll('a,button')].filter(el => el.offsetParent !== null);
        const first = controls[0],
          last = controls.at(-1);
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    node.addEventListener('keydown', handle);
    return () => {
      node.removeEventListener('keydown', handle);
      previous?.focus();
    };
  }, [drawer]);
  const owner = useRef(session?.user.id);
  useEffect(() => subscribe(s => {
    setSession(s);
    if (owner.current !== s?.user.id) {
      setDrawer(false);
      setCreating(false);
      setSearch('');
    }
    owner.current = s?.user.id;
  }), []);
  useEffect(() => {
    let alive = true;
    restoreSession().catch(e => {
      if (alive && e.status !== 401) setError(e);
    }).finally(() => {
      if (alive) setBoot(false);
    });
    return () => {
      alive = false;
    };
  }, []);
  useEffect(() => {
    const fn = () => {
      setRoute(location.hash.slice(1) || 'overview');
      setDrawer(false);
    };
    window.addEventListener('hashchange', fn);
    return () => window.removeEventListener('hashchange', fn);
  }, []);
  const go = path => {
    location.hash = path;
    setDrawer(false);
  };
  if (boot) return <div className="boot"><Loading /></div>;
  if (!session) return <>{error && <div className="startup-error"><ErrorBox error={error} retry={() => location.reload()} /></div>}<Auth /></>;
  const [page, id] = route.split('/'),
    user = session.user;
  const active = navigation.find(n => n[0] === page);
  let screen;
  const common = {
    user,
    go
  };
  if (id && ['products', 'sellers', 'inventory', 'sales'].includes(page)) screen = <RecordDetail kind={page} id={id} go={go} />;else switch (page) {
    case 'overview':
      screen = <><WelcomeHelp user={user} go={go}/><Overview {...common} onNew={() => setCreating(true)} /></>;
      break;
    case 'preorders':
      screen = <Orders {...common} id={id} onNew={() => setCreating(true)} />;
      break;
    case 'products':
    case 'sellers':
      screen = <Catalog kind={page} />;
      break;
    case 'inventory':
      screen = <Inventory {...common} />;
      break;
    case 'payments':
      screen = <Payments {...common} />;
      break;
    case 'sales':
      screen = <Sales {...common} />;
      break;
    case 'notifications':
      screen = <Notifications {...common} />;
      break;
    case 'wishlist':
      screen = <Wishlist {...common} />;
      break;
    case 'reports':
      screen = <Reports user={user} />;
      break;
    case 'imports':
      screen = <ImportData/>; break;
    case 'help':
      screen = <Help go={go}/>; break;
    case 'settings':
      screen = <Settings user={user} />;
      break;
    case 'search':
      screen = <GlobalSearch query={search} go={go} />;
      break;
    default:
      screen = <><h1>{tr("Page not found")}</h1><Button onClick={() => go('overview')}>{tr("Back to overview")}</Button></>;
  }
  return <div className="app-shell"><a className="skip-link" href="#main-content" onClick={e => {
      e.preventDefault();
      document.getElementById('main-content').focus();
    }}>{tr("Skip to content")}</a>{drawer && <button className="sidebar-backdrop" aria-label={tr("Close navigation")} onClick={() => setDrawer(false)} />}<aside ref={sidebar} role={drawer ? 'dialog' : undefined} aria-modal={drawer ? true : undefined} aria-label={tr("Workspace navigation")} className={'sidebar ' + (drawer ? 'open' : '')}><a href="#overview" className="brand" onClick={() => setDrawer(false)}><Package size={27} /><span>{tr("Preorder")}<small>{tr("Payment Tracker")}</small></span></a><button className="icon-button mobile-close" aria-label={tr("Close navigation")} onClick={() => setDrawer(false)}><X /></button><nav aria-label={tr("Main navigation")}>{navigation.map(([key, label, Icon]) => <a key={key} href={'#' + key} className={page === key ? 'nav-item active' : 'nav-item'} aria-current={page === key ? 'page' : undefined} onClick={() => setDrawer(false)}><Icon size={18} strokeWidth={1.6} />{tr(label)}</a>)}</nav><div className="sidebar-bottom"><a href="#settings" className={page === 'settings' ? 'nav-item active' : 'nav-item'}><SettingsIcon size={18} />{tr("Settings")}</a><div className="account"><span className="avatar">{user.displayName.slice(0, 1).toUpperCase()}</span><span className="grow"><strong>{user.displayName}</strong><small>{tr("Personal workspace")}</small></span><button className="icon-button" aria-label={tr("Sign out")} onClick={async () => {
            try {
              await signOut();
              go('overview');
            } catch (e) {
              setError(e);
            }
          }}><LogOut size={17} /></button></div></div></aside><div className="workspace" inert={drawer}><header className="topbar"><button className="icon-button menu-toggle" aria-label={tr("Open navigation")} onClick={() => setDrawer(true)}><Menu /></button><div className="breadcrumb">{tr("Workspace") + " "}<span>/</span><strong>{tr(active?.[1] || (page === 'settings' ? 'Settings' : 'Search'))}</strong></div><form className="global-search" onSubmit={e => {
          e.preventDefault();
          if (search.trim().length >= 2) {
            go('search');
            setRev(v => v + 1);
          }
        }}><Search size={16} /><input aria-label={tr("Search your collection")} placeholder={tr("Search your collection")} value={search} minLength={2} maxLength={100} onChange={e => setSearch(e.target.value)} /><kbd>↵</kbd></form></header><main id="main-content" tabIndex={-1} className="main" key={user.id + route + revision}><ErrorBox error={error} />{screen}</main><footer className="workspace-footer"><span>{tr("Preorder Payment Tracker")}</span><span>{tr("Your collection, privately kept.")}</span></footer></div>{creating && <NewOrder user={user} onClose={() => setCreating(false)} onDone={order => {
      setCreating(false);
      go('preorders/' + order.id);
      setRev(v => v + 1);
    }} />}</div>;
}
