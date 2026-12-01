import { useEffect, useState } from 'react';

export type PhotoOrientation = 'portrait' | 'landscape' | 'square';

interface CachedPhotoEntry {
  url: string;
  width: number;
  height: number;
  orientation: PhotoOrientation;
  aspectRatio: number;
  status: 'loading' | 'ready' | 'error';
  lastAccessed: number;
}

const MAX_CACHE_ENTRIES = 48;
const photoCache = new Map<string, CachedPhotoEntry>();
const cacheListeners = new Set<() => void>();

function notifyCacheListeners() {
  cacheListeners.forEach((cb) => cb());
}

function evictOldestIfNeeded() {
  if (photoCache.size <= MAX_CACHE_ENTRIES) return;
  let oldestKey: string | null = null;
  let oldestTime = Infinity;
  for (const [key, entry] of photoCache.entries()) {
    if (entry.lastAccessed < oldestTime) {
      oldestTime = entry.lastAccessed;
      oldestKey = key;
    }
  }
  if (oldestKey) {
    photoCache.delete(oldestKey);
  }
}

export function getPhotoMetadata(url: string): CachedPhotoEntry | undefined {
  const entry = photoCache.get(url);
  if (entry) {
    entry.lastAccessed = Date.now();
  }
  return entry;
}

export function classifyOrientation(width: number, height: number): PhotoOrientation {
  if (!width || !height) return 'portrait';
  const ratio = width / height;
  if (ratio > 1.12) return 'landscape';
  if (ratio < 0.89) return 'portrait';
  return 'square';
}

export function preloadPhotoUrl(url: string): Promise<CachedPhotoEntry> {
  if (!url) {
    return Promise.resolve({
      url: '',
      width: 0,
      height: 0,
      orientation: 'portrait',
      aspectRatio: 0.75,
      status: 'error',
      lastAccessed: Date.now(),
    });
  }

  const existing = photoCache.get(url);
  if (existing && existing.status === 'ready') {
    existing.lastAccessed = Date.now();
    return Promise.resolve(existing);
  }

  if (existing && existing.status === 'loading') {
    return Promise.resolve(existing);
  }

  const loadingEntry: CachedPhotoEntry = {
    url,
    width: 0,
    height: 0,
    orientation: 'portrait',
    aspectRatio: 0.75,
    status: 'loading',
    lastAccessed: Date.now(),
  };
  photoCache.set(url, loadingEntry);
  evictOldestIfNeeded();

  return new Promise((resolve) => {
    const img = new Image();
    img.referrerPolicy = 'no-referrer';
    img.decoding = 'async';

    const cleanup = () => {
      img.onload = null;
      img.onerror = null;
    };

    img.onload = () => {
      const w = img.naturalWidth || 900;
      const h = img.naturalHeight || 1200;
      const readyEntry: CachedPhotoEntry = {
        url,
        width: w,
        height: h,
        orientation: classifyOrientation(w, h),
        aspectRatio: w / h,
        status: 'ready',
        lastAccessed: Date.now(),
      };
      photoCache.set(url, readyEntry);
      cleanup();
      notifyCacheListeners();
      resolve(readyEntry);
    };

    img.onerror = () => {
      const errEntry: CachedPhotoEntry = {
        url,
        width: 0,
        height: 0,
        orientation: 'portrait',
        aspectRatio: 0.75,
        status: 'error',
        lastAccessed: Date.now(),
      };
      photoCache.set(url, errEntry);
      cleanup();
      notifyCacheListeners();
      resolve(errEntry);
    };

    img.src = url;
  });
}

export function retryErroredPhotos() {
  for (const [key, entry] of photoCache.entries()) {
    if (entry.status === 'error') {
      photoCache.delete(key);
      preloadPhotoUrl(key);
    }
  }
}

/**
 * React hook to preload a list of photo URLs and re-render cleanly when orientations resolve.
 */
export function usePreloadedPhotos(urls: string[]) {
  const [, setVersion] = useState(0);
  const urlKey = urls.join('|');

  useEffect(() => {
    const unsub = () => {
      cacheListeners.delete(bump);
    };
    const bump = () => setVersion((v) => v + 1);
    cacheListeners.add(bump);

    urls.forEach((u) => {
      if (u) preloadPhotoUrl(u);
    });

    return unsub;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlKey]);

  return {
    getOrientation: (url: string): PhotoOrientation =>
      getPhotoMetadata(url)?.orientation || 'portrait',
    getAspectRatio: (url: string): number =>
      getPhotoMetadata(url)?.aspectRatio || 0.75,
    isReady: (url: string): boolean =>
      getPhotoMetadata(url)?.status === 'ready',
  };
}
