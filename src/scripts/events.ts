// Fires analytics events for any element marked data-event (WhatsApp / call links).
import { track } from '../lib/track';

document.addEventListener('click', (e) => {
  const el = (e.target as Element | null)?.closest<HTMLElement>('[data-event]');
  const name = el?.dataset.event;
  if (name === 'whatsapp_click' || name === 'call_click') track(name, { page: location.pathname });
});
