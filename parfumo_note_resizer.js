// ==UserScript==
// @name         Parfumo – note size by intensity
// @namespace    local.parfumo.resize
// @version      1.7.2

// @description  Scales fragrance pyramid note images by their community intensity
// @homepageURL  https://github.com/NotADucc/parfumo-note-resizer
// @updateURL    https://raw.githubusercontent.com/NotADucc/parfumo-note-resizer/main/parfumo_note_resizer.js
// @downloadURL  https://raw.githubusercontent.com/NotADucc/parfumo-note-resizer/main/parfumo_note_resizer.js
// @author       https://github.com/notaducc

// @match        https://www.parfumo.com/*
// @match        https://www.parfumo.de/*

// @run-at       document-idle
// @grant        none
// ==/UserScript==

(function() {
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
    const intensities = {};
    let db = null;

    const noteKey = img => img.src.split('/notes_png/')[1].split('/')[0];
    const cacheKey = img => `${PAGE_ID}|${noteKey(img)}`;
    const getNotes = () => [...document.querySelectorAll(NOTE_SEL)].filter(i => !i.closest('.pm'));

    const promisify = request => new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });

    function openDB() {
        const request = indexedDB.open(CONFIG.DB_NAME, CONFIG.DB_VERSION);
        request.onupgradeneeded = () =>
            request.result.createObjectStore(CONFIG.STORE_NAME, {
                keyPath: 'key'
            });
        return promisify(request);
    }

    async function loadCache() {
        const store = db.transaction(CONFIG.STORE_NAME, 'readwrite').objectStore(CONFIG.STORE_NAME);

        await Promise.all(getNotes().map(async img => {
            const row = await promisify(store.get(cacheKey(img)));
            if (!row) return;

            if (Date.now() - row.timestamp < CONFIG.CACHE_TTL) {
                intensities[noteKey(img)] = row.value;
            } else {
                store.delete(cacheKey(img));
            }
        }));
    }

    function saveCache(key, value) {
        if (!db) return;
        db.transaction(CONFIG.STORE_NAME, 'readwrite')
            .objectStore(CONFIG.STORE_NAME)
            .put({
                key: key,
                value,
                timestamp: Date.now()
            });
    }

    function setSize(img, px) {
        Object.entries({
            width: px + 'px',
            height: 'auto',
            'max-width': 'none',
            'vertical-align': 'middle',
            transition: 'width .25s'
        }).forEach(([k, v]) => img.style.setProperty(k, v, 'important'));
    }

    function resizeAll() {
        const max = CONFIG.NORMALIZE ? Math.max(...Object.values(intensities), 1) : 100;

        getNotes().forEach(img => {
            const value = intensities[noteKey(img)];
            if (value === undefined) return;

            setSize(img, CONFIG.MIN_PX + (CONFIG.MAX_PX - CONFIG.MIN_PX) * value / max);
            img.title = `${img.alt} – intensity ${Math.round(value)}%`;
        });
    }

    function waitForPopup(img) {
        return new Promise(resolve => {
            const done = value => {
                observer.disconnect();
                clearTimeout(timer);
                resolve(value);
            };

            const observer = new MutationObserver(() => {
                const popup = [...document.querySelectorAll('.pm')].find(p => {
                    const note = p.querySelector(NOTE_SEL);
                    return note && noteKey(note) === noteKey(img);
                });
                const bar = popup && popup.querySelector('.note-community-fill-intensity');
                if (bar) done(parseFloat(bar.style.width));
            });

            const timer = setTimeout(() => done(null), CONFIG.TIMEOUT_MS);
            observer.observe(document.body, {
                childList: true,
                subtree: true
            });
        });
    }

    // popups would otherwise scroll the page; restored shortly after the scan
    function blockScroll() {
        const targets = [
            [Element.prototype, 'scrollIntoView'],
            [window, 'scrollTo'],
            [window, 'scroll'],
            [window, 'scrollBy']
        ];
        const originals = targets.map(([obj, fn]) => obj[fn]);

        targets.forEach(([obj, fn]) => {
            obj[fn] = () => {};
        });

        return () => setTimeout(() => {
            targets.forEach(([obj, fn], i) => {
                obj[fn] = originals[i];
            });
        }, 300);
    }

    async function scan() {
        const missing = getNotes().filter(img => !(noteKey(img) in intensities));
        if (!missing.length) return;

        missing.forEach(img => setSize(img, CONFIG.DEFAULT_PX));

        const hide = document.createElement('style');
        hide.textContent = '.pm { position: fixed !important; top: 0 !important; left: 0 !important;' +
            ' visibility: hidden !important; pointer-events: none !important; }';
        document.head.append(hide);
        const restoreScroll = blockScroll();

        try {
            for (const img of missing) {
                const popup = waitForPopup(img);
                (img.closest('a, button, [onclick]') || img).click();
                const value = await popup;

                document.querySelectorAll('.pm .pm-close').forEach(b => b.click());

                if (Number.isFinite(value)) {
                    intensities[noteKey(img)] = Math.max(0, Math.min(100, value));
                    saveCache(cacheKey(img), intensities[noteKey(img)]);
                    resizeAll();
                }
                await new Promise(r => setTimeout(r, 150));
            }
        } finally {
            hide.remove();
            restoreScroll();
        }
    }

    (async () => {
        try {
            db = await openDB();
            await loadCache();
        } catch (e) {
            console.error('[Parfumo] IndexedDB unavailable:', e);
        }

        resizeAll();
        scan();
    })();
})();
