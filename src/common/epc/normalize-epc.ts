/** The form EPCs are stored and compared in: whitespace stripped, uppercase. */
export function normalizeEpc(epc: string): string {
  return epc.replace(/\s/g, '').toUpperCase();
}
