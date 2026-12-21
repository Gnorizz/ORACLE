import { lazy, Suspense } from 'react';
import { ErrorBoundary } from '../components/common/ErrorBoundary';
import { ToastBar } from '../components/common/ToastBar';
import { CommandPalette } from '../components/layout/CommandPalette';
import { ContextualAssistantDrawer } from '../components/layout/ContextualAssistantDrawer';
import { TitleBar } from '../components/layout/TitleBar';
import { Sidebar } from '../components/navigation/Sidebar';
import { OracleProvider, useOracle } from './providers/OracleProvider';

const OverviewModule = lazy(() =>
  import('../modules/overview/OverviewModule').then((m) => ({ default: m.OverviewModule }))
);
const WorkspaceModule = lazy(() =>
  import('../modules/workspace/WorkspaceModule').then((m) => ({ default: m.WorkspaceModule }))
);
const OracleAIModule = lazy(() =>
  import('../modules/oracle-ai/OracleAIModule').then((m) => ({ default: m.OracleAIModule }))
);
const BlackBoxModule = lazy(() =>
  import('../modules/black-box/BlackBoxModule').then((m) => ({ default: m.BlackBoxModule }))
);
const SimulationModule = lazy(() =>
  import('../modules/simulation/SimulationModule').then((m) => ({ default: m.SimulationModule }))
);
const SettingsModule = lazy(() =>
  import('../modules/settings/SettingsModule').then((m) => ({ default: m.SettingsModule }))
);
const ApplicationsModule = lazy(() =>
  import('../modules/applications/ApplicationsModule').then((m) => ({ default: m.ApplicationsModule }))
);
const StorageModule = lazy(() =>
  import('../modules/storage/StorageModule').then((m) => ({ default: m.StorageModule }))
);
const ProcessesModule = lazy(() =>
  import('../modules/processes/ProcessesModule').then((m) => ({ default: m.ProcessesModule }))
);
const NetworkModule = lazy(() =>
  import('../modules/network/NetworkModule').then((m) => ({ default: m.NetworkModule }))
);
const FilesModule = lazy(() =>
  import('../modules/files/FilesModule').then((m) => ({ default: m.FilesModule }))
);
const StartupModule = lazy(() =>
  import('../modules/startup/StartupModule').then((m) => ({ default: m.StartupModule }))
);
const MaintenanceModule = lazy(() =>
  import('../modules/maintenance/MaintenanceModule').then((m) => ({ default: m.MaintenanceModule }))
);
const QuickActionsModule = lazy(() =>
  import('../modules/quick-actions/QuickActionsModule').then((m) => ({ default: m.QuickActionsModule }))
);
const SystemModule = lazy(() =>
  import('../modules/system/SystemModule').then((m) => ({ default: m.SystemModule }))
);

function ModuleSkeleton() {
  return (
    <div className="mx-auto w-full max-w-[1320px] space-y-5 p-6 lg:p-8" aria-busy="true">
      <div className="h-7 w-48 rounded bg-[var(--bg-card)]" />
      <div className="h-4 w-80 rounded bg-[var(--bg-elevated)]" />
      <div className="grid grid-cols-1 gap-4 pt-2 sm:grid-cols-2 xl:grid-cols-4">
        <div className="h-32 rounded border border-[var(--border-subtle)] bg-[var(--bg-card)]" />
        <div className="h-32 rounded border border-[var(--border-subtle)] bg-[var(--bg-card)]" />
        <div className="h-32 rounded border border-[var(--border-subtle)] bg-[var(--bg-card)]" />
        <div className="h-32 rounded border border-[var(--border-subtle)] bg-[var(--bg-card)]" />
      </div>
    </div>
  );
}

function ActiveModule() {
  const { activeRoute, ready } = useOracle();
  if (!ready) return <ModuleSkeleton />;

  switch (activeRoute) {
    case 'overview':
      return <OverviewModule />;
    case 'applications':
      return <ApplicationsModule />;
    case 'storage':
      return <StorageModule />;
    case 'processes':
      return <ProcessesModule />;
    case 'network':
      return <NetworkModule />;
    case 'files':
      return <FilesModule />;
    case 'startup':
      return <StartupModule />;
    case 'maintenance':
      return <MaintenanceModule />;
    case 'quick-actions':
      return <QuickActionsModule />;
    case 'system':
      return <SystemModule />;
    case 'workspace':
      return <WorkspaceModule />;
    case 'oracle-ai':
      return <OracleAIModule />;
    case 'black-box':
      return <BlackBoxModule />;
    case 'simulation':
      return <SimulationModule />;
    case 'settings':
      return <SettingsModule />;
  }
}

function OracleShell() {
  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-[var(--bg-primary)] text-[var(--text-primary)]">
      <TitleBar />
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <Sidebar />
        <main className="oracle-scroll min-w-0 flex-1 overflow-y-auto bg-[var(--bg-primary)]">
          <ErrorBoundary>
            <Suspense fallback={<ModuleSkeleton />}>
              <ActiveModule />
            </Suspense>
          </ErrorBoundary>
        </main>
        <ContextualAssistantDrawer />
      </div>
      <CommandPalette />
      <ToastBar />
    </div>
  );
}

export default function OracleApp() {
  return (
    <OracleProvider>
      <OracleShell />
    </OracleProvider>
  );
}
