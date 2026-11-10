/** Returns `value` if it is a finite number > 0, otherwise `fallback`. Not exported from the package. */
export function positiveOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback;
}
