import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Cloud,
  CloudOff,
  Loader2,
  LogOut,
  Pencil,
  RefreshCw,
  RotateCcw,
} from 'lucide-react';
import { DriveSyncStatus, DriveUserInfo } from '../types/report';

interface GoogleDriveSyncBadgeProps {
  status: DriveSyncStatus;
  user?: DriveUserInfo;
  lastSyncedLabel?: string;
  pendingCount: number;
  tourFolderName: string;
  defaultTourFolderName: string;
  isCustomFolderName: boolean;
  rootFolderName: string;
  errorMessage?: string | null;
  onConnectOrReconnect: () => void;
  onSyncNow: () => void;
  onDisconnect: () => void;
  onSetFolderName: (folderName: string) => void;
  onResetFolderName: () => void;
}

const GoogleGLogo: React.FC<{ className?: string }> = ({ className = 'h-3.5 w-3.5' }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <path
      fill="#4285F4"
      d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
    />
    <path
      fill="#34A853"
      d="M12 24c3.3 0 6.08-1.09 8.1-2.96l-3.88-3.05c-1.1.74-2.51 1.18-4.22 1.18-3.25 0-6-2.19-6.98-5.14H1.01v3.14C3.05 21.22 7.22 24 12 24Z"
    />
    <path
      fill="#FBBC05"
      d="M5.02 14.03c-.25-.74-.39-1.54-.39-2.36 0-.82.14-1.62.39-2.36V6.17H1.01C.37 7.45 0 8.88 0 11.67c0 2.79.37 4.22 1.01 5.5l4.01-3.14Z"
    />
    <path
      fill="#EA4335"
      d="M12 4.75c1.79 0 3.4.62 4.67 1.82l3.5-3.5C18.07 1.19 15.3 0 12 0 7.22 0 3.05 2.78 1.01 6.83l4.01 3.14C6 6.94 8.75 4.75 12 4.75Z"
    />
  </svg>
);

