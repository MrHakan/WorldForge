/** Remembers every value a province attribute has had, so any year can be looked up. */
export class ChangeLog {
  private years: number[][];
  private values: number[][];

  constructor(size: number, initial: (i: number) => number) {
    this.years = Array.from({ length: size }, () => [0]);
    this.values = Array.from({ length: size }, (_, i) => [initial(i)]);
  }

  set(i: number, year: number, value: number): void {
    const y = this.years[i];
    const v = this.values[i];
    const last = y.length - 1;
    if (v[last] === value) return;
    if (y[last] === year) {
      v[last] = value;
      // Changing back within the same year leaves no trace.
      if (last > 0 && v[last - 1] === value) {
        y.pop();
        v.pop();
      }
      return;
    }
    y.push(year);
    v.push(value);
  }

  at(i: number, year: number): number {
    const y = this.years[i];
    let lo = 0;
    let hi = y.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (y[mid] <= year) lo = mid;
      else hi = mid - 1;
    }
    return this.values[i][lo];
  }

  /** Every [year, value] pair for one province. */
  spans(i: number): [number, number][] {
    return this.years[i].map((y, k) => [y, this.values[i][k]]);
  }
}
