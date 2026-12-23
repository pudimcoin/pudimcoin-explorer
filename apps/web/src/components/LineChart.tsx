import { useState } from 'react';

interface Point {
  label: string;
  value: number;
}

interface LineChartProps {
  title: string;
  points: Point[];
  stroke: string;
  fill: string;
  formatValue: (v: number) => string;
}

export function LineChart({ title, points, stroke, fill, formatValue }: LineChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const width = 560;
  const height = 190;
  const padL = 56;
  const padR = 14;
  const padT = 16;
  const padB = 26;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;

  if (points.length < 2) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#161b22]">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{title}</h3>
        <p className="py-12 text-center text-xs text-slate-500 dark:text-slate-400">
          Aguardando mais blocos para plotar o gráfico...
        </p>
      </div>
    );
  }

  const values = points.map((p) => p.value);
  const minVal = Math.min(...values);
  const maxVal = Math.max(...values);
  const span = maxVal - minVal || maxVal || 1;
  const yMin = Math.max(0, minVal - span * 0.08);
  const yMax = maxVal + span * 0.08;
  const ySpan = yMax - yMin || 1;

  const toX = (i: number) => padL + (i / (points.length - 1)) * innerW;
  const toY = (v: number) => padT + innerH - ((v - yMin) / ySpan) * innerH;

  const linePath = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${toX(i).toFixed(1)},${toY(p.value).toFixed(1)}`).join(' ');
  const areaPath = `${linePath} L${toX(points.length - 1).toFixed(1)},${(padT + innerH).toFixed(1)} L${padL},${(padT + innerH).toFixed(1)} Z`;

  const yTicks = [0, 0.5, 1].map((t) => yMin + t * ySpan);
  const active = hoverIdx !== null ? points[hoverIdx] : null;
  const last = points[points.length - 1]!;

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#161b22]">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{title}</h3>
        <span className="font-mono text-xs font-semibold" style={{ color: stroke }}>
          {active ? `${active.label}: ${formatValue(active.value)}` : formatValue(last.value)}
        </span>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-auto w-full select-none"
        onMouseLeave={() => setHoverIdx(null)}
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const relX = ((e.clientX - rect.left) / rect.width) * width;
          const clamped = Math.max(0, Math.min(innerW, relX - padL));
          const idx = Math.round((clamped / innerW) * (points.length - 1));
          setHoverIdx(idx);
        }}
      >
        {yTicks.map((val, i) => {
          const y = toY(val);
          return (
            <g key={i}>
              <line
                x1={padL}
                x2={width - padR}
                y1={y}
                y2={y}
                stroke="currentColor"
                className="text-slate-200 dark:text-slate-800"
                strokeDasharray="3 3"
              />
              <text
                x={padL - 8}
                y={y + 4}
                textAnchor="end"
                className="fill-slate-500 text-[10px] dark:fill-slate-400"
              >
                {formatValue(val)}
              </text>
            </g>
          );
        })}

        <path d={areaPath} fill={fill} />
        <path d={linePath} fill="none" stroke={stroke} strokeWidth="2" strokeLinejoin="round" />

        {hoverIdx !== null && active && (
          <g>
            <line
              x1={toX(hoverIdx)}
              x2={toX(hoverIdx)}
              y1={padT}
              y2={padT + innerH}
              stroke={stroke}
              strokeOpacity="0.45"
              strokeDasharray="2 2"
            />
            <circle cx={toX(hoverIdx)} cy={toY(active.value)} r="4" fill={stroke} />
          </g>
        )}

        <text x={padL} y={height - 6} className="fill-slate-500 text-[10px] dark:fill-slate-400">
          {points[0]?.label}
        </text>
        <text
          x={width - padR}
          y={height - 6}
          textAnchor="end"
          className="fill-slate-500 text-[10px] dark:fill-slate-400"
        >
          {last.label}
        </text>
      </svg>
    </div>
  );
}
