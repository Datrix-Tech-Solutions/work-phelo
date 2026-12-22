/**
 * Nest 10 translates Multer errors by message rather than by code.
 * Multer 2.5 changed the unexpected-field message and added client errors.
 * Only translate known input errors; leave storage and internal failures alone.
 */
export function multipartClientErrorMessage(exception: unknown): string | undefined {
  if (!(exception instanceof Error) || exception.name !== 'MulterError') {
    return undefined;
  }

  switch ((exception as Error & { code?: unknown }).code) {
    case 'LIMIT_UNEXPECTED_FILE':
      return 'Unexpected field';
    case 'LIMIT_FIELD_NESTING':
      return 'Multipart field nesting limit exceeded';
    case 'LIMIT_FIELD_ARRAY_INDEX':
      return 'Multipart field array index limit exceeded';
    case 'INVALID_FIELD_NAME':
      return 'Invalid multipart field name';
    default:
      return undefined;
  }
}
