export const mainNav = [
  { href: '/portfolio/', label: 'Portfolio' },
  { href: '/services/', label: 'Services' },
  { href: '/about/', label: 'About' },
  { href: '/journal/', label: 'Journal' },
  { href: '/contact/', label: 'Contact' },
] as const;

/** True when `path` is `href` or a child of it (for aria-current). */
export function isCurrent(path: string, href: string) {
  const norm = (p: string) => (p.endsWith('/') ? p : `${p}/`);
  return href === '/' ? norm(path) === '/' : norm(path).startsWith(norm(href));
}
