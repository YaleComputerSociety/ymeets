import { ComponentProps, useSyncExternalStore } from 'react';
import { markYalemojiVisit } from '../../backend/yalemojiCache';

/** ymeets' attribution identifier for Yalemoji's `ref` parameter. */
export const YALEMOJI_REF = 'ymeets';

export const YALEMOJI_URLS = {
  home: `https://yalemoji.com?ref=${YALEMOJI_REF}`,
  editor: `https://yalemoji.com/editor?ref=${YALEMOJI_REF}`,
  create: `https://yalemoji.com/create?ref=${YALEMOJI_REF}`,
} as const;

function subscribeToTheme(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme'],
  });
  return () => observer.disconnect();
}

function getTheme() {
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
}

/** `href` with the current theme as `mode`, so Yalemoji opens matching ymeets. */
export function withThemeMode(href: string, theme: 'light' | 'dark'): string {
  const url = new URL(href);
  url.searchParams.set('mode', theme);
  return url.toString();
}

/**
 * A link to Yalemoji: opens in a new tab, passes the current theme as `mode`,
 * and marks the visit so the avatar refreshes when the person comes back.
 */
export default function YalemojiLink({
  href,
  children,
  onClick,
  onAuxClick,
  ...props
}: Omit<ComponentProps<'a'>, 'href' | 'target' | 'rel'> & { href: string }) {
  const theme = useSyncExternalStore(subscribeToTheme, getTheme, getTheme);
  return (
    <a
      {...props}
      href={withThemeMode(href, theme)}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(event) => {
        onClick?.(event);
        if (!event.defaultPrevented) markYalemojiVisit();
      }}
      onAuxClick={(event) => {
        onAuxClick?.(event);
        // Middle-click also opens Yalemoji.
        if (event.button === 1 && !event.defaultPrevented) markYalemojiVisit();
      }}
    >
      {children}
    </a>
  );
}
