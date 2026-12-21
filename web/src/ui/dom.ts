import { safeLink } from '../contracts';

export function el<T extends HTMLElement = HTMLElement>(id: string): T {
  const found = document.getElementById(id);
  if (!found) throw new Error('Missing page element: ' + id);
  return found as T;
}
export function node<K extends keyof HTMLElementTagNameMap>(tag: K, content?: string, className?: string) {
  const elem = document.createElement(tag);
  if (content !== undefined) elem.textContent = content;
  if (className) elem.className = className;
  return elem;
}
export function link(url: unknown, label: string) {
  const href = safeLink(url);
  if (!href) return node('span', label);
  const anchor = node('a', label);
  anchor.href = href; anchor.target = '_blank'; anchor.rel = 'noopener noreferrer'; anchor.referrerPolicy = 'no-referrer';
  return anchor;
}
export function saved(key: string): string | null { try { return localStorage.getItem(key); } catch { return null; } }
export function save(key: string, value: string) { try { localStorage.setItem(key, value); } catch { /* Optional preference. */ } }
export function revealed(id: string, open: boolean) { el(id).hidden = !open; }
