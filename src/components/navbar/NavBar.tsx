import NavLogo from './NavLogo';
import { checkIfLoggedIn, getAccountName } from '../../backend/events';
import { useState, useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { onAuthStateChanged } from 'firebase/auth';
import { auth } from '../../backend/firebase';
import TutorialModal from '../utils/components/TutorialModal/TutorialModal';

import {
  IconGridDots,
  IconInfoCircle,
  IconCalendarEvent,
  IconLogin2,
  IconLogout,
  IconMessageReport,
  IconMoonFilled,
  IconSun,
  IconBook,
  IconHome,
} from '@tabler/icons-react';
import { useAuth } from '../../backend/authContext';
import { useTheme } from '../../contexts/ThemeContext';
import {
  LOGOUT_ON_ARRIVAL,
  shouldLogoutOnArrival,
} from '../utils/functions/navigationState';

export default function NavBar() {
  const { theme, toggleTheme } = useTheme();
  const [name, setName] = useState('');
  const [menuState, setMenuState] = useState('closed');
  const [productMenuOpen, setProductMenuOpen] = useState(false);
  const [initials,setInitials] = useState('');

  const nav = useNavigate();
  const location = useLocation();

  const { login, logout } = useAuth();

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

  const [showTutorial, setTutorial] = useState(false);

  // Publish the sticky navbar's height (incl. the mobile Welcome strip) as
  // --navbar-h so other sticky headers can sit just below it.
  const navRef = useRef<HTMLDivElement>(null);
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

  const handleGearClick = () => {
    if (menuState === 'closed') {
      setProductMenuOpen(false);
      setMenuState('opening');
      setTimeout(() => setMenuState('open'), 10);
    } else {
      setMenuState('closed');
    }
  };

  useEffect(() => {
    return onAuthStateChanged(auth, () => {
      const fullName = getAccountName().trim();

      // First + last initial only; Array.from keeps emoji/surrogate pairs whole.
      const parts = fullName.split(/\s+/).filter(Boolean);
      const firstChar = (s: string) => Array.from(s)[0] ?? '';
      const userInitials = (
        parts.length > 1
          ? firstChar(parts[0]) + firstChar(parts[parts.length - 1])
          : firstChar(parts[0] ?? '')
      ).toUpperCase();

      setInitials(userInitials);

      let obtainedName = fullName.split(' ')[0];

      if (obtainedName.length >= 11) {
        setName(obtainedName.slice(0, 10) + '...');
      } else {
        setName(obtainedName);
      }
    });
  });

  useEffect(() => {
    if (menuState === 'open' || productMenuOpen) {
      const handleClickOutside = (event: MouseEvent) => {
        const target = event.target as Node;

        // Existing initials menu
        const menuButton = document.querySelector('.menu-button');
        const menuDropdown = document.getElementById('menu-dropdown');

        if (
          menuState === 'open' &&
          menuDropdown &&
          !menuDropdown.contains(target) &&
          menuButton &&
          !menuButton.contains(target)
        ) {
          setMenuState('closed');
        }

        // Waffle product menu
        const productButton = document.querySelector('.product-menu-button');
        const productDropdown = document.getElementById('product-menu-dropdown');

        if (
          productMenuOpen &&
          productDropdown &&
          !productDropdown.contains(target) &&
          productButton &&
          !productButton.contains(target)
        ) {
          setProductMenuOpen(false);
        }
      };

      document.addEventListener('mousedown', handleClickOutside);

      return () => {
        document.removeEventListener('mousedown', handleClickOutside);
      };
    }
  }, [menuState, productMenuOpen]);

  return (
    <>
      <div
        ref={navRef}
        className="sticky top-0 z-[60] flex flex-col w-full items-center"
      >
        <div className="flex bg-secondary_background dark:bg-secondary_background-dark rounded-xl h-16 w-[94%] px-3 sm:px-8 items-center justify-between shadow-lg">
          <NavLogo />
          <div className="flex shrink-0 items-center space-x-2 sm:space-x-4">
            <div onClick={toggleTheme}>
              {theme === 'dark' ? (
                <IconMoonFilled
                  className="cursor-pointer text-text dark:text-text-dark"
                  size={25}
                />
              ) : (
                <IconSun
                  className="cursor-pointer text-text dark:text-text-dark"
                  size={25}
                />
              )}
            </div>
            <div className="hidden sm:block">
              {name && (
                <div className="relative inline-block">
                  <div
                    className={`text-text dark:text-text-dark flex flex-row border border-outline dark:border-text-dark rounded-full w-fit h-fit px-2 lg:px-3 py-1 self-center transition drop-shadow-2xl text-xs lg:text-sm`}
                  >
                    {/* Welcome, {name}                              */}
                    <span className="mx-auto">Welcome, {name}</span>
                  </div>
                </div>
              )}
            </div>
            <div>
              {checkIfLoggedIn() ? (
                <a
                  href="#"
                  className="flex items-center px-1 sm:px-4 text-text dark:text-text-dark hover:text-primary transition hover:scale-105"
                  onClick={(e) => {
                    e.preventDefault();
                    nav('/useraccount');
                  }}
                >
                  <IconCalendarEvent
                    size={25}
                    className="opacity-80 dark:opacity-100"
                  />{' '}
                  <span className="text-sm hidden sm:block ml-2">My Events</span>
                </a>
              ) : (
                <a
                  href="#"
                  className="flex items-center px-1 sm:px-4 text-text dark:text-text-dark hover:text-primary transition hover:scale-105"
                  onClick={(e) => {
                    e.preventDefault();
                    login();
                  }}
                >
                  <IconLogin2
                    size={25}
                    className="opacity-80 dark:opacity-100"
                  />{' '}
                  <span className="text-sm hidden sm:block ml-2">Sign In</span>
                </a>
              )}
            </div>
            <div className="relative">
              <button
                className="product-menu-button flex items-center text-text dark:text-text-dark hover:text-primary transition hover:scale-110"
                onClick={() => {
                  setProductMenuOpen(!productMenuOpen);
                  setMenuState('closed');
                }}
                aria-label="Y/CS Products"
              >
                <IconGridDots size={30} />
              </button>

              {productMenuOpen && (
              <div id="product-menu-dropdown" className="absolute right-0 mt-3 w-72 rounded-xl bg-white dark:bg-secondary_background-dark shadow-lg ring-1 ring-black ring-opacity-5 z-[9999] p-4">

                <div className="grid grid-cols-3 gap-3">
                  {/* Ymeets */}
                  <a
                    href="https://ymeets.com"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex flex-col items-center gap-2 p-2 rounded-lg hover:bg-primary/10 cursor-pointer"
                  >
                    <img
                      src="/logos/ymeets.png"
                      alt="ymeets"
                      className="h-10 w-10 object-contain rounded-sm"
                    />
                    <span className="text-xs text-center text-black dark:text-white">
                      Ymeets
                    </span>
                  </a>
                  {/* CourseTable */}
                  <a
                    href="https://coursetable.com"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex flex-col items-center gap-2 p-2 rounded-lg hover:bg-primary/10 cursor-pointer"
                  >
                    <img
                      src="/logos/coursetable.png"
                      alt="CourseTable"
                      className="h-10 w-10 object-contain"
                    />
                    <span className="text-xs text-center text-black dark:text-white">CourseTable</span>
                  </a>

                  {/* Yalies */}
                  <a
                    href="https://yalies.io"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex flex-col items-center gap-2 p-2 rounded-lg hover:bg-primary/10 cursor-pointer"
                  >
                    <img
                      src="/logos/yalies.png"
                      alt="Yalies"
                      className="h-10 w-10 object-contain"
                    />
                    <span className="text-xs text-center text-black dark:text-white">Yalies</span>
                  </a>

                  {/* YaleMeals */}
                  <a
                    href="https://apps.apple.com/us/app/yalemeals/id6755962674"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex flex-col items-center gap-2 p-2 rounded-lg hover:bg-primary/10 cursor-pointer"
                  >
                    <img
                      src="/logos/yalemeals.png"
                      alt="YaleMeals"
                      className="h-10 w-10 object-contain"
                    />
                    <span className="text-xs text-center text-black dark:text-white">YaleMeals</span>
                  </a>

                  {/* Yalemoji */}
                  <a
                    href="https://www.yalemoji.com/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex flex-col items-center gap-2 p-2 rounded-lg hover:bg-primary/10 cursor-pointer"
                  >
                    <img
                      src="/logos/yalemoji.png"
                      alt="Yalemoji"
                      className="h-10 w-10 object-contain rounded-xl"
                    />
                    <span className="text-xs text-center text-black dark:text-white">Yalemoji</span>
                  </a>

                  {/* y/labs */}
                  <a
                    href="https://yalelabs.io"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex flex-col items-center gap-2 p-2 rounded-lg hover:bg-primary/10 cursor-pointer"
                  >
                    <img
                      src="/logos/ylabs.png"
                      alt="y/labs"
                      className="h-10 w-10 object-contain"
                    />
                    <span className="text-xs text-center text-black dark:text-white">y/labs</span>
                  </a>

                  {/* YaleIMs */}
                  <a
                    href="https://yaleims.com"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex flex-col items-center gap-2 p-2 rounded-lg hover:bg-primary/10 cursor-pointer"
                  >
                    <img
                      src="/logos/yaleims.png"
                      alt="YaleIMs"
                      className="h-10 w-10 object-contain"
                    />
                    <span className="text-xs text-center text-black dark:text-white">YaleIMs</span>
                  </a>

                  {/* YaleClubs */}
                  <a
                    href="https://yaleclubs.io"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex flex-col items-center gap-2 p-2 rounded-lg hover:bg-primary/10 cursor-pointer"
                  >
                    <img
                      src="/logos/yaleclubs.svg"
                      alt="YaleClubs"
                      className="h-10 w-10 object-contain"
                    />
                    <span className="text-xs text-center text-black dark:text-white">YaleClubs</span>
                  </a>
                </div>

                {/* Footer */}
                <div className="border-t border-outline mt-3 pt-3 text-center">
                  <span className="text-xs text-text dark:text-text-dark">
                    ymeets is a{' '}
                    <a
                      href="https://yalecomputersociety.org"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-blue-500 hover:text-blue-500 underline transition-colors"
                    >
                      y/cs
                    </a>{' '}
                    product
                  </span>
                </div>

              </div>
            )}
            </div>
            <div className="relative">
              <button
                className="menu-button flex items-center"
                onClick={handleGearClick}
              >
                <div className="flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-lg bg-primary text-white font-semibold text-sm">
                  {initials || '?'}
                </div>
              </button>
              {menuState !== 'closed' && (
                <div
                  id="menu-dropdown"
                  className={`absolute z-[9999] mt-2 w-56 rounded-xl shadow-lg bg-white dark:bg-secondary_background-dark ring-1 ring-black ring-opacity-5 right-0 transition-all duration-200 ease-out transform origin-top-right 
                                    ${menuState === 'opening' ? 'scale-95 opacity-0' : 'scale-100 opacity-100'}`}
                >
                  <div
                    className="p-2 rounded-xl"
                    role="menu"
                    aria-orientation="vertical"
                    aria-labelledby="options-menu"
                  >
                    <a
                      href="#"
                      className="flex items-center justify-start gap-3 px-4 py-3 text-sm text-gray-700 dark:text-text-dark hover:bg-primary hover:text-white transition-colors duration-200 rounded-lg mx-1"
                      onClick={(e) => {
                        e.preventDefault();
                        setTutorial(true);
                        setMenuState('closed');
                      }}
                    >
                      <IconBook className="mr-2" size={17} /> Tutorial
                    </a>

                    <div className="border-t border-gray-200"></div>

                    <a
                      href="#"
                      className="flex items-center justify-start gap-3 px-4 py-3 text-sm text-gray-700 dark:text-text-dark hover:bg-primary hover:text-white transition-colors duration-200 rounded-lg mx-1"
                      onClick={(e) => {
                        e.preventDefault();
                        nav('/home');
                        setMenuState('closed');
                      }}
                    >
                      <IconHome className="mr-2" size={17} /> Home
                    </a>

                    <div className="border-t border-gray-200"></div>

                    <a
                      href="#"
                      className="flex items-center justify-start gap-3 px-4 py-3 text-sm text-gray-700 dark:text-text-dark hover:bg-primary hover:text-white transition-colors duration-200 rounded-lg mx-1"
                      onClick={(e) => {
                        e.preventDefault();
                        nav('/about-us');
                        setMenuState('closed');
                      }}
                    >
                      <IconInfoCircle className="mr-2" size={17} /> About Us
                    </a>

                    <div className="border-t border-gray-200"></div>
                    <a
                      href="https://ymeets.canny.io"
                      rel="noopener noreferrer"
                      target="_blank"
                      className="flex items-center justify-start gap-3 px-4 py-3 text-sm text-gray-700 dark:text-text-dark hover:bg-primary hover:text-white transition-colors duration-200 rounded-lg mx-1"
                      onClick={() => {
                        setMenuState('closed');
                      }}
                    >
                      <IconMessageReport className="mr-2" size={17} /> Feedback
                    </a>
                    {checkIfLoggedIn() && (
                      <>
                        <div className="border-t border-gray-200"></div>
                        <a
                          href="#"
                          className="flex items-center justify-start gap-3 px-4 py-3 text-sm text-gray-700 dark:text-text-dark hover:bg-primary hover:text-white transition-colors duration-200 rounded-lg mx-1"
                          onClick={(e) => {
                            e.preventDefault();
                            setMenuState('closed');
                            nav('/', { state: LOGOUT_ON_ARRIVAL });
                          }}
                        >
                          <IconLogout className="mr-2" size={17} /> Logout
                        </a>
                      </>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
        {name.length > 0 && (
          <div className="sm:hidden w-[90%] flex justify-center">
            <div className="inline-block bg-primary text-white rounded-b-lg px-4 py-1 text-center text-xs whitespace-nowrap">
              Welcome, {name}
            </div>
          </div>
        )}
      </div>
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
