import React from 'react';
import { LoginForm } from './LoginForm';

export const dynamic = 'force-dynamic';

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const params = await searchParams;

  let initialError: string | undefined;
  if (params.error === 'unauthorized') {
    initialError =
      'Access denied. Your account is not in the authorized administrators allowlist.';
  } else if (params.error === 'session_expired') {
    initialError = 'Your session has expired. Please sign in again.';
  }

  return (
    <main className="flex min-h-[100dvh] flex-col items-center justify-center bg-slate-50 px-4 py-10 dark:bg-slate-950">
      <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-900 text-xl font-bold tracking-tight text-white shadow-sm ring-2 ring-sky-400/40 dark:bg-slate-800">
            DE
          </div>
          <h1 className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Deepak Electronics
          </h1>
          <p className="mt-0.5 text-xs font-medium text-slate-500 dark:text-slate-400">
            Inventory &amp; Estimate Manager
          </p>
        </div>

        <LoginForm initialError={initialError} />

        <p className="mt-5 text-center text-xs text-slate-400 dark:text-slate-500">
          Private business access only. Public registration is disabled.
        </p>
      </div>
    </main>
  );
}
