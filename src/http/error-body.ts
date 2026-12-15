export type ErrorName =
  | 'BadRequest'
  | 'Conflict'
  | 'InternalError'
  | 'NotFound'
  | 'TooManyRequests'
  | 'Unauthorized'
  | 'ValidationError';

/** Every error response has this shape (`Error` in openapi.yaml). */
export type ErrorBody = {
  error: ErrorName;
  message: string;
  /** Field name to what is wrong with it; only for `ValidationError`. */
  fields?: Readonly<Record<string, string>>;
};

export function errorBody(error: ErrorName, message: string, fields?: ErrorBody['fields']): ErrorBody {
  return fields ? { error, message, fields } : { error, message };
}
