import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Clock, Images, X } from 'lucide-react';
import { ActiveViewTab, InspectionReportDraft } from '../types/report';
import {
  addActiveTimeForReminder,
  ALBUM_REMINDER_SYNC_EVENT,
  IDLE_CUTOFF_MS,
  markAlbumReminderShown,
  markPhotosSavedToAlbum,
  readAlbumReminderState,
  shouldTriggerAlbumReminder,
  snoozeAlbumReminder,
} from '../utils/albumReminder';
import { saveImagesBatchToAlbum } from '../utils/imageHelpers';

interface AlbumSaveReminderBannerProps {
  draft: InspectionReportDraft;
  activeTab: ActiveViewTab;
  isBlockedByModal: boolean;
  onNotify: (message: string) => void;
}

export const AlbumSaveReminderBanner: React.FC<AlbumSaveReminderBannerProps> = ({
  draft,
  activeTab,
  isBlockedByModal,
  onNotify,
}) => {
  const [isVisible, setIsVisible] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const lastInteractionAtRef = useRef<number>(Date.now());
  const lastTickAtRef = useRef<number>(Date.now());

  const totalPhotos = useMemo(() => {
    let count = 0;
    for (const sec of draft.sections) {
      for (const row of sec.rows) {
        count += row.images.length;
      }
    }
    if (draft.tourComposer) {
      count += draft.tourComposer.images.length;
    }
    return count;
  }, [draft.sections, draft.tourComposer]);

  const evaluateReminder = useCallback(() => {
    if (isBlockedByModal || totalPhotos <= 0) {
      return;
    }
    const state = readAlbumReminderState();
    const now = Date.now();
    if (shouldTriggerAlbumReminder(state, totalPhotos, now)) {
      markAlbumReminderShown();
      setIsVisible(true);
    }
  }, [isBlockedByModal, totalPhotos]);

  // Track real active interaction (not idle clock) and tick every 10s
  useEffect(() => {
    const bumpInteraction = () => {
      lastInteractionAtRef.current = Date.now();
    };

    window.addEventListener('pointerdown', bumpInteraction, { passive: true });
    window.addEventListener('touchstart', bumpInteraction, { passive: true });
    window.addEventListener('keydown', bumpInteraction, { passive: true });
    window.addEventListener('scroll', bumpInteraction, { passive: true });

    const flushActiveDelta = () => {
      const now = Date.now();
      const elapsed = now - lastTickAtRef.current;
      lastTickAtRef.current = now;
      if (
        document.visibilityState === 'visible' &&
        now - lastInteractionAtRef.current <= IDLE_CUTOFF_MS &&
        elapsed > 0
      ) {
        addActiveTimeForReminder(elapsed);
      }
    };

    const intervalId = window.setInterval(() => {
      flushActiveDelta();
      evaluateReminder();
    }, 10_000);

    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        flushActiveDelta();
      } else {
        lastTickAtRef.current = Date.now();
        lastInteractionAtRef.current = Date.now();
        evaluateReminder();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pointerdown', bumpInteraction);
      window.removeEventListener('touchstart', bumpInteraction);
      window.removeEventListener('keydown', bumpInteraction);
      window.removeEventListener('scroll', bumpInteraction);
    };
  }, [evaluateReminder]);

  // React immediately when photos are captured or saved elsewhere in the app
  useEffect(() => {
    let timerId: number | null = null;
    const handleSync = () => {
      const state = readAlbumReminderState();
      const now = Date.now();
      if (
        totalPhotos <= 0 ||
        (state.lastSaveTime > 0 && now - state.lastSaveTime < 10 * 60 * 1000) ||
        state.snoozeUntil > now
      ) {
        setIsVisible(false);
        return;
      }
      if (!isVisible && shouldTriggerAlbumReminder(state, totalPhotos, now)) {
        timerId = window.setTimeout(() => {
          evaluateReminder();
        }, 900);
      }
    };
    window.addEventListener(ALBUM_REMINDER_SYNC_EVENT, handleSync);
    return () => {
      if (timerId !== null) window.clearTimeout(timerId);
      window.removeEventListener(ALBUM_REMINDER_SYNC_EVENT, handleSync);
    };
  }, [evaluateReminder, isVisible, totalPhotos]);

  if (!isVisible || isBlockedByModal || totalPhotos <= 0) {
    return null;
  }

  const handleSaveNow = async () => {
    if (isSaving) return;
    setIsSaving(true);
    try {
      const items: Array<{ dataUrl: string; filenameBase: string }> = [];
      let rowCounter = 0;
      for (const sec of draft.sections) {
        for (const row of sec.rows) {
          rowCounter += 1;
          row.images.forEach((im, idx) => {
            items.push({
              dataUrl: im.dataUrl,
              filenameBase: `Loi_${rowCounter}_${row.area || 'KiemTra'}_${idx + 1}`,
            });
          });
        }
      }
      if (draft.tourComposer && draft.tourComposer.images.length > 0) {
        draft.tourComposer.images.forEach((im, idx) => {
          items.push({
            dataUrl: im.dataUrl,
            filenameBase: `DangNhap_${draft.tourComposer?.area || 'HienTruong'}_${idx + 1}`,
          });
        });
      }
      const result = await saveImagesBatchToAlbum(items);
      markPhotosSavedToAlbum();
      setIsVisible(false);
      onNotify(
        result.mode === 'shared'
          ? `Đã mở menu Lưu ${result.count} ảnh vào Album trên điện thoại`
          : `Đã tải ${result.count} ảnh (.jpg) về máy`,
      );
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        snoozeAlbumReminder();
        setIsVisible(false);
        return;
      }
      onNotify('Không thể xuất ảnh vào Album lúc này');
    } finally {
      setIsSaving(false);
    }
  };

  const handleSnooze = () => {
    snoozeAlbumReminder();
    setIsVisible(false);
  };

  return (
    <div
      role="status"
      aria-live="polite"
      className={`pointer-events-none fixed inset-x-0 z-35 flex justify-center px-3 sm:justify-end sm:px-6 ${
        activeTab === 'tour' ? 'bottom-[5.5rem]' : 'bottom-4 sm:bottom-6'
      }`}
    >
      <div className="pointer-events-auto w-full max-w-md rounded-2xl border border-slate-200 bg-white/95 p-3.5 shadow-xl backdrop-blur-md sm:max-w-sm dark:border-slate-700 dark:bg-slate-900/95">
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950/80 dark:text-emerald-400">
            <Images className="h-4.5 w-4.5" />
          </div>

          <div className="min-w-0 flex-1">
            <p className="text-xs leading-relaxed font-medium text-slate-800 dark:text-slate-100">
              Bạn đã chụp <span className="font-bold">{totalPhotos} ảnh</span> hiện trường. Lưu vào Album ảnh trên máy cho an toàn nhé?
            </p>

            <div className="mt-2.5 flex items-center gap-2">
              <button
                type="button"
                disabled={isSaving}
                onClick={() => void handleSaveNow()}
                className="inline-flex items-center justify-center rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white shadow-2xs transition-colors hover:bg-emerald-700 disabled:opacity-60"
              >
                {isSaving ? 'Đang mở...' : 'Lưu ngay'}
              </button>
              <button
                type="button"
                onClick={handleSnooze}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
              >
                <Clock className="h-3 w-3" />
                Nhắc sau
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={handleSnooze}
            className="shrink-0 rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800"
            aria-label="Ẩn nhắc nhở"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
