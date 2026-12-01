import React from 'react';
import { requireAdminPage } from '@/lib/supabase/server';
import { DEFAULT_APP_SETTINGS, AppSettings } from '@/lib/types';
import { AppStateProvider } from '@/components/layout/AppStateProvider';
import { BottomNav } from '@/components/layout/BottomNav';

export const dynamic = 'force-dynamic';

export default async function ProtectedLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { supabase, user } = await requireAdminPage();

  const { data: settingsRow } = await supabase
    .from('app_settings')
    .select('*')
    .eq('id', 1)
    .maybeSingle();

  const initialSettings: AppSettings = settingsRow
    ? { ...DEFAULT_APP_SETTINGS, ...settingsRow }
    : DEFAULT_APP_SETTINGS;

  return (
    <AppStateProvider
      initialSettings={initialSettings}
      initialAdminEmail={user.email ?? ''}
    >
      <div className="min-h-[100dvh] bg-slate-50 dark:bg-slate-950">
        <div className="mx-auto max-w-3xl bottom-nav-spacer">{children}</div>
        <BottomNav />
      </div>
    </AppStateProvider>
  );
}
