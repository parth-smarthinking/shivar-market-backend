'use client';
import { useEffect } from 'react';
import { startMotion } from './motion';
import { startPortal } from './portal';
import { SHELL } from './shell';

let started = false;

/** Hosts the approved design. React owns the empty frame once; portal.js draws the screens inside it. */
export function Portal() {
  useEffect(() => {
    if (started) return;
    started = true;
    // On phones, tables marked .stack show each column heading beside its value
    new MutationObserver(() => {
      for (const c of document.querySelectorAll<HTMLTableCellElement>('.stack td:not([data-l])')) {
        let i = 0;
        let p = c.previousElementSibling as HTMLTableCellElement | null;
        while (p) { i += p.colSpan; p = p.previousElementSibling as HTMLTableCellElement | null; }
        c.dataset.l = c.closest('table')?.rows[0].cells[i]?.textContent || '';
      }
    }).observe(document, { childList: true, subtree: true });
    startPortal();
    startMotion();
  }, []);
  return <div style={{ display: 'contents' }} dangerouslySetInnerHTML={{ __html: SHELL }} />;
}
