// The settings of the first agent of the cluster, which works on this same computer with the shared model. JSON is YAML too.
export function agentSettings(s) {
  const provider = s.model.source === 'mock' ? { id: 'mock', type: 'mock', simulatedLatencyMs: 200 } : { id: 'ollama', type: 'ollama', url: s.model.ollamaUrl };
  return {
    controller: 'cluster:8521',
    name: 'workbench',
    mode: 'standard',
    consent: { accepted: true, by: s.admin.email },
    limits: {
      // The model runs in another container of the same computer, so the load of the computer must not stop the work.
      maxCpuPercent: 100,
      maxMemoryMb: 384,
      maxConcurrentTasks: 2,
      allowGpu: true,
      allowOnBattery: true,
      minBatteryPercent: 0,
      maxTemperatureC: 0,
      maxClassification: 'internal',
    },
    providers: [provider],
  };
}
