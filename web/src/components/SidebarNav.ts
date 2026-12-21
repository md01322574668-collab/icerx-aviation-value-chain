import { revealed } from '../ui/dom';
import { s } from '../state/store';
import type { View } from '../state/store';

export function setView(next: View, onView: () => void) {
  s.view = next;
  for (const button of document.querySelectorAll<HTMLButtonElement>('button[data-view]')) {
    if (button.dataset.view === next) button.setAttribute('aria-current', 'true');
    else button.removeAttribute('aria-current');
    revealed('panel-' + button.dataset.view, button.dataset.view === next);
  }
  onView();
}

export function bindSidebar(onView: () => void) {
for (const b of document.querySelectorAll<HTMLButtonElement>('button[data-view]')) b.addEventListener('click', () => setView(b.dataset.view as View, onView));
}
