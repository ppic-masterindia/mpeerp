import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Database,
  Download,
  FileSpreadsheet,
  HardDriveDownload,
  HardDriveUpload,
  Lock,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { PersistedStoreState, Role } from '../types/inventory';
import { resolveRoles } from '../utils/accessControl';
import {
  DEFAULT_PO_RETENTION_MONTHS,
  StorageStats,
  exportFullStoreWorkbookExcel,
  exportMaterialsExcel,
  exportStoreBackupJson,
  exportTransactionsExcel,
  formatBytes,
  formatNumber,
  formatTimestamp,
  getPoEffectiveDateIso,
  getPoRetentionCutoffIso,
  getStorageStats,
  parseStoreBackupJson,
} from '../utils/storage';

interface SettingsPanelProps {
  role: Role;
  roles?: Role[];
  storeState: PersistedStoreState;
  onRestoreBackup: (restored: PersistedStoreState) => Promise<void>;
  onRequestReset: () => void;
  onRequestClearAllData: () => void;
  onRunPoCleanup?: () => void;
  onUpdatePoRetentionPolicy?: (patch: {
    poAutoDeleteEnabled?: boolean;
    poRetentionMonths?: number;
  }) => void;
}

export const SettingsPanel: React.FC<SettingsPanelProps> = ({
  role,
  roles,
  storeState,
  onRestoreBackup,
  onRequestReset,
  onRequestClearAllData,
  onRunPoCleanup,
  onUpdatePoRetentionPolicy,
}) => {
  const { materials, transactions, users, purchaseOrders } = storeState;
  const retentionMonths = storeState.poRetentionMonths ?? DEFAULT_PO_RETENTION_MONTHS;
  const autoDeleteEnabled = storeState.poAutoDeleteEnabled !== false;
  const retentionCutoffIso = getPoRetentionCutoffIso(retentionMonths);
  const expiredPoCount = purchaseOrders.filter(
    (po) => getPoEffectiveDateIso(po) < retentionCutoffIso
  ).length;
  const retainedPoCount = purchaseOrders.length - expiredPoCount;
  const backupInputRef = useRef<HTMLInputElement | null>(null);
  const [storageStats, setStorageStats] = useState<StorageStats | null>(null);
  const [backupMessage, setBackupMessage] = useState<{
    kind: 'success' | 'error';
    text: string;
  } | null>(null);
  const [isRestoring, setIsRestoring] = useState(false);

  useEffect(() => {
    let active = true;
    getStorageStats().then((stats) => {
      if (active) setStorageStats(stats);
    });
    return () => {
      active = false;
    };
  }, [materials.length, transactions.length]);

  if (!resolveRoles(role, roles).includes('admin')) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-8 max-w-2xl">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-md bg-slate-100 border border-slate-200 flex items-center justify-center shrink-0">
            <Lock className="w-5 h-5 text-slate-600" />
          </div>
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              Admin Clearance Required · System Settings
            </h2>
            <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
              Store Excel exports, database backups, and factory dataset resets are restricted to
              Admin users.
            </p>
          </div>
        </div>
      </div>
    );
  }

  const handleBackupFileChange = async (file: File | undefined) => {
    if (!file) return;
    setBackupMessage(null);
    setIsRestoring(true);
    try {
      const text = await file.text();
      const parsed = parseStoreBackupJson(text, {
        activeRole: storeState.activeRole,
        activeUserId: storeState.activeUserId,
      });
      if (!parsed.ok) {
        setBackupMessage({ kind: 'error', text: parsed.error });
        return;
      }
      await onRestoreBackup(parsed.state);
      setBackupMessage({
        kind: 'success',
        text: `Restored ${formatNumber(parsed.state.materials.length)} materials and ${formatNumber(
          parsed.state.transactions.length
        )} transactions from ${file.name}.`,
      });
    } catch {
      setBackupMessage({ kind: 'error', text: 'Unable to read the selected backup file.' });
    } finally {
      setIsRestoring(false);
      if (backupInputRef.current) backupInputRef.current.value = '';
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      {/* Shared ERP Server Storage & JSON Backup */}
      <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-md bg-slate-100 border border-slate-200 flex items-center justify-center shrink-0">
              <Database className="w-4 h-4 text-slate-700" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Shared ERP Server Database
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Stores ERP records and operator accounts on the host computer so authorized users
                can access the same data from other devices.
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-md">
            <div className="text-[11px] font-medium text-slate-500">Registered Materials</div>
            <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-slate-900">
              {formatNumber(materials.length)}
            </div>
          </div>
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-md">
            <div className="text-[11px] font-medium text-slate-500">Ledger Transactions</div>
            <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-slate-900">
              {formatNumber(transactions.length)}
            </div>
          </div>
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-md">
            <div className="text-[11px] font-medium text-slate-500">Operator Accounts</div>
            <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-slate-900">
              {formatNumber(users.length)}
            </div>
          </div>
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-md">
            <div className="text-[11px] font-medium text-slate-500">
              {storageStats?.engine || 'ERP Server'} Usage
            </div>
            <div className="mt-1 text-sm font-semibold font-mono tabular-nums text-slate-900">
              {storageStats ? formatBytes(storageStats.usageBytes) : '—'}
            </div>
            <div className="text-[11px] font-mono text-slate-500 truncate mt-0.5">
              {storageStats?.quotaBytes
                ? `of ${formatBytes(storageStats.quotaBytes)}`
                : 'High-capacity storage'}
            </div>
          </div>
        </div>

        <div className="pt-2 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-slate-500">
            Create a portable JSON snapshot of huge datasets for archival or moving between PCs.
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <input
              ref={backupInputRef}
              type="file"
              accept=".json,application/json"
              onChange={(e) => handleBackupFileChange(e.target.files?.[0])}
              className="hidden"
              aria-label="Restore full store JSON backup"
            />
            <button
              type="button"
              onClick={() => exportStoreBackupJson(storeState)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap"
            >
              <HardDriveDownload className="w-3.5 h-3.5" />
              <span>Export Full Backup (.json)</span>
            </button>
            <button
              type="button"
              disabled={isRestoring}
              onClick={() => backupInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap disabled:opacity-50"
            >
              <HardDriveUpload className="w-3.5 h-3.5" />
              <span>{isRestoring ? 'Restoring...' : 'Restore Backup (.json)'}</span>
            </button>
          </div>
        </div>

        {backupMessage && (
          <div
            className={`p-3 rounded-md border flex items-start gap-2 text-xs ${
              backupMessage.kind === 'error'
                ? 'bg-red-50 border-red-200 text-red-800'
                : 'bg-emerald-50 border-emerald-200 text-emerald-900'
            }`}
          >
            {backupMessage.kind === 'error' ? (
              <AlertCircle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
            )}
            <span>{backupMessage.text}</span>
          </div>
        )}
      </div>

      <div className="bg-white border border-slate-200 rounded-lg p-6">
        <h2 className="text-base font-semibold text-slate-900">
          Store Data Exports (Excel Only)
        </h2>
        <p className="text-xs text-slate-600 mt-1">
          Export master stock balances, valuation, Bloc Loc rejected quantities, and chronological
          transaction ledgers strictly as Excel (.xlsx) workbooks.
        </p>

        <div className="mt-5 grid grid-cols-1 sm:grid-cols-3 gap-4">
          <button
            type="button"
            onClick={() => exportMaterialsExcel(materials, true)}
            className="flex items-center justify-between gap-3 p-4 bg-slate-50 border border-slate-200 rounded-md hover:border-slate-300 hover:bg-slate-100/70 transition-colors text-left"
          >
            <div>
              <div className="text-sm font-medium text-slate-900">
                Master Stock Excel (.xlsx)
              </div>
              <div className="text-xs text-slate-500 mt-0.5">
                Current stock, unit rates, values &amp; Bloc Loc
              </div>
            </div>
            <Download className="w-4 h-4 text-slate-600 shrink-0" />
          </button>

          <button
            type="button"
            onClick={() => exportTransactionsExcel(transactions)}
            className="flex items-center justify-between gap-3 p-4 bg-slate-50 border border-slate-200 rounded-md hover:border-slate-300 hover:bg-slate-100/70 transition-colors text-left"
          >
            <div>
              <div className="text-sm font-medium text-slate-900">
                Audit Ledger Excel (.xlsx)
              </div>
              <div className="text-xs text-slate-500 mt-0.5">
                All inward, outward, Bloc Loc &amp; return logs
              </div>
            </div>
            <Download className="w-4 h-4 text-slate-600 shrink-0" />
          </button>

          <button
            type="button"
            onClick={() => exportFullStoreWorkbookExcel(materials, transactions)}
            className="flex items-center justify-between gap-3 p-4 bg-emerald-50/70 border border-emerald-200 rounded-md hover:bg-emerald-50 hover:border-emerald-300 transition-colors text-left"
          >
            <div>
              <div className="text-sm font-medium text-emerald-950">
                Complete Workbook (.xlsx)
              </div>
              <div className="text-xs text-emerald-700 mt-0.5">
                Combined Master Stock + Audit Ledger sheets
              </div>
            </div>
            <FileSpreadsheet className="w-4 h-4 text-emerald-700 shrink-0" />
          </button>
        </div>
      </div>

      {/* PO PDF History Retention (5-Month Auto-Delete) */}
      <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              PO PDF History Retention (Cloud Space Optimization)
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Retains the last {retentionMonths} months of Purchase Orders and PO PDF history;
              older POs are automatically deleted while preserving latest material PO unit rates.
            </p>
          </div>
          {onUpdatePoRetentionPolicy && (
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer shrink-0 select-none">
              <input
                type="checkbox"
                checked={autoDeleteEnabled}
                onChange={(e) =>
                  onUpdatePoRetentionPolicy({ poAutoDeleteEnabled: e.target.checked })
                }
                className="w-4 h-4 rounded border-slate-300 text-slate-900 focus:ring-slate-700"
              />
              <span>Auto-Delete Older POs</span>
            </label>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-md">
            <div className="text-[11px] font-medium text-slate-500">Retention Window</div>
            <div className="mt-1">
              {onUpdatePoRetentionPolicy ? (
                <select
                  value={retentionMonths}
                  onChange={(e) =>
                    onUpdatePoRetentionPolicy({ poRetentionMonths: Number(e.target.value) })
                  }
                  aria-label="PO Retention Months"
                  className="text-sm font-semibold font-mono text-slate-900 bg-white border border-slate-300 rounded px-2 py-0.5 focus:outline-none focus:border-red-600"
                >
                  <option value={3}>3 Months</option>
                  <option value={5}>5 Months (Default)</option>
                  <option value={6}>6 Months</option>
                  <option value={12}>12 Months</option>
                </select>
              ) : (
                <span className="text-base font-semibold font-mono text-slate-900">
                  {retentionMonths} Months
                </span>
              )}
            </div>
          </div>
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-md">
            <div className="text-[11px] font-medium text-slate-500">Retention Cutoff Date</div>
            <div className="mt-1 text-sm font-semibold font-mono tabular-nums text-slate-900">
              {retentionCutoffIso}
            </div>
          </div>
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-md">
            <div className="text-[11px] font-medium text-slate-500">Active PO PDFs</div>
            <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-emerald-700">
              {formatNumber(retainedPoCount)}
            </div>
          </div>
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-md">
            <div className="text-[11px] font-medium text-slate-500">
              Expired (&gt;{retentionMonths} Mo)
            </div>
            <div
              className={`mt-1 text-lg font-semibold font-mono tabular-nums ${
                expiredPoCount > 0 ? 'text-amber-700' : 'text-slate-900'
              }`}
            >
              {formatNumber(expiredPoCount)}
            </div>
          </div>
        </div>

        <div className="pt-2 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-slate-500">
            {storeState.lastPoCleanupAt && typeof storeState.lastPoCleanupCount === 'number'
              ? `Last cleanup removed ${storeState.lastPoCleanupCount} expired PO(s) on ${formatTimestamp(
                  storeState.lastPoCleanupAt
                )}.`
              : `Auto-cleanup runs automatically on app load, refresh, and hourly checks when enabled.`}
          </div>
          {onRunPoCleanup && (
            <button
              type="button"
              onClick={onRunPoCleanup}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-amber-900 bg-amber-50 border border-amber-300 hover:bg-amber-100 rounded-md transition-colors whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>
                {expiredPoCount > 0
                  ? `Clean ${expiredPoCount} Expired PO(s) Now`
                  : 'Run PO Retention Check Now'}
              </span>
            </button>
          )}
        </div>
      </div>

      <div className="bg-white border border-red-200 rounded-lg p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h3 className="text-sm font-semibold text-red-900">
            Company Go-Live · Delete All Old Data
          </h3>
          <p className="text-xs text-slate-600 mt-0.5">
            Permanently wipes all old/demo materials, MPKS/MPKP/MPKW stock balances, audit logs,
            BOM items, and orders (keeps operator login accounts intact) so Admin can import fresh
            company data.
          </p>
        </div>
        <button
          type="button"
          onClick={onRequestClearAllData}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-red-700 hover:bg-red-800 rounded-md transition-colors whitespace-nowrap shrink-0"
        >
          <Trash2 className="w-4 h-4" />
          <span>Delete All Old Data</span>
        </button>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">
            Reset Store Data to Factory Baseline
          </h3>
          <p className="text-xs text-slate-600 mt-0.5">
            Restores the factory baseline on the shared ERP server.
          </p>
        </div>
        <button
          type="button"
          onClick={onRequestReset}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-red-700 bg-red-50 border border-red-200 rounded-md hover:bg-red-100 transition-colors whitespace-nowrap shrink-0"
        >
          <RotateCcw className="w-4 h-4" />
          <span>Reset Store Data</span>
        </button>
      </div>
    </div>
  );
};
