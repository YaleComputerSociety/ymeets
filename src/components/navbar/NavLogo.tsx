import { Link } from 'react-router-dom';
import CalendarIcon from './CalendarIcon';

/** ymeets branding: links to the product's homepage. */
export default function NavLogo() {
  return (
    <Link
      to="/"
      aria-label="ymeets home"
      className="flex items-center gap-2 select-none text-text dark:text-text-dark hover:text-primary transition hover:scale-x-102"
    >
      <CalendarIcon size={32} />
      <span className="text-[22px] font-bold font-display leading-none">
        ymeets
      </span>
    </Link>
  );
}
