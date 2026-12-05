import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';

export const DROPDOWN_ANIMATION_MS = 180;

/**
 * Open/closing/closed state for a navbar dropdown: animates closed over
 * DROPDOWN_ANIMATION_MS, and closes on outside clicks, Escape, and navigation.
 */
export function useDropdown() {
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const closeTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (closeTimeoutRef.current) clearTimeout(closeTimeoutRef.current);
    setOpen(false);
    setClosing(false);
  }, [location.pathname]);

  const openDropdown = useCallback(() => {
    if (closeTimeoutRef.current) clearTimeout(closeTimeoutRef.current);
    setClosing(false);
    setOpen(true);
  }, []);

  const close = useCallback(() => {
    if (!open || closing) return;
    setClosing(true);
    closeTimeoutRef.current = setTimeout(() => {
      setOpen(false);
      setClosing(false);
    }, DROPDOWN_ANIMATION_MS);
  }, [closing, open]);

  const toggle = useCallback(() => {
    if (open && !closing) close();
    else openDropdown();
  }, [close, closing, open, openDropdown]);

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (
        wrapperRef.current &&
        !wrapperRef.current.contains(event.target as Node)
      ) {
        close();
      }
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [close, open]);

  useEffect(
    () => () => {
      if (closeTimeoutRef.current) clearTimeout(closeTimeoutRef.current);
    },
    []
  );

  return {
    open,
    closing,
    expanded: open && !closing,
    wrapperRef,
    toggle,
    close,
  };
}
