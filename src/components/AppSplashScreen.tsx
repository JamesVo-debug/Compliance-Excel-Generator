import React, { useEffect, useState } from 'react';
import { ClipboardCheck } from 'lucide-react';

interface AppSplashScreenProps {
  isDataReady: boolean;
}

export const AppSplashScreen: React.FC<AppSplashScreenProps> = ({ isDataReady }) => {
  const [minDelayElapsed, setMinDelayElapsed] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setMinDelayElapsed(true);
    }, 950);
    return () => window.clearTimeout(timer);
  }, []);

  const shouldFadeOut = dismissed || (isDataReady && minDelayElapsed);
  const [isUnmounted, setIsUnmounted] = useState(false);

  useEffect(() => {
    if (!shouldFadeOut) return;
    const t = window.setTimeout(() => setIsUnmounted(true), 320);
    return () => window.clearTimeout(t);
  }, [shouldFadeOut]);

  if (isUnmounted) return null;

  return (
    <div
      onClick={() => {
        if (isDataReady) setDismissed(true);
      }}
      role="status"
      aria-live="polite"
      className={`fixed inset-0 z-[100] flex flex-col items-center justify-between bg-slate-50 px-6 py-10 text-slate-900 transition-opacity duration-300 dark:bg-slate-950 dark:text-slate-100 ${
        shouldFadeOut ? 'pointer-events-none opacity-0' : 'opacity-100'
      }`}
    >
      <div />

      <div className="flex max-w-sm flex-col items-center text-center">
        <div className="mb-5 flex h-16 w-16 items-center justify-center rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <ClipboardCheck className="h-8 w-8 text-emerald-600 dark:text-emerald-400" />
        </div>

        <span className="mb-2 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold tracking-wide text-emerald-800 dark:border-emerald-900/70 dark:bg-emerald-950/60 dark:text-emerald-300">
          Phiên bản Tiếng Việt
        </span>

        <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl dark:text-slate-100">
          DT Factory Tour Companion
        </h1>

        <p className="mt-1.5 text-xs text-slate-500 sm:text-sm dark:text-slate-400">
          Ứng dụng hỗ trợ kiểm tra &amp; lập báo cáo nhà xưởng
        </p>

        {/* Subtle progress bar */}
        <div className="mt-6 h-1 w-44 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
          <div
            className={`h-full rounded-full bg-emerald-600 transition-all duration-700 ease-out dark:bg-emerald-400 ${
              isDataReady ? 'w-full' : 'w-2/3'
            }`}
          />
        </div>

        <p className="mt-2.5 text-[11px] text-slate-400 dark:text-slate-500">
          {isDataReady ? 'Sẵn sàng làm việc' : 'Đang nạp dữ liệu biên bản...'}
        </p>
      </div>

      <div className="text-center text-xs text-slate-500 dark:text-slate-400">
        <div>
          Composed and Designed by{' '}
          <span className="font-semibold text-slate-800 dark:text-slate-200">Tân Võ</span>
        </div>
        <div className="mt-0.5 text-[11px] text-slate-400 dark:text-slate-500">
          James.vo@dtuniforms.com
        </div>
      </div>
    </div>
  );
};
