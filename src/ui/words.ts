/** People, rounded for reading. */
export const people = (n: number): string => (n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e7 ? 1 : 2)} million` : (Math.round(n / 100) * 100).toLocaleString('en'));

export const citySize = (n: number): string => (n > 100000 ? 'A great metropolis' : n > 40000 ? 'A great city' : n > 15000 ? 'A city' : n > 4000 ? 'A town' : 'A village');

export const cityWords = (n: number): string => `${citySize(n)} of ${people(Math.max(100, n))}`;
