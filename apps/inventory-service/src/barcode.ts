import { randomInt } from 'crypto';

/** EAN-13 check digit for the first twelve digits. */
export function ean13CheckDigit(digits12: string): number {
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(digits12[i]) * (i % 2 === 0 ? 1 : 3);
  return (10 - (sum % 10)) % 10;
}

export function isValidEan13(code: string): boolean {
  return /^\d{13}$/.test(code) && ean13CheckDigit(code.slice(0, 12)) === Number(code[12]);
}

/**
 * A new EAN-13 for in-store use: prefix 2 (the range GS1 reserves for it), eleven random digits
 * and the check digit.
 */
export function generateEan13(random: (max: number) => number = randomInt): string {
  let body = '2';
  for (let i = 0; i < 11; i++) body += String(random(10));
  return body + ean13CheckDigit(body);
}
