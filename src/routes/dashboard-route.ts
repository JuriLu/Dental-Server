import type { FastifyInstance } from 'fastify';

import { APPOINTMENT_STATUSES, type Appointment } from '../appointments/appointment';
import type { StoredRecord } from '../database/record-repository';
import type { Repositories } from '../database/repositories';
import { clinicDate, clinicDayRange } from '../time/clinic-time';

const UPCOMING_COUNT = 5;

const querystring = {
  type: 'object',
  additionalProperties: false,
  properties: { date: { type: 'string', format: 'date' } },
};

const isOpen = ({ status }: Appointment): boolean => status === 'scheduled' || status === 'confirmed';

export function registerDashboardRoute(
  app: FastifyInstance,
  { appointments, patients }: Repositories,
  clock: () => Date,
): void {
  app.get<{ Querystring: { date?: string } }>('/dashboard', { schema: { querystring } }, async (request) => {
    const now = clock();
    const today = clinicDate(now);
    const date = request.query.date ?? today;
    const { from, to } = clinicDayRange(date);

    const byStart = { sort: { start: 1, _id: 1 }, skip: 0, paginated: false } as const;
    const [ofDay, upcoming, total, active] = await Promise.all([
      appointments.list({ ...byStart, filter: { start: { $gte: from, $lt: to } }, limit: 0 }),
      appointments.list({
        ...byStart,
        filter: { start: { $gte: now }, status: { $in: ['scheduled', 'confirmed'] } },
        limit: UPCOMING_COUNT,
      }),
      patients.count({}),
      patients.count({ status: 'active' }),
    ]);

    const ids = [...ofDay.items, ...upcoming.items].map((a) => a.patientId);
    const found = await patients.findByIds(ids);
    const summaries = new Map(
      found.map(({ id, code, firstName, lastName, phone, photoUrl, allergies }) => [
        id,
        { id, code, firstName, lastName, phone, photoUrl, allergies },
      ]),
    );
    const withPatient = (a: StoredRecord<Appointment>): object => ({ ...a, patient: summaries.get(a.patientId) });

    // On today, an appointment that has ended is no longer "next".
    const next = ofDay.items.find((a) => isOpen(a) && (date !== today || a.end >= now));
    const counts = Object.fromEntries(
      APPOINTMENT_STATUSES.map((status) => [status, ofDay.items.filter((a) => a.status === status).length]),
    );

    return {
      date,
      appointments: { total: ofDay.items.length, ...counts },
      nextAppointment: next ? withPatient(next) : null,
      today: ofDay.items.map(withPatient),
      upcoming: upcoming.items.map(withPatient),
      patients: { total, active },
    };
  });
}
