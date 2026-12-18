'use client';

import { useRef, ClipboardEvent, KeyboardEvent } from 'react';
import { cn } from '@/lib/utils';

interface OtpInputProps {
  /** One digit per box, empty string for a box not yet filled. */
  digits: string[];
  onChange: (digits: string[]) => void;
}

export function OtpInput({ digits, onChange }: OtpInputProps) {
  const inputRefs = useRef<(HTMLInputElement | null)[]>([]);
  const length = digits.length;

  const handleChange = (index: number, value: string) => {
    const char = value.replace(/\D/g, '').slice(-1);
    const next = [...digits];
    next[index] = char;
    onChange(next);
    if (char && index < length - 1) inputRefs.current[index + 1]?.focus();
  };

  const handleKeyDown = (index: number, e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !digits[index] && index > 0) {
      inputRefs.current[index - 1]?.focus();
    }
  };

  const handlePaste = (e: ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, length);
    onChange(digits.map((digit, i) => pasted[i] ?? digit));
    inputRefs.current[Math.min(pasted.length, length - 1)]?.focus();
  };

  return (
    <div className="flex justify-center gap-3">
      {digits.map((digit, i) => (
        <input
          key={i}
          ref={(el) => {
            inputRefs.current[i] = el;
          }}
          type="text"
          inputMode="numeric"
          autoComplete={i === 0 ? 'one-time-code' : 'off'}
          autoFocus={i === 0}
          aria-label={`Digit ${i + 1}`}
          maxLength={1}
          value={digit}
          onChange={(e) => handleChange(i, e.target.value)}
          onKeyDown={(e) => handleKeyDown(i, e)}
          onPaste={handlePaste}
          className={cn(
            'w-11 h-13 text-center text-lg font-semibold border rounded-input bg-transparent',
            'focus:outline-none focus:ring-2 focus:ring-brand focus:border-brand',
            'transition-colors text-foreground/95',
            digit ? 'border-brand' : 'border-foreground/25',
          )}
        />
      ))}
    </div>
  );
}
