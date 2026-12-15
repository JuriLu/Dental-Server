import { InvalidFieldsError } from '../http/invalid-fields-error';

export type AppointmentStatus = 'scheduled' | 'confirmed' | 'completed' | 'cancelled' | 'no_show';
export const APPOINTMENT_STATUSES: readonly AppointmentStatus[] = [
  'scheduled',
  'confirmed',
  'completed',
  'cancelled',
  'no_show',
];

export type AppointmentReason = { serviceId: string | null; label: string };

export type Appointment = {
  patientId: string;
  start: Date;
  end: Date;
  status: AppointmentStatus;
  reasons: AppointmentReason[];
  notes: string | null;
};

/** What a client sends: times are ISO 8601 text. */
export type AppointmentBody = {
  patientId?: string;
  start?: string;
  end?: string;
  status?: AppointmentStatus;
  reasons?: { serviceId?: string | null; label: string }[];
  notes?: string | null;
};

export type FullAppointmentBody = AppointmentBody &
  Required<Pick<AppointmentBody, 'patientId' | 'start' | 'end' | 'reasons'>>;

function toReasons(reasons: NonNullable<AppointmentBody['reasons']>): AppointmentReason[] {
  return reasons.map((r) => ({ serviceId: r.serviceId || null, label: r.label.trim() }));
}

/** Only the fields that were sent, in their stored form. */
export function toAppointmentChanges({ start, end, reasons, ...rest }: AppointmentBody): Partial<Appointment> {
  return {
    ...rest,
    ...(start !== undefined && { start: new Date(start) }),
    ...(end !== undefined && { end: new Date(end) }),
    ...(reasons && { reasons: toReasons(reasons) }),
  };
}

export function toAppointment({ patientId, start, end, reasons, status, notes }: FullAppointmentBody): Appointment {
  return {
    patientId,
    start: new Date(start),
    end: new Date(end),
    reasons: toReasons(reasons),
    status: status ?? 'scheduled',
    notes: notes ?? null,
  };
}

export function assertEndsAfterStart({ start, end }: Pick<Appointment, 'start' | 'end'>): void {
  if (end <= start) throw new InvalidFieldsError({ end: 'Must be after start.' });
}
