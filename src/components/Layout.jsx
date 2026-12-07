import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { BarChart3, Inbox, KeyRound, LayoutGrid, LogOut, Moon, Search, Sun, Trash2, Users } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { initials } from '../lib/format';
import { useSession } from '../session';
import { Avatar, IconButton } from './ui';

const LINKS = [
  { to: '/', label: 'Start', icon: BarChart3, end: true },
  { to: '/wyszukiwanie', label: 'Wyszukiwanie', icon: Search },
  { to: '/analiza', label: 'Analiza', icon: Inbox },
  { to: '/pipeline', label: 'Pipeline', icon: LayoutGrid },
];

const navClass = ({ isActive }) => `nav-btn${isActive ? ' active' : ''}`;

export default function Layout({ children }) {
  const { profile } = useSession();
  const [queue, setQueue] = useState(0);
  const [menu, setMenu] = useState(false);
  const [theme, setTheme] = useState(document.documentElement.dataset.theme || 'dark');
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    let active = true;
    const load = () => {
      supabase.from('leads').select('id', { count: 'exact', head: true }).eq('status', 'analysis')
        .then(({ count }) => { if (active) setQueue(count || 0); });
    };
    load();
    const channel = supabase.channel('queue-count')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'leads' }, load)
      .subscribe();
    const onFocus = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      active = false;
      supabase.removeChannel(channel);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, []);

  useEffect(() => { setMenu(false); }, [location.pathname]);

  function toggleTheme() {
    const next = theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    localStorage.setItem('ofi-crm-theme', next);
    setTheme(next);
  }

  async function logout() {
    await supabase.auth.signOut();
    navigate('/logowanie');
  }

  const name = initials(profile?.display_name, profile?.email);
  const ThemeIcon = theme === 'dark' ? Sun : Moon;
  const themeLabel = theme === 'dark' ? 'Motyw jasny' : 'Motyw ciemny';
  const userCard = (
    <div className="user-card">
      <Avatar text={name} />
      <div className="who">
        <strong>{profile?.display_name || 'Użytkownik'}</strong>
        <span>{profile?.email}</span>
      </div>
      <IconButton label="Wyloguj" onClick={logout}><LogOut size={17} /></IconButton>
    </div>
  );

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <img src="/icon.svg" alt="" />
          <div>
            <strong>OFI CRM</strong>
            <span>Panel sprzedaży</span>
          </div>
        </div>
        <span className="nav-section">Praca</span>
        {LINKS.map((link) => (
          <NavLink key={link.to} to={link.to} end={link.end} className={navClass}>
            <link.icon size={18} aria-hidden="true" />
            {link.label}
            {link.to === '/analiza' && queue > 0 && <span className="count">{queue}</span>}
          </NavLink>
        ))}
        <span className="nav-section">Zarządzanie</span>
        <NavLink to="/zespol" className={navClass}>
          <Users size={18} aria-hidden="true" /> Zespół
        </NavLink>
        <NavLink to="/kosz" className={navClass}>
          <Trash2 size={18} aria-hidden="true" /> Kosz
        </NavLink>
        <div className="sidebar-foot">
          <button type="button" className="nav-btn" onClick={toggleTheme}>
            <ThemeIcon size={18} aria-hidden="true" /> {themeLabel}
          </button>
          <NavLink to="/zmien-haslo" className={navClass}>
            <KeyRound size={18} aria-hidden="true" /> Zmień hasło
          </NavLink>
          {userCard}
        </div>
      </aside>
      <main className="main">
        <div className={`page${location.pathname === '/pipeline' ? ' wide' : ''}`} key={location.pathname}>
          {children}
        </div>
      </main>
      <nav className="bottom-nav" aria-label="Nawigacja">
        {LINKS.map((link) => (
          <NavLink key={link.to} to={link.to} end={link.end}>
            <span className="nav-ico">
              <link.icon size={20} aria-hidden="true" />
              {link.to === '/analiza' && queue > 0 && <span className="count">{queue > 99 ? '99+' : queue}</span>}
            </span>
            {link.to === '/wyszukiwanie' ? 'Szukaj' : link.label}
          </NavLink>
        ))}
        <button type="button" className="menu-btn" onClick={() => setMenu((open) => !open)} aria-label="Menu profilu" aria-expanded={menu}>
          <span className="nav-ico"><Avatar text={name} size="sm" /></span>
          Profil
        </button>
      </nav>
      {menu && (
        <>
          <div className="menu-layer" onClick={() => setMenu(false)} role="presentation" />
          <div className="menu" role="menu">
            {userCard}
            <NavLink to="/zespol" className={navClass}><Users size={18} aria-hidden="true" /> Zespół</NavLink>
            <NavLink to="/kosz" className={navClass}><Trash2 size={18} aria-hidden="true" /> Kosz</NavLink>
            <NavLink to="/zmien-haslo" className={navClass}><KeyRound size={18} aria-hidden="true" /> Zmień hasło</NavLink>
            <button type="button" className="nav-btn" onClick={toggleTheme}><ThemeIcon size={18} aria-hidden="true" /> {themeLabel}</button>
          </div>
        </>
      )}
    </div>
  );
}
