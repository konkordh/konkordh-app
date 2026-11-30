import os from "node:os";

import { app, ipcMain } from "electron";

/**
 * Konkord: processor and memory used by the app, for the developer stats
 * (how heavy a stream is on this computer). Processor is a share of the whole
 * computer (all cores), per kind of process (Browser, GPU, Tab, Utility).
 */
export function initMetrics() {
  const cores = os.availableParallelism?.() ?? os.cpus().length;

  ipcMain.handle("metrics", () => {
    const byType: Record<string, { cpu: number; memoryMb: number }> = {};
    for (const proc of app.getAppMetrics()) {
      const entry = (byType[proc.type] ??= { cpu: 0, memoryMb: 0 });
      // idle processes can report a tiny negative usage
      entry.cpu += Math.max(0, proc.cpu.percentCPUUsage) / cores;
      entry.memoryMb += proc.memory.workingSetSize / 1024;
    }
    const system = 100 * (1 - os.freemem() / os.totalmem());
    return { byType, cores, memoryUsedPercent: system };
  });
}
