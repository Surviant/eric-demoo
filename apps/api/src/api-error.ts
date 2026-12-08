/** An expected problem the website can explain, identified by a stable code. */
export class ApiError extends Error {
  constructor(readonly code: string, readonly httpStatus: number) {
    super(code);
  }
}
