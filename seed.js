/**
 * Generates db.json with demo data. Appointment dates are relative to "today",
 * so the dashboard and calendar always have something to show.
 *
 *   npm run seed    -> creates db.json only if it does not exist
 *   npm run reset   -> overwrites db.json with fresh demo data
 */
const fs = require('fs');
const path = require('path');

const DB_FILE = path.join(__dirname, 'db.json');

/** Names of the demo services in Italian and Albanian (English is the main name). */
const SERVICE_TRANSLATIONS = {
  s_consult: { it: 'Consulenza', sq: 'Konsultë' },
  s_clean: { it: 'Pulizia professionale', sq: 'Pastrim profesional' },
  s_fill: { it: 'Otturazione in composito', sq: 'Mbushje me kompozit' },
  s_rootc: { it: 'Trattamento canalare', sq: 'Mjekim i kanalit të rrënjës' },
  s_extr: { it: 'Estrazione', sq: 'Heqje dhëmbi' },
  s_crown: { it: 'Corona in zirconia', sq: 'Kurorë zirkoni' },
  s_white: { it: 'Sbiancamento dentale', sq: 'Zbardhim i dhëmbëve' },
  s_xray: { it: 'Radiografia panoramica', sq: 'Radiografi panoramike' },
};

/** The demo services' English names, so an upgrade only translates services the owner has not renamed. */
const SEED_SERVICE_NAMES = {
  s_consult: 'Consultation',
  s_clean: 'Professional cleaning',
  s_fill: 'Composite filling',
  s_rootc: 'Root canal treatment',
  s_extr: 'Extraction',
  s_crown: 'Zirconia crown',
  s_white: 'Teeth whitening',
  s_xray: 'Panoramic X-ray',
};

