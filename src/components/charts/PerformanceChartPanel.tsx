import { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

type MetricTab = 'cpu' | 'memory' | 'network';
type RangeKey = '5m' | '15m' | '1h';

interface SeriesPoint {
  time: string;
  cpu: number;
  memory: number;
  network: number;
}

const DEMO_SERIES: Record<RangeKey, SeriesPoint[]> = {
  '5m': [
    { time: '-5m', cpu: 18, memory: 46, network: 1.4 },
    { time: '-4m', cpu: 22, memory: 47, network: 2.1 },
    { time: '-3m', cpu: 31, memory: 49, network: 5.8 },
    { time: '-2m', cpu: 24, memory: 48, network: 3.2 },
    { time: '-1m', cpu: 19, memory: 48, network: 1.8 },
    { time: 'Now', cpu: 21, memory: 49, network: 2.4 },
  ],
  '15m': [
    { time: '-15m', cpu: 14, memory: 42, network: 0.9 },
    { time: '-12m', cpu: 26, memory: 45, network: 4.3 },
    { time: '-9m', cpu: 39, memory: 51, network: 8.1 },
    { time: '-6m', cpu: 28, memory: 49, network: 3.5 },
    { time: '-3m', cpu: 22, memory: 48, network: 2.2 },
    { time: 'Now', cpu: 21, memory: 49, network: 2.4 },
  ],
  '1h': [
    { time: '-60m', cpu: 12, memory: 38, network: 0.6 },
    { time: '-48m', cpu: 19, memory: 41, network: 1.9 },
    { time: '-36m', cpu: 44, memory: 54, network: 12.4 },
    { time: '-24m', cpu: 33, memory: 52, network: 6.2 },
    { time: '-12m', cpu: 24, memory: 49, network: 2.8 },
    { time: 'Now', cpu: 21, memory: 49, network: 2.4 },
  ],
};

const TAB_META: Record<MetricTab, { label: string; unit: string; color: string; domainMax: number }> = {
  cpu: { label: 'CPU', unit: '%', color: 'var(--accent)', domainMax: 100 },
  memory: { label: 'Memory', unit: '%', color: 'var(--status-success)', domainMax: 100 },
  network: { label: 'Network', unit: 'Mbps', color: '#8ca4bd', domainMax: 16 },
};

export function PerformanceChartPanel() {
  const [activeTab, setActiveTab] = useState<MetricTab>('cpu');
  const [range, setRange] = useState<RangeKey>('15m');

  const meta = TAB_META[activeTab];
  const data = useMemo(() => DEMO_SERIES[range], [range]);
  const latestValue = data[data.length - 1]?.[activeTab] ?? 0;

  return (
    <section className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5">
      <div className="flex flex-col gap-4 border-b border-[var(--border-subtle)] pb-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex flex-wrap items-baseline gap-2.5">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">Performance history</h2>
            <span className="text-[11px] text-[var(--status-warning)]">
              Demonstration data · Not live telemetry
            </span>
          </div>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            Illustrative {meta.label.toLowerCase()} chart architecture prepared for real-time desktop sampling.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)] p-0.5">
            {(['cpu', 'memory', 'network'] as MetricTab[]).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setActiveTab(tab)}
                className={`whitespace-nowrap rounded-sm px-3 py-1.5 text-xs font-medium transition-colors ${
                  activeTab === tab
                    ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {TAB_META[tab].label}
              </button>
            ))}
          </div>

          <div className="flex items-center rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)] p-0.5">
            {(['5m', '15m', '1h'] as RangeKey[]).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setRange(key)}
                className={`whitespace-nowrap rounded-sm px-2.5 py-1.5 font-mono-tabular text-[11px] transition-colors ${
                  range === key
                    ? 'bg-[var(--bg-elevated)] text-[var(--accent)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {key}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="mt-4 flex items-baseline justify-between">
        <div className="flex items-baseline gap-2">
          <span className="font-mono-tabular text-2xl font-semibold text-[var(--text-primary)]">
            {latestValue}
          </span>
          <span className="text-xs text-[var(--text-secondary)]">{meta.unit}</span>
          <span className="ml-2 text-[11px] text-[var(--text-muted)]">
            Sample endpoint ({range})
          </span>
        </div>
        <span className="hidden text-[11px] text-[var(--text-muted)] sm:inline">
          Live feed attaches via Electron IPC
        </span>
      </div>

      <div className="mt-4 h-[230px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 8, right: 12, left: -18, bottom: 0 }}>
            <defs>
              <linearGradient id={`oracle-grad-${activeTab}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor={meta.color} stopOpacity={0.22} />
                <stop offset="95%" stopColor={meta.color} stopOpacity={0.0} />
              </linearGradient>
            </defs>
            <CartesianGrid stroke="var(--border-subtle)" strokeDasharray="3 3" vertical={false} />
            <XAxis
              dataKey="time"
              tick={{ fill: 'var(--text-muted)', fontSize: 11 }}
              axisLine={{ stroke: 'var(--border-subtle)' }}
              tickLine={false}
            />
            <YAxis
              domain={[0, meta.domainMax]}
              tick={{ fill: 'var(--text-muted)', fontSize: 11 }}
              axisLine={false}
              tickLine={false}
            />
            <Tooltip
              contentStyle={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-default)',
                borderRadius: '4px',
                fontSize: '12px',
                color: 'var(--text-primary)',
              }}
              labelStyle={{ color: 'var(--text-secondary)', marginBottom: '2px' }}
              formatter={(value: unknown) => [`${String(value)} ${meta.unit} (demo)`, meta.label]}
            />
            <Area
              type="monotone"
              dataKey={activeTab}
              stroke={meta.color}
              strokeWidth={1.8}
              fill={`url(#oracle-grad-${activeTab})`}
              isAnimationActive={false}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
}
