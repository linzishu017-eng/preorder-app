export class ApiError extends Error {
  constructor(status, code, message, fields = [], retryAfter) {
    super(message); Object.assign(this, { status, code, fields, retryAfter });
  }
}
export const fail = (status, code, message, fields) => { throw new ApiError(status, code, message, fields); };
export const notFound = () => fail(404, 'RESOURCE_NOT_FOUND', 'Resource not found.');
export const invalid = (message) => fail(422, 'VALIDATION_FAILED', message);
export function version(row, expected) {
  if (row.version !== expected) fail(409, 'VERSION_CONFLICT', 'The record has changed. Reload and try again.');
}
