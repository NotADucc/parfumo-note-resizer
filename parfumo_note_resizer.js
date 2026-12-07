
// ==UserScript==
// @name         Parfumo – note size by intensity
// @namespace    local.parfumo.resize
// @version      1.6

// @description  Scales fragrance pyramid note images by their community intensity
// @homepageURL https://github.com/NotADucc/parfumo-note-resizer
// @updateURL    https://raw.githubusercontent.com/NotADucc/parfumo-note-resizer/main/parfumo_note_resizer.js
// @downloadURL  https://raw.githubusercontent.com/NotADucc/parfumo-note-resizer/main/parfumo_note_resizer.js
// @author       https://github.com/notaducc

// @match        https://www.parfumo.com/*
// @match        https://www.parfumo.de/*

// @run-at       document-idle
// @grant        none
// ==/UserScript==

(function () {
  'use strict';

  const CONFIG = {
    MIN_PX: 28,
    MAX_PX: 76,
    DEFAULT_PX: 24,
    NORMALIZE: false,
    TIMEOUT_MS: 2500,
    CACHE_TTL: 30 * 24 * 60 * 60 * 1000,
    DB_NAME: 'parfumo_note_intensities',
    DB_VERSION: 1,
    STORE_NAME: 'notes'
  };

  const NOTE_SEL = 'img[src*="/notes_png/"]';
  const PAGE_ID = location.pathname.replace(/\/+$/, '').toLowerCase();
  const intensities = new Map();

  const sleep = ms => new Promise(r => setTimeout(r, ms));

  // Extract only the note ID, e.g. "04"
  const noteKey = img =>
    img.src.split('/notes_png/')[1].split('/')[0];

  // Intensity is per fragrance and note ID
  const cacheKey = img => `${PAGE_ID}|${noteKey(img)}`;

  const getNotes = () =>
    [...document.querySelectorAll(NOTE_SEL)]
      .filter(i => !i.closest('.pm'));

  function openDB() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(CONFIG.DB_NAME, CONFIG.DB_VERSION);

      request.onupgradeneeded = () => {
        const db = request.result;

        if (!db.objectStoreNames.contains(CONFIG.STORE_NAME)) {
          db.createObjectStore(CONFIG.STORE_NAME, { keyPath: 'key' });
        }
      };

      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  function getCached(db, key) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(CONFIG.STORE_NAME, 'readonly');
      const request = tx.objectStore(CONFIG.STORE_NAME).get(key);

      request.onsuccess = () => {
        const entry = request.result;
        const fresh = entry && Date.now() - entry.timestamp <= CONFIG.CACHE_TTL;
        resolve(fresh ? entry.value : null);
      };

      request.onerror = () => reject(request.error);
    });
  }

  function saveCached(db, key, value) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(CONFIG.STORE_NAME, 'readwrite');

      tx.objectStore(CONFIG.STORE_NAME).put({
        key,
        value,
        timestamp: Date.now()
      });

      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  }

  function cleanExpired(db) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(CONFIG.STORE_NAME, 'readwrite');
      const request = tx.objectStore(CONFIG.STORE_NAME).openCursor();
      const cutoff = Date.now() - CONFIG.CACHE_TTL;

      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) return;

        if (cursor.value.timestamp < cutoff) cursor.delete();
        cursor.continue();
      };

      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
  }

  function resize(img, value) {
    const max = CONFIG.NORMALIZE
      ? Math.max(...intensities.values(), 1)
      : 100;

    const px = CONFIG.MIN_PX +
      (CONFIG.MAX_PX - CONFIG.MIN_PX) * (value / max);

    img.style.setProperty('width', px.toFixed(1) + 'px', 'important');
    img.style.setProperty('height', 'auto', 'important');
    img.style.setProperty('max-width', 'none', 'important');
    img.style.setProperty('transition', 'width .25s', 'important');
    img.style.setProperty('vertical-align', 'middle', 'important');

    img.title = `${img.alt} – intensity ${Math.round(value)}%`;
  }

  function resizeAll() {
    getNotes().forEach(img => {
      const value = intensities.get(noteKey(img));
      if (value !== undefined) resize(img, value);
    });
  }

  function waitForPopup(img) {
    return new Promise(resolve => {
      const finish = value => {
        observer.disconnect();
        clearTimeout(timer);
        resolve(value);
      };

      const check = () => {
        const popup = [...document.querySelectorAll('.pm')]
          .find(p => {
            const note = p.querySelector(NOTE_SEL);
            return note && noteKey(note) === noteKey(img);
          });

        if (!popup) return;

        const bar = popup.querySelector('.note-community-fill-intensity');
        if (bar) finish(parseFloat(bar.style.width));
      };

      const observer = new MutationObserver(check);
      const timer = setTimeout(() => finish(null), CONFIG.TIMEOUT_MS);

      observer.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true
      });

      check();
    });
  }

  async function scanAll(db) {
    const notes = getNotes();
    if (!notes.length) return;

    await Promise.all(notes.map(async img => {
      const value = await getCached(db, cacheKey(img));
      if (value !== null) intensities.set(noteKey(img), value);
    }));

    resizeAll();

    const missing = notes.filter(img => !intensities.has(noteKey(img)));
    if (!missing.length) return;

    const hide = document.createElement('style');
    hide.textContent = '.pm { opacity: 0 !important; pointer-events: none !important; }';
    document.head.appendChild(hide);

    try {
      for (const img of missing) {
        img.style.setProperty('width', CONFIG.DEFAULT_PX + 'px', 'important');

        const result = waitForPopup(img);
        (img.closest('a, button, [onclick]') || img).click();
        const value = await result;

        document.querySelectorAll('.pm .pm-close').forEach(b => b.click());

        if (value !== null && Number.isFinite(value)) {
          const intensity = Math.max(0, Math.min(100, value));

          intensities.set(noteKey(img), intensity);
          await saveCached(db, cacheKey(img), intensity);
          resizeAll();
        }

        await sleep(150);
      }
    } finally {
      hide.remove();
    }
  }

  async function init() {
    try {
      const db = await openDB();

      await cleanExpired(db);
      await scanAll(db);
    } catch (error) {
      console.error('[Parfumo] IndexedDB error:', error);
    }
  }

  init();
})();
