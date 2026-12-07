// ==UserScript==
// @name         Parfumo – note size by intensity
// @namespace    local.parfumo.resize
// @version      1.2

// @description  Scales fragrance pyramid note images by their community intensity
// @homepageURL	https://github.com/NotADucc/parfumo-note-resizer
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
    TIMEOUT_MS: 2500
  };

  const NOTE_SEL = 'img[src*="/notes_png/"]';
  const intensities = new Map();

  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const noteKey = img => img.src.split('/notes_png/')[1].split('?')[0];
  const getNotes = () => [...document.querySelectorAll(NOTE_SEL)].filter(i => !i.closest('.pm'));

  function resize(img, value) {
    const max = CONFIG.NORMALIZE ? Math.max(...intensities.values(), 1) : 100;
    const px = CONFIG.MIN_PX + (CONFIG.MAX_PX - CONFIG.MIN_PX) * (value / max);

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
      const finish = value => { observer.disconnect(); clearTimeout(timer); resolve(value); };

      const check = () => {
        const popup = [...document.querySelectorAll('.pm')]
          .find(p => p.querySelector(NOTE_SEL) && noteKey(p.querySelector(NOTE_SEL)) === noteKey(img));
        if (!popup) return;

        const bar = popup.querySelector('.note-community-fill-intensity');
        if (bar) finish(parseFloat(bar.style.width));
      };

      const observer = new MutationObserver(check);
      const timer = setTimeout(() => finish(null), CONFIG.TIMEOUT_MS);
      observer.observe(document.body, { childList: true, subtree: true });
    });
  }

  async function scanAll() {
    const notes = getNotes();
    if (!notes.length) return;

    const hide = document.createElement('style');
    hide.textContent = '.pm { opacity: 0 !important; pointer-events: none !important; }';
    document.head.appendChild(hide);

    for (const img of notes) {
      img.style.setProperty('width', CONFIG.DEFAULT_PX + 'px', 'important');

      const result = waitForPopup(img);
      (img.closest('a, button, [onclick]') || img).click();
      const value = await result;

      document.querySelectorAll('.pm .pm-close').forEach(b => b.click());

      if (value !== null) {
        intensities.set(noteKey(img), Math.max(0, Math.min(100, value)));
        resizeAll();
      }
      await sleep(150);
    }

    hide.remove();
  }

  scanAll();
})();