export const GoogleDriveSyncBadge: React.FC<GoogleDriveSyncBadgeProps> = ({
  status,
  user,
  lastSyncedLabel,
  pendingCount,
  tourFolderName,
  defaultTourFolderName,
  isCustomFolderName,
  rootFolderName,
  errorMessage,
  onConnectOrReconnect,
  onSyncNow,
  onDisconnect,
  onSetFolderName,
  onResetFolderName,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [isEditingFolder, setIsEditingFolder] = useState(false);
  const [folderDraftInput, setFolderDraftInput] = useState(tourFolderName);

  useEffect(() => {
    if (!isEditingFolder) {
      setFolderDraftInput(tourFolderName);
    }
  }, [tourFolderName, isEditingFolder]);

  const label = (() => {
    switch (status) {
      case 'disconnected':
        return 'Kết nối Google Drive';
      case 'syncing':
        return 'Đang đồng bộ Drive...';
      case 'synced':
        return lastSyncedLabel
          ? `✓ Đã đồng bộ Drive (${lastSyncedLabel})`
          : '✓ Đã đồng bộ Drive';
      case 'offline_queued':
        return `Chờ có mạng để đồng bộ (${pendingCount} mục)`;
      case 'token_expired':
        return 'Phiên Drive hết hạn — Bấm để kết nối lại';
    }
  })();

  const buttonClasses = (() => {
    switch (status) {
      case 'token_expired':
        return 'border-amber-400 bg-amber-50 text-amber-900 hover:bg-amber-100 dark:border-amber-600/80 dark:bg-amber-950/60 dark:text-amber-200 dark:hover:bg-amber-950';
      case 'offline_queued':
        return 'border-slate-300 bg-slate-100 text-slate-700 hover:bg-slate-200 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700';
      case 'syncing':
        return 'border-sky-300 bg-sky-50 text-sky-800 hover:bg-sky-100 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-200 dark:hover:bg-sky-950';
      case 'synced':
        return 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800/80 dark:bg-emerald-950/40 dark:text-emerald-300 dark:hover:bg-emerald-950/70';
      case 'disconnected':
      default:
        return 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700';
    }
  })();

  const handlePrimaryClick = () => {
    if (status === 'disconnected' || status === 'token_expired') {
      // Must execute directly inside user click so GIS popup is never blocked
      setIsOpen(false);
      onConnectOrReconnect();
      return;
    }
    setIsOpen((prev) => {
      const next = !prev;
      if (!next) setIsEditingFolder(false);
      return next;
    });
  };

  const handleSaveFolderName = () => {
    onSetFolderName(folderDraftInput);
    setIsEditingFolder(false);
  };

  return (
    <div className="relative shrink-0">
      <button
        type="button"
        onClick={handlePrimaryClick}
        className={`inline-flex max-w-[165px] items-center gap-1.5 rounded-md border px-2 py-1.5 text-[11px] font-medium transition-colors sm:max-w-none sm:px-2.5 sm:text-xs ${buttonClasses}`}
        title={`${label} · Thư mục Drive: ${rootFolderName}/${tourFolderName}`}
      >
        {status === 'disconnected' && <GoogleGLogo className="h-3.5 w-3.5 shrink-0" />}
        {status === 'syncing' && (
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-sky-600 dark:text-sky-400" />
        )}
        {status === 'synced' && (
          <Cloud className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
        )}
        {status === 'offline_queued' && (
          <CloudOff className="h-3.5 w-3.5 shrink-0 text-slate-500 dark:text-slate-400" />
        )}
        {status === 'token_expired' && (
          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
        )}
        <span className="truncate whitespace-nowrap">{label}</span>
      </button>

      {isOpen && status !== 'disconnected' && status !== 'token_expired' && (
        <>
          <div
            className="fixed inset-0 z-30 bg-slate-950/25 sm:bg-transparent"
            onClick={() => {
              setIsOpen(false);
              setIsEditingFolder(false);
            }}
          />
          <div className="fixed inset-x-3 top-16 z-40 mx-auto w-auto max-w-sm rounded-lg border border-slate-200 bg-white p-3.5 text-xs shadow-xl sm:absolute sm:inset-x-auto sm:top-full sm:right-0 sm:mx-0 sm:mt-1.5 sm:w-80 sm:max-w-[calc(100vw-1.5rem)] dark:border-slate-700 dark:bg-slate-900">
            <div className="flex items-start gap-2.5 border-b border-slate-100 pb-2.5 dark:border-slate-800">
              {user?.photoLink ? (
                <img
                  src={user.photoLink}
                  alt={user.displayName || 'Google account'}
                  referrerPolicy="no-referrer"
                  className="h-8 w-8 shrink-0 rounded-full border border-slate-200 object-cover dark:border-slate-700"
                />
              ) : (
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-800">
                  <GoogleGLogo className="h-4 w-4" />
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="truncate font-semibold text-slate-900 dark:text-slate-100">
                  {user?.displayName || 'Tài khoản Google Drive'}
                </div>
                {user?.emailAddress && (
                  <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                    {user.emailAddress}
                  </div>
                )}
                <div className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                  <Check className="h-3 w-3 shrink-0" />
                  <span>Chỉ truy cập tệp do ứng dụng tạo</span>
                </div>
              </div>
            </div>

            <div className="space-y-2 py-2.5 text-[11px] text-slate-600 dark:text-slate-300">
              <div className="rounded-md border border-slate-200/80 bg-slate-50/80 p-2 dark:border-slate-800 dark:bg-slate-950/60">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-slate-500 dark:text-slate-400">
                    Thư mục lưu Drive:
                  </span>
                  {!isEditingFolder && (
                    <button
                      type="button"
                      onClick={() => {
                        setFolderDraftInput(tourFolderName);
                        setIsEditingFolder(true);
                      }}
                      className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-slate-600 hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
                    >
                      <Pencil className="h-3 w-3" />
                      <span>Đổi tên</span>
                    </button>
                  )}
                </div>

                {!isEditingFolder ? (
                  <div className="font-mono-tabular mt-1 break-all font-semibold text-slate-800 dark:text-slate-100">
                    \{rootFolderName}\{tourFolderName}
                  </div>
                ) : (
                  <div className="mt-1.5 space-y-2">
                    <div className="text-[10px] text-slate-400 dark:text-slate-500">
                      \{rootFolderName}\
                    </div>
                    <input
                      type="text"
                      value={folderDraftInput}
                      onChange={(e) => setFolderDraftInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleSaveFolderName();
                        } else if (e.key === 'Escape') {
                          e.preventDefault();
                          setIsEditingFolder(false);
                        }
                      }}
                      placeholder={defaultTourFolderName}
                      autoFocus
                      className="font-mono-tabular w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-xs font-medium text-slate-900 focus:border-slate-900 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:focus:border-slate-400"
                    />
                    <div className="text-[10px] text-slate-500 dark:text-slate-400">
                      Mặc định: <span className="font-mono-tabular">{defaultTourFolderName}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={handleSaveFolderName}
                        className="rounded bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
                      >
                        Lưu tên
                      </button>
                      {isCustomFolderName && (
                        <button
                          type="button"
                          onClick={() => {
                            onResetFolderName();
                            setIsEditingFolder(false);
                          }}
                          className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                        >
                          <RotateCcw className="h-3 w-3" />
                          <span>Mặc định</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setIsEditingFolder(false)}
                        className="rounded px-2 py-1 text-[11px] text-slate-500 hover:bg-slate-200/60 dark:text-slate-400 dark:hover:bg-slate-800"
                      >
                        Hủy
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <div>
                <span className="text-slate-400 dark:text-slate-500">Trạng thái:</span>{' '}
                <span className="font-medium text-slate-800 dark:text-slate-200">
                  {label}
                </span>
              </div>
              {pendingCount > 0 && (
                <div>
                  <span className="text-slate-400 dark:text-slate-500">Hàng đợi đồng bộ:</span>{' '}
                  <span className="font-mono-tabular font-semibold text-amber-700 dark:text-amber-300">
                    {pendingCount} mục
                  </span>
                </div>
              )}
              {errorMessage && (
                <div className="rounded bg-red-50 px-2 py-1 text-[11px] text-red-700 dark:bg-red-950/40 dark:text-red-300">
                  {errorMessage}
                </div>
              )}
              {status === 'offline_queued' && (
                <div className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] leading-relaxed text-slate-600 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-300">
                  Ảnh &amp; lỗi đã lưu an toàn trên máy. Khi có Wi-Fi/4G trở lại, ứng dụng sẽ tự tải phần còn thiếu lên Drive (không tải trùng ảnh cũ).
                </div>
              )}
            </div>

            <div className="flex flex-col gap-1.5 border-t border-slate-100 pt-2 dark:border-slate-800">
              <button
                type="button"
                disabled={status === 'syncing'}
                onClick={() => {
                  setIsOpen(false);
                  onSyncNow();
                }}
                className="flex w-full items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${status === 'syncing' ? 'animate-spin' : ''}`} />
                <span>Lưu lên Google Drive ngay</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsOpen(false);
                  setIsEditingFolder(false);
                  onDisconnect();
                }}
                className="flex w-full items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Ngắt kết nối Google Drive</span>
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
