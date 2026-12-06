export type SparkSeries = {
  values: number[];
  color: string;
  fill?: string;
  dashed?: boolean;
};

export function Sparkline({
  series,
  max,
  height = 44,
}: {
  series: SparkSeries[];
  max?: number;
  height?: number;
}) {
  const width = 200;
  const pad = 4;
  const drawable = series.filter((item) => item.values.length >= 2);
  if (drawable.length === 0) {
    return <div className="skel" style={{ height, opacity: 0.4 }} aria-hidden="true" />;
  }
  const top = Math.max(max ?? 0, ...drawable.flatMap((item) => item.values), 1e-9);
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      style={{ width: "100%", height, display: "block" }}
      aria-hidden="true"
    >
      {drawable.map((item) => {
        const step = width / (item.values.length - 1);
        const points = item.values.map((value, index) => {
          const y = height - pad - (Math.min(value, top) / top) * (height - pad * 2);
          return `${(index * step).toFixed(1)},${y.toFixed(1)}`;
        });
        return (
          <g key={item.color + String(item.dashed)}>
            {item.fill ? (
              <path
                d={`M${points.join(" L")} L${width} ${height} L0 ${height}Z`}
                fill={item.fill}
              />
            ) : null}
            <polyline
              points={points.join(" ")}
              fill="none"
              stroke={item.color}
              strokeWidth={item.dashed ? 1.4 : 1.6}
              strokeDasharray={item.dashed ? "3 3" : undefined}
              vectorEffect="non-scaling-stroke"
            />
          </g>
        );
      })}
    </svg>
  );
}
