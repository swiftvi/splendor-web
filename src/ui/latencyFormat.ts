export function formatLatencyMs(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) {
    return '测速中';
  }
  if (ms < 1) {
    return '<1ms';
  }
  if (ms < 10) {
    return `${ms.toFixed(1)}ms`;
  }
  return `${Math.round(ms)}ms`;
}

export function getLatencyToneClass(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) {
    return 'text-[#a99e8a]';
  }
  if (ms <= 40) {
    return 'text-[#6be0a6]';
  }
  if (ms <= 120) {
    return 'text-[#e5c676]';
  }
  return 'text-[#ea8e9a]';
}

export function getLatencyDotClass(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) {
    return 'bg-[#a99e8a]';
  }
  if (ms <= 40) {
    return 'bg-[#52d195]';
  }
  if (ms <= 120) {
    return 'bg-[#e5c676]';
  }
  return 'bg-[#ea8e9a]';
}
