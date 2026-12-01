'use client';

import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { AppearanceTheme, AppSettings, DEFAULT_APP_SETTINGS } from '@/lib/types';

interface AppStateContextValue {
  itemsSearchQuery: string;
  setItemsSearchQuery: (q: string) => void;
  estimatesSearchQuery: string;
  setEstimatesSearchQuery: (q: string) => void;
  activeDraftId: string | null;
  setActiveDraftId: (id: string | null) => void;
  settings: AppSettings;
  setSettings: React.Dispatch<React.SetStateAction<AppSettings>>;
  applyTheme: (theme: AppearanceTheme) => void;
  adminEmail: string;
}

const AppStateContext = createContext<AppStateContextValue | null>(null);

export function AppStateProvider({
  children,
  initialSettings = DEFAULT_APP_SETTINGS,
  initialAdminEmail = '',
}: {
  children: React.ReactNode;
  initialSettings?: AppSettings;
  initialAdminEmail?: string;
}) {
  const [itemsSearchQuery, setItemsSearchQuery] = useState('');
  const [estimatesSearchQuery, setEstimatesSearchQuery] = useState('');
  const [activeDraftId, setActiveDraftId] = useState<string | null>(null);
  const [settings, setSettings] = useState<AppSettings>(initialSettings);

  const applyTheme = useCallback((theme: AppearanceTheme) => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    const prefersDark =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-color-scheme: dark)').matches;

    const shouldBeDark = theme === 'dark' || (theme === 'system' && prefersDark);
    root.classList.toggle('dark', shouldBeDark);
    try {
      localStorage.setItem('de_theme', theme);
    } catch {
      // Ignore storage errors in restricted browsing modes
    }
  }, []);

  useEffect(() => {
    applyTheme(settings.appearance_theme);

    if (settings.appearance_theme !== 'system' || typeof window === 'undefined') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const listener = () => applyTheme('system');
    mq.addEventListener('change', listener);
    return () => mq.removeEventListener('change', listener);
  }, [settings.appearance_theme, applyTheme]);

  return (
    <AppStateContext.Provider
      value={{
        itemsSearchQuery,
        setItemsSearchQuery,
        estimatesSearchQuery,
        setEstimatesSearchQuery,
        activeDraftId,
        setActiveDraftId,
        settings,
        setSettings,
        applyTheme,
        adminEmail: initialAdminEmail,
      }}
    >
      {children}
    </AppStateContext.Provider>
  );
}

export function useAppState() {
  const ctx = useContext(AppStateContext);
  if (!ctx) {
    throw new Error('useAppState must be used inside AppStateProvider');
  }
  return ctx;
}
