/** Save data as a file in the browser's downloads. */
export function downloadFile(name: string, text: string, type = 'application/json;charset=utf-8') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

export const downloadJson = (name: string, data: unknown) => downloadFile(name, JSON.stringify(data, null, 2));

/** A name safe for a file: letters, digits, dots, dashes and underscores. */
export const fileSlug = (s: string) => s.trim().replace(/[^\w.-]+/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '') || 'export';
