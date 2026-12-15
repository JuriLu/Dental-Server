export type PatientStatus = 'active' | 'inactive';
export const PATIENT_STATUSES: readonly PatientStatus[] = ['active', 'inactive'];
export const GENDERS = ['female', 'male', 'other'] as const;

/** What a client sends (`PatientInput` in openapi.yaml). */
export type PatientInput = {
  firstName: string;
  lastName: string;
  gender: (typeof GENDERS)[number] | null;
  birthDate: string | null;
  phone: string;
  email: string | null;
  address: string | null;
  city: string | null;
  idNumber: string | null;
  profession: string | null;
  source: string | null;
  photoUrl: string | null;
  allergies: { has: boolean; details: string | null };
  medicalNotes: string | null;
  notes: string | null;
  emergencyContact: { name: string; phone: string } | null;
  status: PatientStatus;
};

/** As stored: `code` is assigned by the server and never changes. */
export type Patient = PatientInput & { code: string };

export type PatientBody = Partial<PatientInput>;

/** For create and replace; the schema has already required the names and the phone. */
export function toPatient(body: PatientBody & Pick<PatientInput, 'firstName' | 'lastName' | 'phone'>): PatientInput {
  return {
    gender: null,
    birthDate: null,
    email: null,
    address: null,
    city: null,
    idNumber: null,
    profession: null,
    source: null,
    photoUrl: null,
    allergies: { has: false, details: null },
    medicalNotes: null,
    notes: null,
    emergencyContact: null,
    status: 'active',
    ...body,
  };
}
