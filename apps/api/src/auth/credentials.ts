import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { Matches } from 'class-validator';
import { randomInt } from 'crypto';

// No 0/o or 1/l/i, so it can be read off paper and typed on a phone.
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

export const temporaryPassword = () =>
  Array.from({ length: 10 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');

/** Stores one form of each number: 0999 123 456 and 265999123456 become +265999123456. */
export function normalizePhone(value: string) {
  const digits = value.replace(/[\s()-]/g, '');
  if (/^0\d{9}$/.test(digits)) return `+265${digits.slice(1)}`;
  if (/^265\d{9}$/.test(digits)) return `+${digits}`;
  return digits;
}

export const Phone = () =>
  applyDecorators(
    Transform(({ value }) => (typeof value === 'string' ? normalizePhone(value) : value)),
    Matches(/^\+\d{9,15}$/, { message: 'phone must look like 0999123456 or +265999123456' }),
  );