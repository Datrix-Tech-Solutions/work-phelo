import { ean13CheckDigit, generateEan13, isValidEan13 } from './barcode';

describe('barcode', () => {
  it('computes the EAN-13 check digit', () => {
    expect(ean13CheckDigit('400638133393')).toBe(1); // 4006381333931
    expect(isValidEan13('4006381333931')).toBe(true);
    expect(isValidEan13('4006381333932')).toBe(false);
    expect(isValidEan13('123')).toBe(false);
  });

  it('generates valid in-store codes', () => {
    for (let i = 0; i < 200; i++) {
      const code = generateEan13();
      expect(code).toHaveLength(13);
      expect(code[0]).toBe('2');
      expect(isValidEan13(code)).toBe(true);
    }
  });

  it('is driven by the random source', () => {
    expect(generateEan13(() => 0)).toBe('2000000000008');
  });
});
