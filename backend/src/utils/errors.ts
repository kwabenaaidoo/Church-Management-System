export class AppError extends Error {
  constructor(public status: number, message: string, public code = 'ERROR', public data?: unknown) {
    super(message);
  }
}
export const notFound = (what: string) => new AppError(404, `${what} not found.`, 'NOT_FOUND');
export const forbidden = (message = 'You do not have permission to do that.') => new AppError(403, message, 'FORBIDDEN');
