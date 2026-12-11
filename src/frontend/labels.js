// Pure display helpers shared by the UI Kit screens (unit-tested).

export function verdictAppearance(verdict) {
  return { GO: 'success', CHECK: 'moved', STOP: 'removed' }[verdict] || 'default';
}

export function severityAppearance(severity) {
  return { stop: 'removed', check: 'moved', info: 'default' }[severity] || 'default';
}

export function verdictHeadline(verdict) {
  return {
    GO: 'Context is consistent',
    CHECK: 'Context changed – review before you continue',
    STOP: 'Blocked or contradictory – resolve first',
  }[verdict] || 'Unknown';
}
