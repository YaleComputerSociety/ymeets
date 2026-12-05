import { ReactNode, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  IconBook,
  IconCalendarEvent,
  IconHome,
  IconInfoCircle,
  IconLogin2,
  IconLogout,
  IconMessageReport,
  IconUser,
} from '@tabler/icons-react';
import { useAuth } from '../../backend/authContext';
import { subscribeYalemoji, YalemojiAvatar } from '../../backend/yalemojiCache';
import { LOGOUT_ON_ARRIVAL } from '../utils/functions/navigationState';
import YalemojiLink, { YALEMOJI_URLS } from './YalemojiLink';
import { useDropdown } from './useDropdown';
import './navbar.css';

/** First + last initial; Array.from keeps emoji/surrogate pairs whole. */
export function getInitials(fullName: string | null | undefined): string {
  const parts = (fullName ?? '').trim().split(/\s+/).filter(Boolean);
  const firstChar = (s: string) => Array.from(s)[0] ?? '';
  return (
    parts.length > 1
      ? firstChar(parts[0]) + firstChar(parts[parts.length - 1])
      : firstChar(parts[0] ?? '')
  ).toUpperCase();
}

/** Only Yale accounts can make a Yalemoji (it signs in with Yale CAS). */
export function isYaleEmail(email: string | null | undefined): boolean {
  return /^[^\s@]+@yale\.edu$/i.test(email?.trim() ?? '');
}

function MenuItem({
  icon,
  children,
  onClick,
  href,
}: {
  icon: ReactNode;
  children: ReactNode;
  onClick?: () => void;
  href?: string;
}) {
  const className =
    'flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm text-gray-700 dark:text-text-dark hover:bg-primary hover:text-white transition-colors duration-200';
  if (href) {
    return (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className={className}
        role="menuitem"
        onClick={onClick}
      >
        {icon}
        {children}
      </a>
    );
  }
  return (
    <button
      type="button"
      className={className}
      role="menuitem"
      onClick={onClick}
    >
      {icon}
      {children}
    </button>
  );
}

/**
 * The signed-in person's Yalemoji (or initials) as the navbar's last control,
 * opening the profile menu. Signed-out visitors get the Sign In control,
 * plus the same menu without the account items.
 */