function buildSeed() {
  const now = new Date();
  const iso = (d) => d.toISOString();

  /** Date at `dayOffset` days from today, at local hh:mm. */
  const at = (dayOffset, hh, mm = 0) => {
    const d = new Date(now);
    d.setDate(d.getDate() + dayOffset);
    d.setHours(hh, mm, 0, 0);
    return d;
  };
  const plusMinutes = (d, m) => new Date(d.getTime() + m * 60000);
  const createdAt = iso(at(-30, 10));

  const clinic = {
    name: 'Saranda Dental Center',
    logoUrl: null,
    phone: '+355 69 000 0000',
    email: 'info@manadent.example',
    address: 'Rruga e Kavajës 1',
    city: 'Tirana',
    country: 'Albania',
    taxId: 'L00000000A',
    defaultCurrency: 'ALL',
    defaultAppointmentMinutes: 30,
    workingHours: { start: '08:00', end: '20:00' },
    dentist: {
      firstName: 'Juri',
      lastName: 'Admin',
      displayName: 'Dr. Juri',
      licenseNo: null,
      degree: 'DDS',
      signatureUrl: null,
    },
    invoice: {
      prefix: 'PF',
      nextNumber: 3,
      validityDays: 30,
      bankDetails: 'IBAN AL00 0000 0000 0000 0000 0000 0000',
      footerNote: 'This is a pro-forma invoice and is not a fiscal document.',
    },
    updatedAt: createdAt,
  };

  const users = [
    {
      id: 'u_admin',
      email: 'admin@manadent.local',
      password: 'admin123', // mock only — never store plain passwords in the real backend
      firstName: 'Juri',
      lastName: 'Admin',
      role: 'admin',
      preferences: { language: 'en', dateFormat: 'dd/MM/yyyy', weekStartsOn: 1 },
    },
  ];

  const services = [
    ['s_consult', 'Consultation', 'General', 1500, 15],
    ['s_clean', 'Professional cleaning', 'Hygiene', 4000, 35],
    ['s_fill', 'Composite filling', 'Restorative', 5000, 45],
    ['s_rootc', 'Root canal treatment', 'Endodontics', 15000, 130],
    ['s_extr', 'Extraction', 'Surgery', 4000, 35],
    ['s_crown', 'Zirconia crown', 'Prosthetics', 30000, 260],
    ['s_white', 'Teeth whitening', 'Aesthetics', 20000, 175],
    ['s_xray', 'Panoramic X-ray', 'Diagnostics', 2000, 18],
  ].map(([id, name, category, all, eur]) => ({
    id,
    name,
    translations: { en: null, it: null, sq: null, ...SERVICE_TRANSLATIONS[id] },
    category,
    prices: { ALL: all, EUR: eur },
    active: true,
    createdAt,
    updatedAt: createdAt,
  }));

  const people = [
    ['Hoxha', 'Elira', 'female', '1988-07-22', '+355 69 111 0001', 'Facebook', 'Ibuprofen — facial swelling'],
    ['Rossi', 'Marco', 'male', '1975-03-15', '+355 69 111 0002', 'Referral', null],
    ['Krasniqi', 'Ardit', 'male', '1991-05-30', '+355 69 111 0003', 'Walk-in', null],
    ['Bianchi', 'Laura', 'female', '1983-06-17', '+355 69 111 0004', 'Google Search', 'Penicillin'],
    ['Leka', 'Sara', 'female', '2005-02-18', '+355 69 111 0005', 'Referral', null],
    ['Dervishi', 'Gentian', 'male', '1962-11-08', '+355 69 111 0006', 'Existing Patient', null],
    ['Conti', 'Roberto', 'male', '1955-12-01', '+355 69 111 0007', 'Walk-in', 'Latex'],
    ['Shehu', 'Anisa', 'female', '1998-04-25', '+355 69 111 0008', 'Facebook', null],
    ['Gjoka', 'Endri', 'male', '1980-09-14', '+355 69 111 0009', 'Google Search', null],
    ['Ferrari', 'Giulia', 'female', '1970-08-03', '+355 69 111 0010', 'Referral', null],
  ];

  const patients = people.map(([lastName, firstName, gender, birthDate, phone, source, allergy], i) => ({
    id: `p_${String(i + 1).padStart(3, '0')}`,
    code: `P-${String(i + 1).padStart(4, '0')}`,
    firstName,
    lastName,
    gender,
    birthDate,
    phone,
    email: `${firstName}.${lastName}@example.com`.toLowerCase(),
    address: null,
    city: 'Tirana',
    idNumber: null,
    profession: null,
    source,
    photoUrl: null,
    allergies: { has: Boolean(allergy), details: allergy },
    medicalNotes: null,
    notes: null,
    emergencyContact: null,
    status: i === 9 ? 'inactive' : 'active',
    createdAt,
    updatedAt: createdAt,
  }));

  // A reason is a service (shown in the reader's language) or free text.
  const byService = Object.fromEntries(services.map((s) => [s.id, s.name]));
  const reason = (r) => (byService[r] ? { serviceId: r, label: byService[r] } : { serviceId: null, label: r });
  const appt = (id, patientId, start, minutes, status, reasons) => ({
    id,
    patientId,
    start: iso(start),
    end: iso(plusMinutes(start, minutes)),
    status,
    reasons: reasons.map(reason),
    notes: null,
    createdAt,
    updatedAt: createdAt,
  });

  const appointments = [
    appt('a_001', 'p_002', at(-7, 9), 30, 'completed', ['s_consult', 's_xray']),
    appt('a_002', 'p_004', at(-3, 15, 30), 60, 'completed', ['s_rootc', 'Session 1 — tooth 36']),
    appt('a_003', 'p_006', at(-1, 11), 30, 'no_show', ['s_consult']),
    appt('a_004', 'p_001', at(0, 9), 30, 'completed', ['s_clean']),
    appt('a_005', 'p_003', at(0, 10, 30), 45, 'confirmed', ['s_fill', 'Tooth 36']),
    appt('a_006', 'p_005', at(0, 16, 30), 30, 'scheduled', ['Follow-up on filling']),
    appt('a_007', 'p_008', at(0, 17, 30), 60, 'scheduled', ['s_white']),
    appt('a_008', 'p_004', at(1, 9, 30), 60, 'scheduled', ['s_rootc', 'Session 2 — tooth 36', 's_xray']),
    appt('a_009', 'p_007', at(2, 12), 30, 'cancelled', ['s_extr']),
    appt('a_010', 'p_009', at(3, 14), 30, 'scheduled', ['s_xray']),
  ];

  const clinicSnapshot = {
    name: clinic.name,
    logoUrl: clinic.logoUrl,
    phone: clinic.phone,
    email: clinic.email,
    address: clinic.address,
    city: clinic.city,
    country: clinic.country,
    taxId: clinic.taxId,
    dentistName: clinic.dentist.displayName,
    dentistLicenseNo: clinic.dentist.licenseNo,
    dentistSignatureUrl: clinic.dentist.signatureUrl,
    bankDetails: clinic.invoice.bankDetails,
    footerNote: clinic.invoice.footerNote,
  };
  const patientSnapshot = (p) => ({
    code: p.code,
    firstName: p.firstName,
    lastName: p.lastName,
    phone: p.phone,
    email: p.email,
    address: p.address,
    city: p.city,
    idNumber: p.idNumber,
  });

  const year = now.getFullYear();
  const invoices = [
    {
      id: 'i_001',
      number: `PF-${year}-0001`,
      patientId: 'p_004',
      currency: 'ALL',
      issueDate: iso(at(-3, 16)).slice(0, 10),
      validUntil: iso(at(27, 16)).slice(0, 10),
      language: null,
      paymentMethod: 'cash',
      showDueDate: false,
      items: [
        { serviceId: 's_rootc', description: 'Root canal treatment', tooth: '36', qty: 1, unitPrice: 15000, discount: 1500, lineTotal: 13500 },
        { serviceId: 's_crown', description: 'Zirconia crown', tooth: '36', qty: 1, unitPrice: 30000, discount: 0, lineTotal: 30000 },
      ],
      subtotal: 45000,
      discountTotal: 1500,
      total: 43500,
      notes: 'Treatment in two sessions.',
      status: 'issued',
    },
    {
      id: 'i_002',
      number: `PF-${year}-0002`,
      patientId: 'p_002',
      currency: 'EUR',
      issueDate: iso(at(-7, 10)).slice(0, 10),
      validUntil: iso(at(23, 10)).slice(0, 10),
      language: null,
      paymentMethod: 'cash',
      showDueDate: false,
      items: [
        { serviceId: 's_white', description: 'Teeth whitening', tooth: null, qty: 1, unitPrice: 175, discount: 0, lineTotal: 175 },
        { serviceId: 's_clean', description: 'Professional cleaning', tooth: null, qty: 1, unitPrice: 35, discount: 0, lineTotal: 35 },
      ],
      subtotal: 210,
      discountTotal: 0,
      total: 210,
      notes: null,
      status: 'accepted',
    },
  ].map((inv) => ({
    ...inv,
    patientSnapshot: patientSnapshot(patients.find((p) => p.id === inv.patientId)),
    clinicSnapshot,
    createdAt,
    updatedAt: createdAt,
  }));

  return { clinic, users, services, patients, appointments, invoices };
}

function seed({ force = false } = {}) {
  if (fs.existsSync(DB_FILE) && !force) {
    console.log('db.json already exists — use "npm run reset" to overwrite it.');
    return false;
  }
  fs.writeFileSync(DB_FILE, JSON.stringify(buildSeed(), null, 2));
  console.log(`Seeded ${DB_FILE}`);
  return true;
}

module.exports = { seed, DB_FILE, SEED_SERVICE_NAMES, SERVICE_TRANSLATIONS };

if (require.main === module) {
  seed({ force: process.argv.includes('--force') });
}
