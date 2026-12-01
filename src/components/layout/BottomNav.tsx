'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Package, FileText, Settings } from 'lucide-react';

const NAV_ITEMS = [
  { href: '/items', label: 'Items', icon: Package },
  { href: '/estimates', label: 'Estimates', icon: FileText },
  { href: '/settings', label: 'Settings', icon: Settings },
] as const;

export function BottomNav() {
  const pathname = usePathname();
  const [keyboardOpen, setKeyboardOpen] = useState(false);

  // Detect iPhone Safari / mobile soft keyboard using visualViewport so the bar
  // does not float awkwardly over active form inputs while typing.
  useEffect(() => {
    if (typeof window === 'undefined' || !window.visualViewport) return;
    const vv = window.visualViewport;
    const checkViewport = () => {
      const heightRatio = vv.height / window.innerHeight;
      const activeTag = document.activeElement?.tagName;
      const isInputFocused =
        activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT';
      setKeyboardOpen(isInputFocused && heightRatio < 0.78);
    };
    vv.addEventListener('resize', checkViewport);
    window.addEventListener('focusin', checkViewport);
    window.addEventListener('focusout', checkViewport);
    return () => {
      vv.removeEventListener('resize', checkViewport);
      window.removeEventListener('focusin', checkViewport);
      window.removeEventListener('focusout', checkViewport);
    };
  }, []);

  if (keyboardOpen) {
    return null;
  }

  return (
    <nav
      aria-label="Primary navigation"
      className="no-print fixed bottom-0 left-0 right-0 z-40 border-t border-slate-200 bg-white/95 backdrop-blur dark:border-slate-800 dark:bg-slate-900/95 pb-safe"
    >
      <div className="mx-auto grid max-w-3xl grid-cols-3">
        {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
          const isActive = pathname === href || pathname.startsWith(`${href}/`);
          return (
            <Link
              key={href}
              href={href}
              aria-current={isActive ? 'page' : undefined}
              className={`flex min-h-[60px] flex-col items-center justify-center gap-1 px-2 py-2 text-xs font-medium transition-colors ${
                isActive
                  ? 'text-blue-600 dark:text-sky-400'
                  : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              <span
                className={`flex h-7 w-12 items-center justify-center rounded-full transition-colors ${
                  isActive ? 'bg-blue-50 dark:bg-sky-950/70' : ''
                }`}
              >
                <Icon className="h-5 w-5" strokeWidth={isActive ? 2.4 : 1.9} />
              </span>
              <span>{label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
