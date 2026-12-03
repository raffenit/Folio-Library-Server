/** ABS genre/tag delete routes take the name base64-encoded (UTF-8), then URI-encoded. */
export function absMetadataParam(name: string): string {
  const bytes = new TextEncoder().encode(name);
  let binary = '';
  bytes.forEach(b => { binary += String.fromCharCode(b); });
  return encodeURIComponent(btoa(binary));
}
