import { absMetadataParam } from '../absMetadataParam';

describe('absMetadataParam', () => {
  it('base64-encodes UTF-8 names the way ABS decodes them', () => {
    for (const name of ['Sci-Fi & Fantasy', 'Audiobook, Psychology, Neuroscience', 'Café / Ñoño']) {
      const decoded = Buffer.from(decodeURIComponent(absMetadataParam(name)), 'base64').toString();
      expect(decoded).toBe(name);
    }
  });

  it('is safe in a URL path segment', () => {
    expect(absMetadataParam('???>>>')).not.toMatch(/[/+=?]/);
  });
});