export default function ProfileButton({
  onOpenTutorial,
}: {
  onOpenTutorial: () => void;
}) {
  const { currentUser, login } = useAuth();
  const nav = useNavigate();
  const { open, closing, expanded, wrapperRef, toggle, close } = useDropdown();
  const [avatar, setAvatar] = useState<YalemojiAvatar | null>(null);

  const signedIn = !!currentUser && !currentUser.isAnonymous;
  const uid = signedIn ? currentUser.uid : null;

  useEffect(() => {
    setAvatar(null);
    if (!uid) return;
    return subscribeYalemoji(uid, setAvatar);
  }, [uid]);

  const signInButton = (
    <button
      type="button"
      className="flex h-[38px] items-center gap-2 rounded-lg px-2 sm:px-3 text-sm font-semibold text-primary bg-primary/10 hover:bg-primary/20 dark:text-primary-dark transition-colors"
      onClick={() => {
        login().catch(() => {
          /* Popup closed or blocked; authContext already logged it. */
        });
      }}
    >
      <IconLogin2 size={20} />
      <span className="hidden sm:inline">Sign In</span>
    </button>
  );

  const initials = signedIn ? getInitials(currentUser.displayName) : '';
  const avatarStyle = avatar
    ? { backgroundImage: `url("${avatar.background_url}")` }
    : undefined;
  const dropAvatar = () => setAvatar(null);
  const go = (path: string) => {
    close();
    nav(path);
  };

  return (
    <div className="flex items-center gap-2 sm:gap-3">
      {!signedIn && signInButton}
      <div className="relative flex items-center" ref={wrapperRef}>
        <button
          type="button"
          className={`profile_button flex items-center justify-center p-0 text-white font-bold text-base cursor-pointer transition-[filter] hover:brightness-110 ${avatar ? '' : 'bg-primary'}`}
          style={avatarStyle}
          onClick={toggle}
          aria-label={signedIn ? 'Profile menu' : 'Menu'}
          aria-haspopup="menu"
          aria-expanded={expanded}
        >
          {avatar ? (
            <img
              src={avatar.png_url}
              alt=""
              className="button_avatar"
              onError={dropAvatar}
            />
          ) : initials ? (
            <span>{initials}</span>
          ) : (
            <IconUser size={20} aria-hidden />
          )}
        </button>

        {open && (
          <div
            className={`nav-dropdown ${closing ? 'closing' : ''} fixed left-2 right-2 top-[calc(var(--navbar-h,58px)+4px)] sm:absolute sm:left-auto sm:right-0 sm:top-[calc(100%+10px)] sm:w-[220px] z-[9999] overflow-hidden rounded-[18px] border border-black/10 dark:border-white/10 bg-secondary_background dark:bg-secondary_background-dark shadow-lg`}
          >
            {signedIn && (
              <div
                className={`identity_header ${avatar ? 'has_avatar' : 'bg-primary'}`}
                style={avatarStyle}
              >
                {avatar ? (
                  <>
                    <img
                      src={avatar.png_url}
                      alt="Your Yalemoji"
                      className="header_avatar"
                      onError={dropAvatar}
                    />
                    <YalemojiLink
                      href={YALEMOJI_URLS.editor}
                      className="header_edit absolute bottom-[10px] right-[10px] grid h-7 w-7 place-items-center"
                      aria-label="Edit your Yalemoji"
                      title="Edit your Yalemoji"
                      onClick={close}
                    >
                      <img
                        src="/icons/yalemoji.svg"
                        alt=""
                        width={20}
                        height={16}
                        className="header_edit_icon block w-5 h-auto"
                      />
                    </YalemojiLink>
                  </>
                ) : (
                  <>
                    <div className="grid min-h-[42px] place-items-center text-[2.2rem] font-bold leading-none">
                      {initials || <IconUser size={32} aria-hidden />}
                    </div>
                    {isYaleEmail(currentUser.email) && (
                      <YalemojiLink
                        href={YALEMOJI_URLS.create}
                        className="create_yalemoji mt-[0.65rem] rounded-full border border-white bg-white px-[0.85rem] py-[0.4rem] text-[0.78rem] font-semibold leading-tight text-primary no-underline transition-colors duration-300 hover:bg-transparent hover:text-white focus-visible:bg-transparent focus-visible:text-white"
                        onClick={close}
                      >
                        Make your Yalemoji
                      </YalemojiLink>
                    )}
                  </>
                )}
              </div>
            )}

            <div
              className="flex flex-col p-2"
              role="menu"
              aria-label={signedIn ? 'Profile' : 'Menu'}
            >
              {signedIn && (
                <>
                  <MenuItem
                    icon={<IconCalendarEvent size={17} />}
                    onClick={() => go('/useraccount')}
                  >
                    My Events
                  </MenuItem>
                  <div className="my-1 border-t border-gray-200 dark:border-white/10" />
                </>
              )}
              <MenuItem
                icon={<IconBook size={17} />}
                onClick={() => {
                  close();
                  onOpenTutorial();
                }}
              >
                Tutorial
              </MenuItem>
              <MenuItem
                icon={<IconHome size={17} />}
                onClick={() => go('/home')}
              >
                Home
              </MenuItem>
              <MenuItem
                icon={<IconInfoCircle size={17} />}
                onClick={() => go('/about-us')}
              >
                About Us
              </MenuItem>
              <MenuItem
                icon={<IconMessageReport size={17} />}
                href="https://ymeets.canny.io"
                onClick={close}
              >
                Feedback
              </MenuItem>
              {signedIn && (
                <>
                  <div className="my-1 border-t border-gray-200 dark:border-white/10" />
                  <MenuItem
                    icon={<IconLogout size={17} className="text-red-500" />}
                    onClick={() => {
                      close();
                      // NavBar signs out once this navigation goes through, so
                      // choosing "Stay" at an unsaved-changes prompt keeps the session.
                      nav('/', { state: LOGOUT_ON_ARRIVAL });
                    }}
                  >
                    Logout
                  </MenuItem>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
