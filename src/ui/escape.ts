export function esc(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function dirLabel(dir: 'ltr' | 'rtl'): string {
  return dir === 'ltr' ? 'L → R' : 'R → L';
}

export function dirWords(dir: 'ltr' | 'rtl'): string {
  return dir === 'ltr' ? 'left to right' : 'right to left';
}
