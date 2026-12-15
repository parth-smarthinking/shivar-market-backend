'use client';
import { useEffect, useState } from 'react';
import { useApp } from '@/lib/store';

/** Celebration overlay: a spinning 3D gold coin and a burst of grain for a recorded sale or a published lot. */
export function Fx() {
  const { fx } = useApp();
  const [show, setShow] = useState<typeof fx>(null);
  useEffect(() => {
    if (!fx || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    setShow(fx);
    const t = setTimeout(() => setShow(null), 2400);
    return () => clearTimeout(t);
  }, [fx]);
  if (!show) return null;
  const cols = ['#F6C45D', '#5FE08F', '#C8285F', '#E3A21A', '#6CB8FF'];
  return (
    <div className="fx" aria-hidden="true" key={show.n}>
      {show.kind === 'coin' && <div className="coin"><b /><i>₹</i><i>₹</i></div>}
      {Array.from({ length: 34 }, (_, i) => {
        const a = (i / 34) * Math.PI * 2;
        const r = 160 + ((i * 47) % 180);
        return <span key={i} className="grain" style={{ ['--c' as string]: cols[i % cols.length], ['--dx' as string]: `${Math.cos(a) * r}px`, ['--dy' as string]: `${Math.sin(a) * r - 80}px`, ['--r' as string]: `${(i * 97) % 720}deg`, animationDelay: `${(i % 6) * 0.03}s` }} />;
      })}
    </div>
  );
}
