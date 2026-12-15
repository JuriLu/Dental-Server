import type { ClinicRepository } from '../clinic/clinic-repository';
import { DEFAULT_CLINIC } from '../clinic/clinic';
import type { Counters } from '../database/counters';

const COUNTER = 'invoices';

/**
 * Invoice numbers. The counter is the truth: it only goes up, so a number is never repeated, also when an
 * invoice is deleted or when the clinic form (which sends `invoice.nextNumber` back on every save) is stale.
 * `invoice.nextNumber` in the clinic profile is where the owner starts or raises the numbering.
 */
export class InvoiceNumbering {
  public constructor(
    private readonly counters: Counters,
    private readonly clinics: ClinicRepository,
  ) {}

  /** The sequence number the next invoice will get. */
  public async peek(): Promise<number> {
    const saved = (await this.clinics.find())?.invoice.nextNumber ?? DEFAULT_CLINIC.invoice.nextNumber;
    return Math.max(saved, (await this.counters.current(COUNTER)) + 1);
  }

  /** The owner chose a start; it can raise the numbering, never lower it. */
  public async raiseTo(nextNumber: number): Promise<void> {
    await this.counters.raiseTo(COUNTER, nextNumber - 1);
  }

  /** Takes the next number. Atomic: two requests never get the same one. */
  public async take(): Promise<number> {
    await this.raiseTo(await this.peek());
    return this.counters.next(COUNTER);
  }
}
