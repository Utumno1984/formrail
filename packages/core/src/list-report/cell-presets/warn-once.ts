/** The development warnings of one preset instance: the first one is logged, never one per row. */
export function warnOnce(preset: string): (message: string) => void {
  let warned = false;
  return (message) => {
    if (warned || process.env.NODE_ENV === 'production') return;
    warned = true;
    console.warn(`[formrail] ${preset}: ${message}`);
  };
}
