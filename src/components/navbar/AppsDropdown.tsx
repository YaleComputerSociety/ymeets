import YalemojiLink, { YALEMOJI_URLS } from './YalemojiLink';
import { useDropdown } from './useDropdown';
import './navbar.css';

type AppLink = {
  name: string;
  href: string;
  image: string;
  imageClassName?: string;
};

// Same apps and order as Yalies' launcher.
export const APPS: AppLink[] = [
  { name: 'CourseTable', href: 'https://coursetable.com', image: '/logos/coursetable.png' },
  { name: 'Yalies', href: 'https://yalies.io', image: '/logos/yalies.png' },
  {
    name: 'YaleMeals',
    href: 'https://apps.apple.com/us/app/yalemeals/id6755962674',
    image: '/logos/yalemeals.png',
  },
  { name: 'ymeets', href: 'https://ymeets.com', image: '/logos/ymeets.png', imageClassName: 'rounded-sm' },
  { name: 'Yalemoji', href: YALEMOJI_URLS.home, image: '/logos/yalemoji.png', imageClassName: 'rounded-xl' },
  { name: 'y/labs', href: 'https://yalelabs.io', image: '/logos/ylabs.png' },
  { name: 'YaleIMs', href: 'https://yaleims.com', image: '/logos/yaleims.png' },
  { name: 'YaleClubs', href: 'https://yaleclubs.io', image: '/logos/yaleclubs.svg' },
];

const normalizeHostname = (hostname: string) => hostname.replace(/^www\./, '');

/** The nine-dot y/cs application launcher. */
export default function AppsDropdown() {
  const { open, closing, expanded, wrapperRef, toggle, close } = useDropdown();

  return (
    <div className="relative flex items-center" ref={wrapperRef}>
      <button
        type="button"
        className="flex h-[30px] w-[30px] items-center justify-center rounded-md text-text dark:text-text-dark hover:text-primary dark:hover:text-primary-dark hover:bg-primary/10 transition-colors"
        onClick={toggle}
        aria-label="y/cs apps"
        aria-expanded={expanded}
      >
        <span className="waffle" aria-hidden>
          {Array.from({ length: 9 }, (_, index) => (
            <span key={index} />
          ))}
        </span>
      </button>

      {open && (
        <div
          className={`nav-dropdown ${closing ? 'closing' : ''} absolute right-0 top-[calc(100%+12px)] z-[9999] w-[270px] max-w-[calc(100vw-2rem)] overflow-hidden rounded-2xl border border-black/10 dark:border-white/10 bg-secondary_background dark:bg-secondary_background-dark shadow-lg p-3`}
        >
          <div className="grid grid-cols-3 gap-1">
            {APPS.map((app) => {
              const className =
                'flex flex-col items-center gap-2 p-2 rounded-lg hover:bg-primary/10 cursor-pointer text-xs text-center text-text dark:text-text-dark';
              const content = (
                <>
                  <img
                    src={app.image}
                    alt=""
                    className={`h-10 w-10 object-contain ${app.imageClassName ?? ''}`}
                  />
                  <span>{app.name}</span>
                </>
              );
              if (app.name === 'Yalemoji') {
                return (
                  <YalemojiLink key={app.name} href={app.href} className={className} onClick={close}>
                    {content}
                  </YalemojiLink>
                );
              }
              return (
                <a
                  key={app.name}
                  href={app.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={className}
                  onClick={(event) => {
                    // The current product opens in place, not in a new tab.
                    const target = new URL(app.href);
                    if (
                      normalizeHostname(window.location.hostname) ===
                      normalizeHostname(target.hostname)
                    ) {
                      event.preventDefault();
                      window.location.assign(target.origin);
                    }
                    close();
                  }}
                >
                  {content}
                </a>
              );
            })}
          </div>

          <div className="border-t border-black/10 dark:border-white/10 mt-3 pt-3 text-center">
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
  );
}
