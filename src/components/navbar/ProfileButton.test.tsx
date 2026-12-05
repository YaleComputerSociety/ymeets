import { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import ProfileButton, { getInitials, isYaleEmail } from './ProfileButton';
import YalemojiLink, { YALEMOJI_URLS } from './YalemojiLink';
import type { YalemojiAvatar } from '../../backend/yalemojiCache';

// --- Mocks: the signed-in user and the avatar cache -------------------------

type FakeUser = {
  uid: string;
  isAnonymous: boolean;
  displayName: string | null;
  email: string | null;
};
let mockUser: FakeUser | null = null;
const mockLogin = jest.fn(() => Promise.resolve());

jest.mock('../../backend/authContext', () => ({
  useAuth: () => ({ currentUser: mockUser, login: mockLogin }),
}));

let mockAvatar: YalemojiAvatar | null = null;
const mockMarkVisit = jest.fn();
jest.mock('../../backend/yalemojiCache', () => ({
  subscribeYalemoji: (_uid: string, listener: (a: unknown) => void) => {
    listener(mockAvatar);
    return () => {};
  },
  markYalemojiVisit: () => mockMarkVisit(),
}));

const avatar: YalemojiAvatar = {
  version: 3,
  png_url: 'https://cdn.example/3/avatar.png',
  svg_url: 'https://cdn.example/3/avatar.svg',
  background_url: 'https://cdn.example/3/background.svg',
};

// --- Rendering helpers -----------------------------------------------------

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  mockUser = null;
  mockAvatar = null;
  mockMarkVisit.mockClear();
  document.documentElement.dataset.theme = 'light';
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function render(ui: JSX.Element) {
  act(() =>
    root.render(
      <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        {ui}
      </MemoryRouter>
    )
  );
}

function openMenu() {
  const button = container.querySelector('button[aria-label="Profile menu"]')!;
  act(() => {
    button.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
}

const signIn = (overrides: Partial<FakeUser> = {}) => {
  mockUser = {
    uid: 'u1',
    isAnonymous: false,
    displayName: 'Jane Q Doe',
    email: 'jane.doe@yale.edu',
    ...overrides,
  };
};

// --- Tests -----------------------------------------------------------------

describe('ProfileButton', () => {
  it('gives signed-out and guest visitors Sign In plus the general menu', () => {
    for (const user of [null, { isAnonymous: true }]) {
      if (user) signIn(user);
      render(<ProfileButton onOpenTutorial={() => {}} />);
      expect(container.textContent).toContain('Sign In');
      const menuButton = container.querySelector('button[aria-label="Menu"]')!;
      act(() => {
        menuButton.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      });
      const text = container.querySelector('[role="menu"]')!.textContent;
      for (const item of ['Tutorial', 'Home', 'About Us', 'Feedback']) {
        expect(text).toContain(item);
      }
      expect(text).not.toContain('My Events');
      expect(text).not.toContain('Logout');
      expect(container.querySelector('.identity_header')).toBeNull();
      act(() => {
        menuButton.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      });
    }
  });

  it('renders the Yalemoji foreground and background as separate layers', () => {
    signIn();
    mockAvatar = avatar;
    render(<ProfileButton onOpenTutorial={() => {}} />);
    const button = container.querySelector<HTMLButtonElement>('[aria-label="Profile menu"]')!;
    expect(button.style.backgroundImage).toBe(`url(${avatar.background_url})`);
    expect(button.querySelector('img')!.getAttribute('src')).toBe(avatar.png_url);
    expect(button.textContent).not.toContain('JD');

    openMenu();
    const header = container.querySelector<HTMLElement>('.identity_header')!;
    expect(header.style.backgroundImage).toBe(`url(${avatar.background_url})`);
    const big = header.querySelector('img[alt="Your Yalemoji"]')!;
    expect(big.getAttribute('src')).toBe(avatar.png_url);

    const edit = header.querySelector<HTMLAnchorElement>('a[aria-label="Edit your Yalemoji"]')!;
    expect(edit.href).toBe('https://yalemoji.com/editor?ref=ymeets&mode=light');
    expect(edit.target).toBe('_blank');
    expect(edit.rel).toBe('noopener noreferrer');
    expect(container.textContent).not.toContain('Make your Yalemoji');
  });

  it('falls back to initials and offers to make a Yalemoji to Yale accounts without one', () => {
    signIn();
    render(<ProfileButton onOpenTutorial={() => {}} />);
    expect(container.querySelector('[aria-label="Profile menu"]')!.textContent).toBe('JD');
    openMenu();
    const create = Array.from(container.querySelectorAll('a')).find(
      (a) => a.textContent === 'Make your Yalemoji'
    )!;
    expect(create.href).toBe('https://yalemoji.com/create?ref=ymeets&mode=light');
    expect(container.querySelector('a[aria-label="Edit your Yalemoji"]')).toBeNull();
  });

  it("doesn't offer a Yalemoji to non-Yale accounts, and uses a generic icon without a name", () => {
    signIn({ email: 'jane@gmail.com', displayName: null });
    render(<ProfileButton onOpenTutorial={() => {}} />);
    const button = container.querySelector('[aria-label="Profile menu"]')!;
    expect(button.textContent).toBe('');
    expect(button.querySelector('svg')).not.toBeNull();
    openMenu();
    expect(container.textContent).not.toContain('Make your Yalemoji');
  });

  it('keeps the existing account actions in the menu', () => {
    signIn();
    render(<ProfileButton onOpenTutorial={() => {}} />);
    openMenu();
    const text = container.querySelector('[role="menu"]')!.textContent;
    for (const item of ['My Events', 'Tutorial', 'Home', 'About Us', 'Feedback', 'Logout']) {
      expect(text).toContain(item);
    }
  });
});

describe('YalemojiLink', () => {
  it('passes the current theme as mode and follows theme changes', async () => {
    render(<YalemojiLink href={YALEMOJI_URLS.home}>Yalemoji</YalemojiLink>);
    const link = container.querySelector('a')!;
    expect(link.href).toBe('https://yalemoji.com/?ref=ymeets&mode=light');
    await act(async () => {
      document.documentElement.dataset.theme = 'dark';
      // MutationObserver callbacks run as microtasks.
      await Promise.resolve();
    });
    expect(link.href).toBe('https://yalemoji.com/?ref=ymeets&mode=dark');
  });

  it('marks the visit on click and middle-click, so the avatar refreshes on return', () => {
    render(<YalemojiLink href={YALEMOJI_URLS.editor}>Edit</YalemojiLink>);
    const link = container.querySelector('a')!;
    act(() => {
      link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    });
    act(() => {
      link.dispatchEvent(new MouseEvent('auxclick', { bubbles: true, button: 1 }));
    });
    expect(mockMarkVisit).toHaveBeenCalledTimes(2);
  });
});

describe('helpers', () => {
  it('builds first + last initials', () => {
    expect(getInitials('Jane Q Doe')).toBe('JD');
    expect(getInitials('  cher ')).toBe('C');
    expect(getInitials('')).toBe('');
    expect(getInitials(null)).toBe('');
  });

  it('recognizes Yale emails only', () => {
    expect(isYaleEmail('Jane.Doe@Yale.edu')).toBe(true);
    expect(isYaleEmail('jane@yale.edu.evil.com')).toBe(false);
    expect(isYaleEmail('jane@gmail.com')).toBe(false);
    expect(isYaleEmail(null)).toBe(false);
  });
});
