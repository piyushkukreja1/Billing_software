import React from 'react';
import { requireAdminPage } from '@/lib/supabase/server';
import { SettingsView } from '@/components/settings/SettingsView';

export const dynamic = 'force-dynamic';

export default async function SettingsPage() {
  const { supabase } = await requireAdminPage();

  const [itemsCountRes, savedEstCountRes] = await Promise.all([
    supabase.from('items').select('id', { count: 'exact', head: true }),
    supabase
      .from('estimates')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'saved'),
  ]);

  return (
    <SettingsView
      initialStats={{
        inventoryCount: itemsCountRes.count ?? 0,
        savedEstimateCount: savedEstCountRes.count ?? 0,
      }}
    />
  );
}
