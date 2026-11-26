// Passes a scanned barcode from the scanner screen back to whoever opened it.
type Handler = (code: string) => void;
let handler: Handler | null = null;

export function setScanHandler(fn: Handler | null) {
  handler = fn;
}

export function emitScan(code: string): boolean {
  if (!handler) return false;
  handler(code);
  return true;
}
