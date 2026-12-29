// Per graph pass. Rebuilding a larger graph starts a fresh search.
export function searchBudget(depth, overrides = {}) {
  const limits = {
    depth,
    queue: 55000,
    visited: 12000,
    states: 24,
    reverse: 2500,
    ...overrides,
  };
  const observed = { depth: 0, queue: 0, visited: 0, states: 0, reverse: 0 };
  const dropped = {};
  function allow(kind, size) {
    observed[kind] = Math.max(observed[kind], size);
    if (size <= limits[kind]) return true;
    dropped[kind] = (dropped[kind] || 0) + size - limits[kind];
    return false;
  }
  function summary() {
    const reasons = Object.keys(dropped).map((kind) => ({
      kind,
      limit: limits[kind],
      observed: observed[kind],
      dropped: dropped[kind],
    }));
    return { truncated: !!reasons.length, reasons, limits, observed };
  }
  return { limits, allow, summary };
}
