/** A 400 for rules that a JSON schema cannot express. The error handler sends `fields` as the contract does. */
export class InvalidFieldsError extends Error {
  public override name: string = 'InvalidFieldsError';

  public constructor(public readonly fields: Readonly<Record<string, string>>) {
    super('Some fields are invalid.');
  }
}
