/**
 * ABS genre/tag delete routes take the name base64-encoded (UTF-8). Use the
 * URL-safe alphabet without padding: Node's base64 decoder accepts it, and it
 * has no `/` for the web proxy to turn into a path separator.
 */
export function absMetadataParam(name: string): string {
  const bytes = new TextEncoder().encode(name);
  let binary = '';
  bytes.forEach(b => { binary += String.fromCharCode(b); });
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
