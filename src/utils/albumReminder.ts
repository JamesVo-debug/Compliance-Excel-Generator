export interface AlbumReminderState {
  activeMsSinceSave: number;
  photosSinceSave: number;
  lastSaveTime: number;
  lastReminderTime: number;
  snoozeUntil: number;
}

export const ALBUM_REMINDER_STORAGE_KEY = 'factory_album_reminder_v1';
export const ALBUM_REMINDER_SYNC_EVENT = 'album-reminder-sync';

export const ACTIVE_TIME_THRESHOLD_MS = 20 * 60 * 1000; // 20 minutes of active usage
export const PHOTO_COUNT_THRESHOLD = 12; // 12–15 photos captured
export const RECENT_SAVE_SUPPRESS_MS = 10 * 60 * 1000; // Suppress for 10 min after saving
export const SNOOZE_DURATION_MS = 15 * 60 * 1000; // Snooze 15 min on "Remind me later"
export const IDLE_CUTOFF_MS = 60 * 1000; // Only count time while user actively interacts

const DEFAULT_STATE: AlbumReminderState = {
  activeMsSinceSave: 0,
  photosSinceSave: 0,
  lastSaveTime: 0,
  lastReminderTime: 0,
  snoozeUntil: 0,
};

export function readAlbumReminderState(): AlbumReminderState {
  try {
    const raw = localStorage.getItem(ALBUM_REMINDER_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_STATE };
    const parsed = JSON.parse(raw) as Partial<AlbumReminderState>;
    return {
      activeMsSinceSave:
        typeof parsed.activeMsSinceSave === 'number' && parsed.activeMsSinceSave >= 0
          ? parsed.activeMsSinceSave
          : 0,
      photosSinceSave:
        typeof parsed.photosSinceSave === 'number' && parsed.photosSinceSave >= 0
          ? parsed.photosSinceSave
          : 0,
      lastSaveTime:
        typeof parsed.lastSaveTime === 'number' && parsed.lastSaveTime >= 0
          ? parsed.lastSaveTime
          : 0,
      lastReminderTime:
        typeof parsed.lastReminderTime === 'number' && parsed.lastReminderTime >= 0
          ? parsed.lastReminderTime
          : 0,
      snoozeUntil:
        typeof parsed.snoozeUntil === 'number' && parsed.snoozeUntil >= 0
          ? parsed.snoozeUntil
          : 0,
    };
  } catch {
    return { ...DEFAULT_STATE };
  }
}

export function writeAlbumReminderState(next: AlbumReminderState): void {
  try {
    localStorage.setItem(ALBUM_REMINDER_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore quota errors
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(ALBUM_REMINDER_SYNC_EVENT));
  }
}

export function recordPhotosCapturedForReminder(count: number): AlbumReminderState {
  const safeCount = Math.max(0, Math.floor(count));
  const current = readAlbumReminderState();
  if (safeCount === 0) return current;
  const next: AlbumReminderState = {
    ...current,
    photosSinceSave: current.photosSinceSave + safeCount,
  };
  writeAlbumReminderState(next);
  return next;
}

export function addActiveTimeForReminder(deltaMs: number): AlbumReminderState {
  const safeDelta = Math.max(0, Math.min(20_000, deltaMs));
  const current = readAlbumReminderState();
  if (safeDelta === 0) return current;
  const next: AlbumReminderState = {
    ...current,
    activeMsSinceSave: current.activeMsSinceSave + safeDelta,
  };
  try {
    localStorage.setItem(ALBUM_REMINDER_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore quota errors
  }
  return next;
}

export function markPhotosSavedToAlbum(): AlbumReminderState {
  const current = readAlbumReminderState();
  const next: AlbumReminderState = {
    ...current,
    activeMsSinceSave: 0,
    photosSinceSave: 0,
    lastSaveTime: Date.now(),
    snoozeUntil: 0,
  };
  writeAlbumReminderState(next);
  return next;
}

export function snoozeAlbumReminder(
  durationMs = SNOOZE_DURATION_MS,
): AlbumReminderState {
  const now = Date.now();
  const current = readAlbumReminderState();
  const next: AlbumReminderState = {
    ...current,
    lastReminderTime: now,
    snoozeUntil: now + durationMs,
  };
  writeAlbumReminderState(next);
  return next;
}

export function markAlbumReminderShown(): AlbumReminderState {
  const now = Date.now();
  const current = readAlbumReminderState();
  const next: AlbumReminderState = {
    ...current,
    lastReminderTime: now,
  };
  try {
    localStorage.setItem(ALBUM_REMINDER_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export function shouldTriggerAlbumReminder(
  state: AlbumReminderState,
  totalPhotosAvailable: number,
  now = Date.now(),
): boolean {
  if (totalPhotosAvailable <= 0) return false;
  if (state.lastSaveTime > 0 && now - state.lastSaveTime < RECENT_SAVE_SUPPRESS_MS) {
    return false;
  }
  if (state.snoozeUntil > now) return false;
  if (state.lastReminderTime > 0 && now - state.lastReminderTime < SNOOZE_DURATION_MS) {
    return false;
  }
  return (
    state.activeMsSinceSave >= ACTIVE_TIME_THRESHOLD_MS ||
    state.photosSinceSave >= PHOTO_COUNT_THRESHOLD
  );
}
