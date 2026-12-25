/** Plausible custom events (no-op when analytics is off or blocked). */
declare global {
  interface Window { plausible?: (event: string, options?: { props?: Record<string, string> }) => void }
}

export function track(event: 'enquiry_submitted' | 'whatsapp_click' | 'call_click', props?: Record<string, string>) {
  try { window.plausible?.(event, props ? { props } : undefined); } catch { /* ignore */ }
}
