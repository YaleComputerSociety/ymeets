import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { IconMoonFilled, IconSun } from '@tabler/icons-react';
import NavLogo from './NavLogo';
import AppsDropdown from './AppsDropdown';
import ProfileButton from './ProfileButton';
import TutorialModal from '../utils/components/TutorialModal/TutorialModal';
import { useAuth } from '../../backend/authContext';
import { useTheme } from '../../contexts/ThemeContext';
import { shouldLogoutOnArrival } from '../utils/functions/navigationState';

/**
 * The shared y/cs navigation bar, mounted once at the app root (Root.tsx's
 * Layout), so it isn't remounted between pages:
 *
 *   [ymeets logo]                     [apps] [theme] [Yalemoji / Sign In]
 */
export default function NavBar() {
  const { theme, toggleTheme } = useTheme();
  const { logout } = useAuth();
  const nav = useNavigate();
  const location = useLocation();
  const [showTutorial, setTutorial] = useState(false);

  // Log out only once the navigation home has gone through, so choosing
  // "Stay" at the unsaved-changes prompt keeps the user signed in
  useEffect(() => {
    if (!shouldLogoutOnArrival(location.state)) return;
    nav(
      {
        pathname: location.pathname,
        search: location.search,
        hash: location.hash,
      },
      { replace: true, state: null }
    );
    logout().catch((error) => console.error('Error logging out:', error));
  }, [location]);

  // Publish the sticky navbar's height as --navbar-h so other sticky headers
  // (and the mobile profile menu) can sit just below it.
  const navRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = navRef.current;
    if (!el) return;
    const root = document.documentElement;
    const update = () =>
      root.style.setProperty('--navbar-h', `${el.offsetHeight}px`);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => {
      observer.disconnect();
      root.style.removeProperty('--navbar-h');
    };
  }, []);

  const dark = theme === 'dark';

  return (
    <>
      <nav
        ref={navRef}
        className="sticky top-0 z-[60] w-full border-b border-black/10 dark:border-white/10 bg-secondary_background dark:bg-secondary_background-dark shadow-[0_1px_6px_rgba(0,0,0,0.08)] dark:shadow-[0_1px_6px_rgba(0,0,0,0.4)]"
      >
        <div className="mx-auto flex h-[58px] w-full items-center justify-between px-4">
          <NavLogo />
          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            <AppsDropdown />
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
              aria-pressed={dark}
              title={dark ? 'Switch to light mode' : 'Switch to dark mode'}
              className="flex h-[38px] w-[38px] items-center justify-center rounded-lg text-text dark:text-text-dark hover:bg-primary/10 transition-colors"
            >
              {dark ? <IconMoonFilled size={22} /> : <IconSun size={22} />}
            </button>
            <ProfileButton onOpenTutorial={() => setTutorial(true)} />
          </div>
        </div>
      </nav>
      {showTutorial && (
        <TutorialModal
          isOpen={!!showTutorial}
          onClose={() => setTutorial(false)}
        />
      )}
      <div className="h-8 md:h-10"></div>
    </>
  );
}
