import React, { useState } from 'react';
import { AlertCircle, ShieldCheck } from 'lucide-react';
import { PersistedStoreState } from '../types/inventory';

interface FirstAdminSetupProps {
  initialState: PersistedStoreState;
  onSetup: (
    name: string,
    username: string,
    password: string,
    initialState: PersistedStoreState,
    setupToken?: string
  ) => Promise<void>;
}

export const FirstAdminSetup: React.FC<FirstAdminSetupProps> = ({ initialState, onSetup }) => {
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [setupToken, setSetupToken] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    if (name.trim().length < 2 || username.trim().length < 3 || /\s/.test(username.trim())) {
      setError('Enter your name and a username with at least 3 characters and no spaces.');
      return;
    }
    if (password.length < 12) {
      setError('Choose a password with at least 12 characters.');
      return;
    }
    if (password !== confirmation) {
      setError('The passwords do not match.');
      return;
    }
    setSaving(true);
    try {
      await onSetup(name.trim(), username.trim().toLowerCase(), password, initialState, setupToken);
    } catch (setupError) {
      setError(setupError instanceof Error ? setupError.message : 'Unable to create the admin account.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <main className="min-h-screen bg-[#f4f6f9] flex items-center justify-center p-4">
      <form onSubmit={submit} className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-7 shadow-lg space-y-4">
        <div className="w-12 h-12 rounded-lg bg-[#0B1220] text-white flex items-center justify-center">
          <ShieldCheck className="w-6 h-6" />
        </div>
        <div>
          <p className="text-[11px] font-semibold text-red-700 uppercase tracking-wider">Mpee Kitchenette ERP</p>
          <h1 className="mt-1 text-xl font-semibold text-slate-900">Create the first administrator</h1>
          <p className="mt-2 text-sm text-slate-600">
            Complete this one-time step to secure the ERP. When setting up a hosted deployment, enter the initial administrator setup token configured on the server.
          </p>
        </div>
        {error && (
          <div className="p-3 bg-red-50 border border-red-200 rounded-md flex items-start gap-2 text-sm text-red-800">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}
        <label className="block text-xs font-medium text-slate-700">
          Admin name
          <input required minLength={2} value={name} onChange={(event) => setName(event.target.value)} className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-md" autoComplete="name" />
        </label>
        <label className="block text-xs font-medium text-slate-700">
          Admin username
          <input required minLength={3} value={username} onChange={(event) => setUsername(event.target.value)} className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-md" autoComplete="username" />
        </label>
        <label className="block text-xs font-medium text-slate-700">
          Password (minimum 12 characters)
          <input required minLength={12} type="password" value={password} onChange={(event) => setPassword(event.target.value)} className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-md" autoComplete="new-password" />
        </label>
        <label className="block text-xs font-medium text-slate-700">
          Confirm password
          <input required minLength={12} type="password" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-md" autoComplete="new-password" />
        </label>
        <label className="block text-xs font-medium text-slate-700">
          Hosted setup token (leave blank for local setup)
          <input type="password" value={setupToken} onChange={(event) => setSetupToken(event.target.value)} className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-md" autoComplete="off" />
        </label>
        <button disabled={saving} className="w-full py-2.5 text-sm font-semibold text-white bg-red-700 hover:bg-red-800 disabled:opacity-60 rounded-md">
          {saving ? 'Creating admin…' : 'Create Admin & Secure ERP'}
        </button>
      </form>
    </main>
  );
};
