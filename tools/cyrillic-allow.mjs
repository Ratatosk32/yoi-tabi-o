const ALLOWED_DIR = 'app/journey/data/ru/';

export function cyrillicAllowed(path) {
  const p = String(path).split('\\').join('/');
  return p.startsWith(ALLOWED_DIR) && !p.slice(ALLOWED_DIR.length).includes('/') && p.endsWith('.json');
}
