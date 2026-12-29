// Contract forms must remain usable in a browser with storage disabled.
export function savedContractValue(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}

export function saveContractValue(key: string, value: string): void {
  try { localStorage.setItem(key, value); } catch { /* The form retains the current value. */ }
}
