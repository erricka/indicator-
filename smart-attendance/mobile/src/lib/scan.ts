/** Result handed from the QR scanner back to the screen that opened it. */
type Listener = (value: string) => void;
let listener: Listener | null = null;

export const scanBus = {
  listen(fn: Listener) {
    listener = fn;
    return () => {
      if (listener === fn) listener = null;
    };
  },
  emit(value: string) {
    listener?.(value);
  },
};

/** `khatt-invite:{company}:{employee_code}` from the admin's “Connect app” QR. */
export function parseInvite(value: string) {
  const m = /^khatt-invite:([a-z0-9-]+):(.+)$/.exec(value.trim());
  return m ? { company: m[1], employeeCode: m[2] } : null;
}
