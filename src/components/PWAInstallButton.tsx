import React, { useState } from 'react';
import { Download, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="inline-flex items-center gap-1.5 rounded-md border border-emerald-300 bg-emerald-50 px-2.5 py-2 text-xs font-semibold whitespace-nowrap text-emerald-800 transition-colors hover:bg-emerald-100 sm:py-1.5 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 dark:hover:bg-emerald-900/60"
        title="Cài ứng dụng lên màn hình chính để chạy ổn định khi mất mạng"
      >
        <Download className="h-3.5 w-3.5" />
        <span>Cài App</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="inline-flex items-center gap-1.5 rounded-md border border-emerald-300 bg-emerald-50 px-2.5 py-2 text-xs font-semibold whitespace-nowrap text-emerald-800 transition-colors hover:bg-emerald-100 sm:py-1.5 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 dark:hover:bg-emerald-900/60"
          title="Lưu ứng dụng ra Màn hình chính iPhone"
        >
          <Smartphone className="h-3.5 w-3.5" />
          <span>Lưu ra iPhone</span>
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[1px]"
            role="dialog"
            aria-modal="true"
            aria-label="Hướng dẫn cài ứng dụng trên iPhone"
            onClick={() => setShowIOSGuide(false)}
          >
            <div
              className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-5 shadow-xl dark:border-slate-700 dark:bg-slate-900"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Smartphone className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
                  <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                    Lưu thành App trên iPhone
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                  aria-label="Đóng"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="mt-3 space-y-2.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                <p>
                  Mở trang này bằng <strong>Safari</strong> trên iPhone để lưu thành ứng dụng độc lập (chạy ngoại tuyến khi đi xưởng, tách biệt khỏi tab Safari):
                </p>
                <ol className="list-decimal space-y-1.5 pl-4 text-slate-800 dark:text-slate-200">
                  <li>
                    Bấm nút <Share className="mx-0.5 inline h-3.5 w-3.5 text-blue-600" /> <strong>Chia sẻ (Share)</strong> ở thanh dưới cùng Safari.
                  </li>
                  <li>
                    Cuộn xuống và chọn <strong>Thêm vào MH chính (Add to Home Screen)</strong>.
                  </li>
                  <li>
                    Bấm <strong>Thêm (Add)</strong>, sau đó mở app từ biểu tượng ngoài màn hình chính.
                  </li>
                </ol>
                <p className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-[11px] text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
                  Lưu ý iOS: Nếu chụp ảnh qua Camera làm iOS tạm dừng app khi thiếu RAM, toàn bộ ảnh &amp; mô tả đã được tự động lưu ngay vào máy (IndexedDB) để khôi phục nguyên vẹn khi quay lại.
                </p>
              </div>

              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-4 w-full rounded-lg bg-slate-900 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
              >
                Đã hiểu
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
