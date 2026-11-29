import { generateShortCode } from './short-code.util';

describe('generateShortCode', () => {
  it('should generate an 11-character URL-safe string matching ^[A-Za-z0-9_-]{11}$', () => {
    for (let i = 0; i < 100; i++) {
      const code = generateShortCode();
      expect(code).toHaveLength(11);
      expect(code).toMatch(/^[A-Za-z0-9_-]{11}$/);
    }
  });

  it('should produce unique codes across a batch of 5,000 invocations', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 5000; i++) {
      seen.add(generateShortCode());
    }
    expect(seen.size).toBe(5000);
  });
});
