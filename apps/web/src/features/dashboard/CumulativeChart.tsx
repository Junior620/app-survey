import { useEffect, useRef, useState } from 'react';
import type { SeriesPoint } from '../../domain/types';
import { formatDayKey } from '../../lib/format';

/**
 * One series on the dark band: 2 px sun step line (a cumulative count rises on the day it is received),
 * light area wash, end value labelled, crosshair tooltip, data table. The x axis is calendar time,
 * so days without data keep their width. Drawn at its real width so text keeps its size.
 */
export function CumulativeChart({ series }: { series: SeriesPoint[] }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(280, Math.round(entry.contentRect.width))));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  if (series.length === 0)
    return (
      <div className="chart">
        <p className="chart-title">Collecte cumulée</p>
        <p style={{ color: '#e4e7d8' }}>Aucune enquête finalisée reçue pour ce périmètre.</p>
      </div>
    );

  const W = width;
  const H = 220;
  const pad = { l: 32, r: 40, t: 12, b: 28 };
  const max = Math.max(...series.map((p) => p.cumulative));
  const yMax = niceCeil(max);
  const n = series.length;
  const days = series.map((p) => dayNumber(p.day));
  const span = days[n - 1] - days[0];
  const x = (i: number) => pad.l + (span === 0 ? (W - pad.l - pad.r) / 2 : ((days[i] - days[0]) * (W - pad.l - pad.r)) / span);
  const y = (v: number) => pad.t + (1 - v / yMax) * (H - pad.t - pad.b);
  // Step after each day: flat until the next day with data, then up.
  const steps = series.slice(1).map((p, i) => `H${x(i + 1)} V${y(p.cumulative)}`).join(' ');
  const line = `M${x(0)},${y(series[0].cumulative)} ${steps}`;
  const area = `M${x(0)},${y(0)} V${y(series[0].cumulative)} ${steps} V${y(0)} Z`;
  const ticks = [0, yMax / 2, yMax];
  const last = series[n - 1];
  const label = `Collecte cumulée : ${last.cumulative} enquêtes finalisées au ${formatDayKey(last.day)}, depuis le ${formatDayKey(series[0].day)}.`;

  const onMove = (event: React.PointerEvent<SVGRectElement>) => {
    const rect = event.currentTarget.ownerSVGElement!.getBoundingClientRect();
    const px = ((event.clientX - rect.left) / rect.width) * W;
    let best = 0;
    for (let i = 1; i < n; i++) if (Math.abs(x(i) - px) < Math.abs(x(best) - px)) best = i;
    setHover(best);
  };

  return (
    <div className="chart" ref={box}>
      <p className="chart-title">Enquêtes annuelles finalisées, en cumul par jour de réception</p>
      <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label={label}>
        {ticks.map((t) => (
          <g key={t}>
            <line className="grid-line" x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} />
            <text className="tick" x={pad.l - 8} y={y(t) + 4} textAnchor="end">
              {Number.isInteger(t) ? t : ''}
            </text>
          </g>
        ))}
        <text className="tick" x={x(0)} y={H - 6} textAnchor="start">
          {formatDayKey(series[0].day)}
        </text>
        {n > 1 && (
          <text className="tick" x={x(n - 1)} y={H - 6} textAnchor="end">
            {formatDayKey(last.day)}
          </text>
        )}
        <path d={area} fill="var(--sun)" opacity={0.14} />
        <path d={line} fill="none" stroke="var(--sun)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        {hover != null && <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={y(0)} stroke="rgba(255,255,255,0.5)" strokeWidth={1} />}
        <circle cx={x(n - 1)} cy={y(last.cumulative)} r={4} fill="var(--sun)" stroke="var(--olive-deep)" strokeWidth={2} />
        {hover != null && <circle cx={x(hover)} cy={y(series[hover].cumulative)} r={5} fill="var(--sun)" stroke="var(--olive-deep)" strokeWidth={2} />}
        <text className="end-label" x={x(n - 1) + 10} y={y(last.cumulative) + 5}>
          {last.cumulative}
        </text>
        <rect
          x={pad.l}
          y={pad.t}
          width={W - pad.l - pad.r}
          height={H - pad.t - pad.b}
          fill="transparent"
          onPointerMove={onMove}
          onPointerLeave={() => setHover(null)}
        />
      </svg>
      {hover != null && (
        <div className="tooltip" style={{ left: x(hover), top: y(series[hover].cumulative) + 28 }}>
          {formatDayKey(series[hover].day)} : {series[hover].cumulative}
        </div>
      )}
      <details>
        <summary>Voir les données du graphique</summary>
        <div className="table-wrap">
          <table>
            <caption className="sr-only">Enquêtes finalisées cumulées par jour</caption>
            <thead>
              <tr>
                <th scope="col">Jour (Douala)</th>
                <th scope="col" className="num">
                  Cumul
                </th>
              </tr>
            </thead>
            <tbody>
              {series.map((p) => (
                <tr key={p.day}>
                  <td>{formatDayKey(p.day)}</td>
                  <td className="num">{p.cumulative}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}

/** AAAA-MM-JJ → days since 1970, without going through a time zone. */
function dayNumber(day: string): number {
  const [yy, mm, dd] = day.split('-').map(Number);
  return Date.UTC(yy, (mm ?? 1) - 1, dd ?? 1) / 86_400_000;
}

function niceCeil(v: number): number {
  if (v <= 4) return 4;
  const step = 10 ** Math.floor(Math.log10(v));
  const m = Math.ceil(v / step) * step;
  return m % 2 === 0 ? m : m + step;
}
