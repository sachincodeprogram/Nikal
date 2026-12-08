import { useState } from "react";

// Single-series bar chart of daily signups. One hue, no legend (the card
// title names it), recessive grid, hover tooltip per bar, and a table view
// for screen readers.

const W = 1000;
const H = 260;
const PAD = { top: 16, right: 8, bottom: 28, left: 32 };

function niceMax(n: number) {
  if (n <= 4) return 4;
  const step = Math.pow(10, Math.floor(Math.log10(n)));
  return Math.ceil(n / step) * step;
}

const dayLabel = (day: string) =>
  new Date(`${day}T00:00:00+05:30`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });

export default function SignupsChart({ data }: { data: { day: string; count: number }[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = niceMax(Math.max(...data.map((d) => d.count), 0));
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const slot = plotW / data.length;
  const barW = Math.max(4, slot - 2 * Math.max(2, slot * 0.18)); // ≥2px surface gap between bars
  const y = (v: number) => PAD.top + plotH - (v / max) * plotH;
  const ticks = [0, max / 2, max];
  const total = data.reduce((s, d) => s + d.count, 0);

  return (
    <div className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Pichhle 14 din me ${total} naye users`}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.left} x2={W - PAD.right} y1={y(t)} y2={y(t)} className="chart-grid" />
            <text x={PAD.left - 6} y={y(t)} className="chart-axis" textAnchor="end" dominantBaseline="middle">
              {t}
            </text>
          </g>
        ))}
        {data.map((d, i) => {
          const x = PAD.left + i * slot + (slot - barW) / 2;
          const h = Math.max(0, y(0) - y(d.count));
          const r = Math.min(4, h, barW / 2);
          // Rounded top corners only; the bar sits flat on the baseline.
          const path =
            h === 0
              ? ""
              : `M${x},${y(0)} V${y(d.count) + r} Q${x},${y(d.count)} ${x + r},${y(d.count)} H${x + barW - r} Q${x + barW},${y(d.count)} ${x + barW},${y(d.count) + r} V${y(0)} Z`;
          return (
            <g key={d.day} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
              {/* Hit target: the whole column, bigger than the mark. */}
              <rect x={PAD.left + i * slot} y={PAD.top} width={slot} height={plotH} fill="transparent" />
              {path && <path d={path} className={hover === i ? "chart-bar active" : "chart-bar"} />}
              {(i % 2 === 1 || data.length <= 7) && (
                <text x={x + barW / 2} y={H - 8} className="chart-axis" textAnchor="middle">
                  {dayLabel(d.day)}
                </text>
              )}
            </g>
          );
        })}
        <line x1={PAD.left} x2={W - PAD.right} y1={y(0)} y2={y(0)} className="chart-baseline" />
      </svg>
      {hover !== null && (
        <div
          className="chart-tooltip"
          style={{ left: `${((PAD.left + hover * slot + slot / 2) / W) * 100}%` }}
        >
          <strong>{data[hover].count}</strong> naye users
          <span>{dayLabel(data[hover].day)}</span>
        </div>
      )}
      <table className="sr-only">
        <caption>Rozana naye users</caption>
        <tbody>
          {data.map((d) => (
            <tr key={d.day}>
              <th>{dayLabel(d.day)}</th>
              <td>{d.count}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
