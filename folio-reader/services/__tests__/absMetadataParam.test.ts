import { absMetadataParam } from '../absMetadataParam';

describe('absMetadataParam', () => {
  it('base64-encodes UTF-8 names the way ABS decodes them', () => {
    for (const name of ['Sci-Fi & Fantasy', 'Audiobook, Psychology, Neuroscience', 'Café / Ñoño']) {
      const decoded = Buffer.from(decodeURIComponent(absMetadataParam(name)), 'base64').toString();
      expect(decoded).toBe(name);
    }
  });

  it('never contains characters a proxy could treat as path or query syntax', () => {
    for (const name of ['???>>>', '~~~', '\u00ff\u00fe?']) {
      const param = absMetadataParam(name);
      expect(param).toMatch(/^[A-Za-z0-9_-]+$/);
      expect(Buffer.from(decodeURIComponent(param), 'base64').toString()).toBe(name);
    }
  });
});
