'use client';
/** 2D fallback of the balance scale for reduced motion or no WebGL. */
export function ScaleSVG({ demand, supply, label }: { demand: number; supply: number; label: string }) {
  const mx = Math.max(demand, supply, 1);
  const ang = Math.max(-15, Math.min(15, -((demand - supply) / mx) * 15));
  const sacks = (q: number, x0: number, col: string) => {
    const pos = [[-51, 0], [-17, 0], [17, 0], [51, 0], [-34, -30], [0, -30], [34, -30], [-17, -60], [17, -60], [0, -90]];
    return pos.slice(0, Math.min(pos.length, Math.ceil(q / 5))).map(([dx, dy], i) => (
      <g key={i} transform={`translate(${x0 + dx},${146 + dy})`}>
        <path d="M-17 0Q-20-20-9-27L9-27Q20-20 17 0Z" fill={col} stroke="#122F2B" strokeWidth="2" />
        <path d="M-7-27L-5-33L5-33L7-27" fill={col} stroke="#122F2B" strokeWidth="2" />
      </g>
    ));
  };
  return (
    <svg className="scale" viewBox="0 -20 600 320" role="img" aria-label={label}>
      <ellipse cx="300" cy="284" rx="230" ry="10" fill="var(--ink)" opacity=".12" />
      <path d="M300 156L250 282H350Z" fill="#13463E" stroke="#122F2B" strokeWidth="3" />
      <g style={{ transformBox: 'view-box', transformOrigin: '300px 150px', transform: `rotate(${ang}deg)`, transition: 'transform 1.5s cubic-bezier(.34,1.56,.64,1)' }}>
        <rect x="40" y="146" width="520" height="14" rx="7" fill="#B97A3D" stroke="#122F2B" strokeWidth="3" />
        <g transform="translate(0,-6)">{sacks(demand, 120, '#4E8FD0')}{sacks(supply, 480, '#4FB874')}</g>
      </g>
      <circle cx="300" cy="153" r="11" fill="#F6C45D" stroke="#122F2B" strokeWidth="3" />
    </svg>
  );
}
