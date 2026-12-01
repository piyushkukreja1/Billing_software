'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Download,
  FileSpreadsheet,
  KeyRound,
  LogOut,
  Monitor,
  Moon,
  RotateCcw,
  Save,
  Sun,
} from 'lucide-react';
import {
  AppearanceTheme,
  AVAILABLE_UNITS,
  AppSettings,
  InventoryItem,
} from '@/lib/types';
import { useAppState } from '@/components/layout/AppStateProvider';
import { ImportWizardModal } from '@/components/items/ImportWizardModal';
import {
  exportInventoryToCsv,
  exportInventoryToXlsx,
  triggerBrowserDownload,
} from '@/lib/spreadsheet';
import { getCurrentDateISO } from '@/lib/date';

interface Stats {
  inventoryCount: number;
  savedEstimateCount: number;
}

export function SettingsView({ initialStats }: { initialStats: Stats }) {
  const router = useRouter();
  const { settings, setSettings, applyTheme, adminEmail } = useAppState();

  const [draft, setDraft] = useState<AppSettings>(settings);
  const [stats, setStats] = useState<Stats>(initialStats);
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [exportBusy, setExportBusy] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);

  // Password change
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwdBusy, setPwdBusy] = useState(false);
  const [pwdMsg, setPwdMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [loggingOut, setLoggingOut] = useState(false);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    setDraft(settings);
  }, [settings]);

  const showBanner = (type: 'ok' | 'err', text: string) => {
    setBanner({ type, text });
    setTimeout(() => setBanner(null), 4000);
  };

  const refreshStats = async () => {
    try {
      const res = await fetch('/api/settings', { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        if (data.stats) setStats(data.stats);
      }
    } catch {
      // Ignore
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      const res = await fetch('/api/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          business_name: draft.business_name,
          show_business_name_on_estimate: draft.show_business_name_on_estimate,
          default_estimate_heading: draft.default_estimate_heading,
          default_unit: draft.default_unit,
          date_format: draft.date_format,
          time_format: draft.time_format,
          timezone: draft.timezone,
          paper_size: 'A5',
          paper_orientation: 'portrait',
          show_estimate_number: draft.show_estimate_number,
          show_day: draft.show_day,
          show_time: draft.show_time,
          compact_print_spacing: draft.compact_print_spacing,
          estimate_number_prefix: draft.estimate_number_prefix,
          pdf_filename_pattern: draft.pdf_filename_pattern,
          appearance_theme: draft.appearance_theme,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save settings.');
      setSettings(data.settings);
      applyTheme(data.settings.appearance_theme);
      showBanner('ok', 'Settings saved.');
    } catch (err) {
      showBanner('err', err instanceof Error ? err.message : 'Failed to save settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleResetPrintSettings = async () => {
    if (resetting) return;
    setResetting(true);
    try {
      const res = await fetch('/api/settings', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not reset print settings.');
      setSettings(data.settings);
      setDraft(data.settings);
      showBanner('ok', 'Print settings reset to reference A5 defaults.');
    } catch (err) {
      showBanner('err', err instanceof Error ? err.message : 'Reset failed.');
    } finally {
      setResetting(false);
    }
  };

  const handleThemeChange = async (theme: AppearanceTheme) => {
    setDraft((prev) => ({ ...prev, appearance_theme: theme }));
    setSettings((prev) => ({ ...prev, appearance_theme: theme }));
    applyTheme(theme);
    try {
      await fetch('/api/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ appearance_theme: theme }),
      });
    } catch {
      // Visual change already applied locally
    }
  };

  const handleExportInventory = async (format: 'xlsx' | 'csv') => {
    setExportBusy(`inv-${format}`);
    try {
      const res = await fetch('/api/items/export', { cache: 'no-store' });
      if (!res.ok) throw new Error('Inventory export failed.');
      const data = await res.json();
      const items: InventoryItem[] = data.items ?? [];
      const d = getCurrentDateISO();
      if (format === 'xlsx') {
        await exportInventoryToXlsx(items, `Deepak_Electronics_Inventory_${d}.xlsx`);
      } else {
        exportInventoryToCsv(items, `Deepak_Electronics_Inventory_${d}.csv`);
      }
      showBanner('ok', `Exported ${items.length.toLocaleString()} inventory items.`);
    } catch (err) {
      showBanner('err', err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setExportBusy(null);
    }
  };

  const handleExportEstimatesBackup = async () => {
    setExportBusy('est-json');
    try {
      const res = await fetch('/api/estimates/export', { cache: 'no-store' });
      if (!res.ok) throw new Error('Estimates backup failed.');
      const data = await res.json();
      const blob = new Blob([JSON.stringify(data, null, 2)], {
        type: 'application/json;charset=utf-8',
      });
      triggerBrowserDownload(
        blob,
        `Deepak_Electronics_Estimates_Backup_${getCurrentDateISO()}.json`
      );
      showBanner('ok', `Exported ${data.count ?? 0} estimates backup.`);
    } catch (err) {
      showBanner('err', err instanceof Error ? err.message : 'Backup failed.');
    } finally {
      setExportBusy(null);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwdMsg(null);
    if (newPassword.length < 8) {
      setPwdMsg({ type: 'err', text: 'Password must be at least 8 characters long.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwdMsg({ type: 'err', text: 'Passwords do not match.' });
      return;
    }
    setPwdBusy(true);
    try {
      const res = await fetch('/api/auth/password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ newPassword }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not update password.');
      setNewPassword('');
      setConfirmPassword('');
      setPwdMsg({ type: 'ok', text: 'Password updated successfully.' });
    } catch (err) {
      setPwdMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Password update failed.',
      });
    } finally {
      setPwdBusy(false);
    }
  };

  const handleLogout = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } finally {
      router.push('/login');
      router.refresh();
    }
  };

  return (
    <div className="px-4 pt-4 pb-8">
      <header className="mb-4">
        <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          Settings
        </h1>
        <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
          Deepak Electronics — Business, Print, Data &amp; Account Preferences
        </p>
      </header>

      {banner && (
        <div
          role="status"
          className={`mb-4 rounded-xl border px-3.5 py-2.5 text-sm font-medium ${
            banner.type === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-300'
              : 'border-red-200 bg-red-50 text-red-700 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300'
          }`}
        >
          {banner.text}
        </div>
      )}

      <form onSubmit={handleSaveSettings} className="space-y-4">
        {/* 1. Business Settings */}
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <h2 className="mb-3 text-sm font-bold text-slate-900 dark:text-slate-100">
            Business Settings
          </h2>
          <div className="space-y-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">
                Business Name
              </label>
              <input
                type="text"
                value={draft.business_name}
                onChange={(e) => setDraft({ ...draft, business_name: e.target.value })}
                maxLength={120}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 dark:border-slate-700 dark:bg-slate-800"
              />
            </div>

            <label className="flex min-h-[42px] cursor-pointer items-center justify-between gap-3 rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-800">
              <div>
                <div className="text-sm font-medium">Show Business Name on Printed Estimate</div>
                <div className="text-xs text-slate-500">Off by default to match reference A5 format</div>
              </div>
              <input
                type="checkbox"
                checked={draft.show_business_name_on_estimate}
                onChange={(e) =>
                  setDraft({ ...draft, show_business_name_on_estimate: e.target.checked })
                }
                className="h-5 w-5 accent-blue-600"
              />
            </label>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">
                  Estimate Heading
                </label>
                <input
                  type="text"
                  value={draft.default_estimate_heading}
                  onChange={(e) =>
                    setDraft({ ...draft, default_estimate_heading: e.target.value })
                  }
                  maxLength={60}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 dark:border-slate-700 dark:bg-slate-800"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">
                  Default Unit
                </label>
                <select
                  value={draft.default_unit}
                  onChange={(e) => setDraft({ ...draft, default_unit: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 dark:border-slate-700 dark:bg-slate-800"
                >
                  {AVAILABLE_UNITS.map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 rounded-xl bg-slate-50 p-3 text-xs dark:bg-slate-800/60">
              <div>
                <div className="text-slate-500">Date Format</div>
                <div className="font-semibold">{draft.date_format}</div>
              </div>
              <div>
                <div className="text-slate-500">Time Format</div>
                <div className="font-semibold">12-Hour AM/PM</div>
              </div>
              <div>
                <div className="text-slate-500">Timezone</div>
                <div className="font-semibold">{draft.timezone}</div>
              </div>
            </div>
          </div>
        </section>

        {/* 2. Estimate & Print Settings */}
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Estimate &amp; A5 Print Settings
            </h2>
            <button
              type="button"
              disabled={resetting}
              onClick={handleResetPrintSettings}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              {resetting ? 'Resetting…' : 'Reset Print Settings'}
            </button>
          </div>

          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-50 p-3 text-xs dark:bg-slate-800/60">
              <div>
                <div className="text-slate-500">Paper Size</div>
                <div className="font-semibold">A5 (148 mm × 210 mm)</div>
              </div>
              <div>
                <div className="text-slate-500">Orientation</div>
                <div className="font-semibold">Portrait (White B&amp;W)</div>
              </div>
            </div>

            <div className="space-y-2">
              <label className="flex min-h-[42px] cursor-pointer items-center justify-between rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-800">
                <span className="text-sm font-medium">Show Estimate Reference Number</span>
                <input
                  type="checkbox"
                  checked={draft.show_estimate_number}
                  onChange={(e) => setDraft({ ...draft, show_estimate_number: e.target.checked })}
                  className="h-5 w-5 accent-blue-600"
                />
              </label>

              <label className="flex min-h-[42px] cursor-pointer items-center justify-between rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-800">
                <span className="text-sm font-medium">Show Day of Week</span>
                <input
                  type="checkbox"
                  checked={draft.show_day}
                  onChange={(e) => setDraft({ ...draft, show_day: e.target.checked })}
                  className="h-5 w-5 accent-blue-600"
                />
              </label>

              <label className="flex min-h-[42px] cursor-pointer items-center justify-between rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-800">
                <span className="text-sm font-medium">Show Time</span>
                <input
                  type="checkbox"
                  checked={draft.show_time}
                  onChange={(e) => setDraft({ ...draft, show_time: e.target.checked })}
                  className="h-5 w-5 accent-blue-600"
                />
              </label>

              <label className="flex min-h-[42px] cursor-pointer items-center justify-between rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-800">
                <span className="text-sm font-medium">Compact Print Row Spacing</span>
                <input
                  type="checkbox"
                  checked={draft.compact_print_spacing}
                  onChange={(e) =>
                    setDraft({ ...draft, compact_print_spacing: e.target.checked })
                  }
                  className="h-5 w-5 accent-blue-600"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">
                  Estimate Prefix
                </label>
                <input
                  type="text"
                  value={draft.estimate_number_prefix}
                  onChange={(e) =>
                    setDraft({ ...draft, estimate_number_prefix: e.target.value })
                  }
                  maxLength={15}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">
                  PDF Filename Pattern
                </label>
                <input
                  type="text"
                  value={draft.pdf_filename_pattern}
                  onChange={(e) => setDraft({ ...draft, pdf_filename_pattern: e.target.value })}
                  maxLength={80}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="mt-4 inline-flex min-h-[46px] w-full items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            <Save className="h-4 w-4" />
            {saving ? 'Saving Settings…' : 'Save Business & Print Settings'}
          </button>
        </section>
      </form>

      {/* 3. Data Management */}
      <section className="mt-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <h2 className="mb-3 text-sm font-bold text-slate-900 dark:text-slate-100">
          Data Management
        </h2>

        <div className="mb-3 grid grid-cols-2 gap-2.5 text-center">
          <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
            <div className="text-xl font-bold text-blue-700 dark:text-sky-400">
              {stats.inventoryCount.toLocaleString()}
            </div>
            <div className="text-xs text-slate-500">Inventory Items</div>
          </div>
          <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
            <div className="text-xl font-bold text-emerald-600 dark:text-emerald-400">
              {stats.savedEstimateCount.toLocaleString()}
            </div>
            <div className="text-xs text-slate-500">Saved Estimates</div>
          </div>
        </div>

        <div className="grid gap-2 sm:grid-cols-2">
          <button
            type="button"
            disabled={exportBusy !== null}
            onClick={() => handleExportInventory('xlsx')}
            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          >
            <Download className="h-4 w-4 text-blue-600" />
            {exportBusy === 'inv-xlsx' ? 'Exporting…' : 'Export Inventory (.xlsx)'}
          </button>
          <button
            type="button"
            disabled={exportBusy !== null}
            onClick={() => handleExportInventory('csv')}
            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          >
            <Download className="h-4 w-4 text-blue-600" />
            {exportBusy === 'inv-csv' ? 'Exporting…' : 'Export Inventory (.csv)'}
          </button>
          <button
            type="button"
            disabled={exportBusy !== null}
            onClick={handleExportEstimatesBackup}
            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          >
            <Download className="h-4 w-4 text-emerald-600" />
            {exportBusy === 'est-json' ? 'Exporting…' : 'Export Estimates Backup (.json)'}
          </button>
          <button
            type="button"
            onClick={() => setImportOpen(true)}
            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          >
            <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
            Import Inventory
          </button>
        </div>
      </section>

      {/* 4. Appearance */}
      <section className="mt-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <h2 className="mb-1 text-sm font-bold text-slate-900 dark:text-slate-100">Appearance</h2>
        <p className="mb-3 text-xs text-slate-500 dark:text-slate-400">
          Printed estimates and downloaded A5 PDFs always use a crisp white background regardless of app theme.
        </p>
        <div className="grid grid-cols-3 gap-2">
          {(
            [
              { value: 'light', label: 'Light', icon: Sun },
              { value: 'dark', label: 'Dark', icon: Moon },
              { value: 'system', label: 'System', icon: Monitor },
            ] as const
          ).map(({ value, label, icon: Icon }) => {
            const active = draft.appearance_theme === value;
            return (
              <button
                key={value}
                type="button"
                onClick={() => handleThemeChange(value)}
                className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold ${
                  active
                    ? 'border-blue-600 bg-blue-50 text-blue-700 dark:bg-sky-950/60 dark:text-sky-300'
                    : 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300'
                }`}
              >
                <Icon className="h-4 w-4" />
                {label}
              </button>
            );
          })}
        </div>
      </section>

      {/* 5. Account & Security */}
      <section className="mt-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <h2 className="mb-3 text-sm font-bold text-slate-900 dark:text-slate-100">Account</h2>

        <div className="mb-4 rounded-xl bg-slate-50 px-3.5 py-2.5 text-sm dark:bg-slate-800/60">
          <div className="text-xs text-slate-500">Signed-in Administrator</div>
          <div className="font-semibold text-slate-900 dark:text-slate-100">{adminEmail}</div>
        </div>

        <form onSubmit={handleChangePassword} className="mb-4 space-y-2.5 border-b border-slate-100 pb-4 dark:border-slate-800">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
            <KeyRound className="h-3.5 w-3.5" /> Change Password
          </div>
          {pwdMsg && (
            <div
              className={`rounded-xl px-3 py-2 text-xs font-medium ${
                pwdMsg.type === 'ok'
                  ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                  : 'bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300'
              }`}
            >
              {pwdMsg.text}
            </div>
          )}
          <input
            type="password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="New password (min 8 characters)"
            autoComplete="new-password"
            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 dark:border-slate-700 dark:bg-slate-800"
          />
          <input
            type="password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Confirm new password"
            autoComplete="new-password"
            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 dark:border-slate-700 dark:bg-slate-800"
          />
          <button
            type="submit"
            disabled={pwdBusy || !newPassword}
            className="min-h-[44px] w-full rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-100 dark:hover:bg-slate-800"
          >
            {pwdBusy ? 'Updating Password…' : 'Update Password'}
          </button>
        </form>

        <button
          type="button"
          disabled={loggingOut}
          onClick={handleLogout}
          className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-red-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
        >
          <LogOut className="h-4 w-4" />
          {loggingOut ? 'Signing Out…' : 'Sign Out'}
        </button>
      </section>

      <ImportWizardModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onImportComplete={refreshStats}
      />
    </div>
  );
}
