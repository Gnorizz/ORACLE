import type {
  SimulationConfidenceLevel,
  SimulationScenarioType,
} from '../../types/oracle';

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || Number.isNaN(bytes)) return '—';
  if (bytes === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(Math.abs(bytes)) / Math.log(1024));
  const safeI = Math.min(units.length - 1, Math.max(0, i));
  const val = bytes / Math.pow(1024, safeI);
  return `${val.toFixed(safeI >= 2 ? 1 : 0)} ${units[safeI]}`;
}

export function formatPercent(percent: number | null | undefined): string {
  if (percent === null || percent === undefined || Number.isNaN(percent)) return '—';
  return `${percent.toFixed(1)}%`;
}

export function getScenarioTypeMeta(type: SimulationScenarioType): {
  label: string;
  shortLabel: string;
  description: string;
  accentColor: string;
} {
  switch (type) {
    case 'startup':
      return {
        label: 'Startup Optimisation',
        shortLabel: 'Startup',
        description:
          'Simulates disabling sign-in boot entries, calculating impact reduction and correlated runtime memory.',
        accentColor: 'var(--accent)',
      };
    case 'process':
      return {
        label: 'Process Reduction',
        shortLabel: 'Processes',
        description:
          'Models closure of running processes/apps with conservative working set memory reclaim ranges.',
        accentColor: '#38bdf8',
      };
    case 'storage':
      return {
        label: 'Storage Reclaim / Move',
        shortLabel: 'Storage',
        description:
          'Models freeing disk space or moving data between local volumes with capacity headroom checks.',
        accentColor: '#a78bfa',
      };
    case 'hardware':
      return {
        label: 'Hardware Capacity Expansion',
        shortLabel: 'Hardware',
        description:
          'Simulates theoretical hardware upgrades (RAM expansion, NVMe/SSD capacity additions).',
        accentColor: '#34d399',
      };
    case 'custom':
      return {
        label: 'Custom Multi-Vector Scenario',
        shortLabel: 'Custom',
        description:
          'Combines multiple compatible optimizations across startup, processes, storage, and hardware.',
        accentColor: '#f59e0b',
      };
  }
}

export function getConfidenceBadgeMeta(level: SimulationConfidenceLevel): {
  label: string;
  bgClass: string;
  textClass: string;
  borderClass: string;
} {
  switch (level) {
    case 'high':
      return {
        label: 'High Confidence',
        bgClass: 'bg-emerald-500/10',
        textClass: 'text-emerald-400',
        borderClass: 'border-emerald-500/30',
      };
    case 'moderate':
      return {
        label: 'Moderate Confidence',
        bgClass: 'bg-sky-500/10',
        textClass: 'text-sky-400',
        borderClass: 'border-sky-500/30',
      };
    case 'cautious':
      return {
        label: 'Cautious Estimate',
        bgClass: 'bg-amber-500/10',
        textClass: 'text-amber-400',
        borderClass: 'border-amber-500/30',
      };
    case 'theoretical':
      return {
        label: 'Theoretical Model',
        bgClass: 'bg-purple-500/10',
        textClass: 'text-purple-400',
        borderClass: 'border-purple-500/30',
      };
  }
}

export interface SimulationPreset {
  id: string;
  title: string;
  subtitle: string;
  scenarioType: SimulationScenarioType;
  badge: string;
}

export const SIMULATION_PRESETS: SimulationPreset[] = [
  {
    id: 'preset-clean-boot',
    title: 'Clean Boot Profile',
    subtitle: 'Evaluate disabling high-impact startup items to reduce sign-in load.',
    scenarioType: 'startup',
    badge: 'Startup',
  },
  {
    id: 'preset-process-triage',
    title: 'Background App Triage',
    subtitle: 'Model closing selected user applications to inspect memory reclaim bands.',
    scenarioType: 'process',
    badge: 'Memory',
  },
  {
    id: 'preset-storage-headroom',
    title: 'System Drive Headroom',
    subtitle: 'Simulate freeing space on a discovered volume against the 85% threshold.',
    scenarioType: 'storage',
    badge: 'Storage',
  },
  {
    id: 'preset-hardware-32gb',
    title: 'Memory Capacity Expansion',
    subtitle: 'Evaluate how increasing installed RAM affects measured memory utilisation.',
    scenarioType: 'hardware',
    badge: 'Hardware',
  },
];
