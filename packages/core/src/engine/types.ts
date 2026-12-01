/**
 * Engine interfaces (docs/ROADMAP.md §5, docs/ARCHITECTURE.md §2). Phase 0 defines the seams; the
 * concrete scheduler + runner land in Phase 1.
 */

export interface RunSummary {
  trigger: string;
  scanned: number;
  matched: number;
  actions: number;
  dryRun: boolean;
  errors: string[];
}

export interface Runner {
  runTrigger(name: string, options?: { dryRun?: boolean }): Promise<RunSummary>;
}

export interface Scheduler {
  start(): void;
  stop(): Promise<void>;
}
