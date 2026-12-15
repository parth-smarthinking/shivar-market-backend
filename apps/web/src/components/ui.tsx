'use client';
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useApp } from '@/lib/store';

const P: Record<string, string> = {
  markets: 'M4 7h10l6 6-7 7-9-9V7zM8 9.5a1 1 0 1 0 0 .01',
  balance: 'M12 3v18M5 21h14M4 8h16M4 8l-2 6h6zM20 8l-2 6h6z',
  'sign-in': 'M15 3h4v18h-4M10 17l5-5-5-5M15 12H3',
  sell: 'M12 21V9M12 9C12 5 9 3 5 3c0 4 3 6 7 6zM12 13c0-4 3-6 7-6 0 4-3 6-7 6z',
  'my-lots': 'M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10',
  buy: 'M3 4h3l2 12h11l2-8H7M10 20a1 1 0 1 0 0 .01M18 20a1 1 0 1 0 0 .01',
  offers: 'M2 12l5-5 4 3 3-3 8 6-5 5-6-4-4 3zM7 7l4 4',
  gp: 'M3 21h18M5 21V10l7-6 7 6v11M10 21v-6h4v6',
  admin: 'M12 3l8 4v5c0 5-3.5 8-8 9-4.5-1-8-4-8-9V7z',
  account: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c1-4 4-6 8-6s7 2 8 6',
  sun: 'M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM12 1v2M12 21v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1 12h2M21 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4',
  moon: 'M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z',
  wifi: 'M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0M2 9a15 15 0 0 1 20 0M12 20h.01',
  wifioff: 'M2 2l20 20M8.5 16a5 5 0 0 1 7 0M5 12.5a10 10 0 0 1 5-2.8M19 12.5a10 10 0 0 0-2.5-1.8M12 20h.01',
  reset: 'M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5',
  lang: 'M4 5h8M8 3v2M5 9c1.5 3 4 5 7 6M11 5c-1 4-4 8-7 9M13 21l4-9 4 9M14.5 18h5',
  flip: 'M17 1l4 4-4 4M3 11V9a4 4 0 0 1 4-4h14M7 23l-4-4 4-4M21 13v2a4 4 0 0 1-4 4H3',
  download: 'M12 3v12M7 10l5 5 5-5M5 21h14',
  check: 'M20 6L9 17l-5-5',
  x: 'M18 6L6 18M6 6l12 12',
  plus: 'M12 5v14M5 12h14',
  out: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9',
};
export const Icon = ({ k, size }: { k: string; size?: number }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={P[k] ?? P.markets} />
  </svg>
);

/** Pointer-driven 3D tilt with a moving glare highlight. */
export function useTilt<T extends HTMLElement>(max = 9) {
  const ref = useRef<T>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || matchMedia('(prefers-reduced-motion: reduce)').matches || matchMedia('(hover: none)').matches) return;
    let raf = 0;
    const move = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width;
      const y = (e.clientY - r.top) / r.height;
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        el.classList.add('live');
        el.style.setProperty('--ry', `${(x - 0.5) * max * 2}deg`);
        el.style.setProperty('--rx', `${(0.5 - y) * max * 2}deg`);
        el.style.setProperty('--gx', `${x * 100}%`);
        el.style.setProperty('--gy', `${y * 100}%`);
        el.style.setProperty('--ga', '1');
      });
    };
    const leave = () => {
      cancelAnimationFrame(raf);
      el.classList.remove('live');
      el.style.setProperty('--rx', '0deg');
      el.style.setProperty('--ry', '0deg');
      el.style.setProperty('--ga', '0');
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerleave', leave);
    return () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerleave', leave); cancelAnimationFrame(raf); };
  }, [max]);
  return ref;
}

export function Card({ children, className = '', style, tilt = 6, as = 'section', ...rest }: {
  children: ReactNode; className?: string; style?: CSSProperties; tilt?: number; as?: 'section' | 'div' | 'article'; [k: string]: unknown;
}) {
  const ref = useTilt<HTMLElement>(tilt);
  const Tag = as as 'section';
  return <Tag ref={ref as never} className={`card ${tilt ? 'tilt' : ''} ${className}`} style={style} {...rest}>{children}</Tag>;
}

export const Pill = ({ s, children }: { s: string; children?: ReactNode }) => {
  const { f } = useApp();
  return <span className={`pill ${s}`}>{children ?? f.t(s)}</span>;
};

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="empty"><b>{title}</b>{children}</div>;
}

export function Loading() {
  const { f } = useApp();
  return <div className="loading" aria-busy="true"><span><span className="seed" />{f.t('Loading')}…</span></div>;
}

export function ErrorBox({ onRetry }: { onRetry?: () => void }) {
  const { f } = useApp();
  return (
    <div className="banner err" role="alert">
      {f.L('Could not load.', 'माहिती आणता आली नाही.')}
      {onRetry && <button className="btn sm alt" onClick={onRetry}>{f.t('Try again')}</button>}
    </div>
  );
}

/** Animated number that rolls from its previous value. */
export function Roll({ value, digits = 2, className = 'big num' }: { value: number; digits?: number; className?: string }) {
  const { f } = useApp();
  const [shown, setShown] = useState(value);
  const prev = useRef(value);
  useEffect(() => {
    const from = prev.current;
    prev.current = value;
    if (from === value || matchMedia('(prefers-reduced-motion: reduce)').matches) { setShown(value); return; }
    let raf = 0;
    const t0 = performance.now();
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / 900);
      const e = 1 - Math.pow(1 - k, 3);
      setShown(from + (value - from) * e);
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <div className={className}>{f.nf(Math.round(shown * 10 ** digits) / 10 ** digits, digits)}</div>;
}

export function Modal({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const back = useRef<Element | null>(null);
  useEffect(() => {
    if (!open) return;
    back.current = document.activeElement;
    ref.current?.querySelector<HTMLElement>('input,button,select,textarea')?.focus();
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    addEventListener('keydown', key);
    return () => { removeEventListener('keydown', key); (back.current as HTMLElement | null)?.focus?.(); };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="mod" role="dialog" aria-modal="true" aria-labelledby="mt" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="card" ref={ref}>
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
          <h2 id="mt">{title}</h2>
          <button className="btn sm alt" onClick={onClose} aria-label="Close"><Icon k="x" /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Hero({ kicker, title, children, right }: { kicker: string; title: ReactNode; children?: ReactNode; right?: ReactNode }) {
  return (
    <div className="hero">
      <div><span className="kicker">{kicker}</span><h1>{title}</h1>{children && <p>{children}</p>}</div>
      {right}
    </div>
  );
}

export function Gate({ roles, children }: { roles: string[]; children: ReactNode }) {
  const { me, ready, f } = useApp();
  if (!ready) return <Loading />;
  if (!me || !roles.includes(me.role))
    return (
      <div className="enter">
        <Hero kicker="403" title={f.t('Access denied')}>
          {f.L('This page needs a different role. Nothing private was loaded.', 'या पानासाठी वेगळी भूमिका लागते. कोणतीही खाजगी माहिती लोड केली नाही.')}
        </Hero>
        <a className="btn gold" href="/sign-in">{f.t('Sign in')}</a>
      </div>
    );
  return <>{children}</>;
}
