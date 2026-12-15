/**
 * ManaDent mock API.
 *
 * json-server provides the CRUD endpoints for every collection in db.json.
 * This file adds what a real backend would do on top of it:
 * auth, validation, timestamps, patient codes, invoice numbering/totals/snapshots,
 * a dashboard summary and the OpenAPI docs at /docs.
 *
 * It is a development mock: data lives in db.json, passwords are plain text,
 * tokens are not signed. Replace with the real backend (MongoDB) later — the
 * contract in openapi.yaml is what the front-end relies on.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const jsonServer = require('json-server');
const swaggerUi = require('swagger-ui-express');
const YAML = require('yaml');
const { seed, DB_FILE } = require('./seed');
const { migrate } = require('./migrate');

const PORT = Number(process.env.PORT) || 3001;
const HOST = process.env.HOST || '0.0.0.0';
const AUTH_ENABLED = process.env.AUTH !== 'off';

seed(); // creates db.json on first run only

const server = jsonServer.create();
const router = jsonServer.router(DB_FILE);
const db = router.db;
migrate(db, DB_FILE); // upgrades an older db.json in place (keeps a backup)

server.use(jsonServer.defaults({ logger: true })); // cors, logger, no-cache
server.use(jsonServer.bodyParser); // JSON bodies up to 10 MB (enough for base64 photos/logos)

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const CURRENCIES = ['ALL', 'EUR'];
const LANGUAGES = ['en', 'it', 'sq'];
const PAYMENT_METHODS = ['cash', 'bank'];
const PATIENT_STATUSES = ['active', 'inactive'];
const APPOINTMENT_STATUSES = ['scheduled', 'confirmed', 'completed', 'cancelled', 'no_show'];
const INVOICE_STATUSES = ['draft', 'issued', 'accepted', 'expired'];

const nowIso = () => new Date().toISOString();
const pad = (n, len = 2) => String(n).padStart(len, '0');
const localDate = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const round2 = (n) => Math.round(n * 100) / 100;
const isBlank = (v) => v === undefined || v === null || String(v).trim() === '';
const isDateOnly = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const isDateTime = (v) => typeof v === 'string' && !Number.isNaN(Date.parse(v)) && v.includes('T');

function addDays(dateOnly, days) {
  const [y, m, d] = dateOnly.split('-').map(Number);
  return localDate(new Date(y, m - 1, d + days));
}

function validationError(res, fields) {
  return res.status(400).json({
    error: 'ValidationError',
    message: 'Some fields are invalid.',
    fields,
  });
}

function notFound(res, what = 'Resource') {
  return res.status(404).json({ error: 'NotFound', message: `${what} not found.` });
}

function publicUser(user) {
  const { password, ...rest } = user;
  return rest;
}

const tokenFor = (userId) => `mock.${Buffer.from(userId).toString('base64url')}`;

function userFromToken(header) {
  const match = /^Bearer (mock\.[\w-]+)$/.exec(header || '');
  if (!match) return null;
  const userId = Buffer.from(match[1].slice(5), 'base64url').toString();
  return db.get('users').find({ id: userId }).value() || null;
}

/** For PUT the body replaces the document; for PATCH it is merged. Returns the resulting doc. */
function resultingDoc(req, existing) {
  return req.method === 'PATCH' ? { ...existing, ...req.body } : { ...req.body };
}

/** Common bookkeeping for writes: ids are server-generated, timestamps are server-owned. */
function stampWrite(req, existing) {
  delete req.body.id;
  delete req.body.createdAt;
  req.body.updatedAt = nowIso();
  if (req.method === 'POST') req.body.createdAt = req.body.updatedAt;
  if (req.method === 'PUT' && existing) req.body.createdAt = existing.createdAt;
}

// ---------------------------------------------------------------------------
// Docs & health (public)
// ---------------------------------------------------------------------------

const openapiPath = path.join(__dirname, 'openapi.yaml');
const loadSpec = () => YAML.parse(fs.readFileSync(openapiPath, 'utf8'));

server.get('/openapi.yaml', (req, res) => res.type('text/yaml').send(fs.readFileSync(openapiPath, 'utf8')));
server.get('/openapi.json', (req, res) => res.json(loadSpec()));
server.use('/docs', swaggerUi.serve, (req, res, next) =>
  swaggerUi.setup(loadSpec(), { customSiteTitle: 'ManaDent API' })(req, res, next),
);
server.get('/health', (req, res) => res.json({ status: 'ok', time: nowIso() }));
server.get('/', (req, res) => res.redirect('/docs'));

// ---------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------

server.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body || {};
  const user = db
    .get('users')
    .find((u) => u.email.toLowerCase() === String(email || '').toLowerCase())
    .value();
  if (!user || user.password !== password) {
    return res.status(401).json({ error: 'Unauthorized', message: 'Invalid email or password.' });
  }
  return res.json({ token: tokenFor(user.id), user: publicUser(user) });
});

server.use('/api', (req, res, next) => {
  if (!AUTH_ENABLED) {
    req.user = db.get('users').first().value();
    return next();
  }
  const user = userFromToken(req.headers.authorization);
  if (!user) {
    return res.status(401).json({ error: 'Unauthorized', message: 'Missing or invalid token.' });
  }
  req.user = user;
  return next();
});

// Never expose the users collection through the generic router.
server.use('/api/users', (req, res) => notFound(res));

server.post('/api/auth/logout', (req, res) => res.status(204).end());

server.get('/api/me', (req, res) => res.json(publicUser(req.user)));

server.patch('/api/me', (req, res) => {
  const { firstName, lastName, email, preferences } = req.body || {};
  const fields = {};
  if (email !== undefined && !/^\S+@\S+\.\S+$/.test(email)) fields.email = 'Invalid email.';
  if (preferences?.language !== undefined && !LANGUAGES.includes(preferences.language)) {
    fields['preferences.language'] = `One of: ${LANGUAGES.join(', ')}.`;
  }
  if (preferences?.weekStartsOn !== undefined && ![0, 1].includes(preferences.weekStartsOn)) {
    fields['preferences.weekStartsOn'] = '0 (Sunday) or 1 (Monday).';
  }
  if (Object.keys(fields).length) return validationError(res, fields);

  const current = req.user;
  const updated = {
    ...current,
    ...(firstName !== undefined && { firstName }),
    ...(lastName !== undefined && { lastName }),
    ...(email !== undefined && { email }),
    preferences: { ...current.preferences, ...(preferences || {}) },
  };
  db.get('users').find({ id: current.id }).assign(updated).write();
  return res.json(publicUser(updated));
});

// ---------------------------------------------------------------------------
// Dashboard
// ---------------------------------------------------------------------------

server.get('/api/dashboard', (req, res) => {
  const date = isDateOnly(req.query.date) ? req.query.date : localDate();
  const [y, m, d] = date.split('-').map(Number);
  const from = new Date(y, m - 1, d).toISOString();
  const to = new Date(y, m - 1, d + 1).toISOString();
  const now = nowIso();

  const patients = db.get('patients').value();
  const byId = Object.fromEntries(patients.map((p) => [p.id, p]));
  const withPatient = (a) => {
    const p = byId[a.patientId];
    return {
      ...a,
      patient: p && {
        id: p.id,
        code: p.code,
        firstName: p.firstName,
        lastName: p.lastName,
        phone: p.phone,
        photoUrl: p.photoUrl,
        allergies: p.allergies,
      },
    };
  };

  const all = db.get('appointments').sortBy('start').value();
  const ofDay = all.filter((a) => a.start >= from && a.start < to);
  const open = (a) => a.status === 'scheduled' || a.status === 'confirmed';
  const counts = Object.fromEntries(APPOINTMENT_STATUSES.map((s) => [s, 0]));
  ofDay.forEach((a) => {
    counts[a.status] += 1;
  });

  const isToday = date === localDate();
  const next = ofDay.find((a) => open(a) && (!isToday || a.end >= now)) || null;

  res.json({
    date,
    appointments: { total: ofDay.length, ...counts },
    nextAppointment: next && withPatient(next),
    today: ofDay.map(withPatient),
    upcoming: all.filter((a) => open(a) && a.start >= now).slice(0, 5).map(withPatient),
    patients: {
      total: patients.length,
      active: patients.filter((p) => p.status === 'active').length,
    },
  });
});

// ---------------------------------------------------------------------------
// Clinic (singular resource)
// ---------------------------------------------------------------------------

server.use('/api/clinic', (req, res, next) => {
  if (!['PUT', 'PATCH'].includes(req.method)) return next();
  const existing = db.get('clinic').value();
  const doc = resultingDoc(req, existing);
  const fields = {};
  if (isBlank(doc.name)) fields.name = 'Required.';
  if (doc.defaultCurrency !== undefined && !CURRENCIES.includes(doc.defaultCurrency)) {
    fields.defaultCurrency = `One of: ${CURRENCIES.join(', ')}.`;
  }
  if (doc.invoice) {
    if (isBlank(doc.invoice.prefix)) fields['invoice.prefix'] = 'Required.';
    if (!(Number.isInteger(doc.invoice.nextNumber) && doc.invoice.nextNumber >= 1)) {
      fields['invoice.nextNumber'] = 'Positive integer.';
    }
    if (!(Number.isInteger(doc.invoice.validityDays) && doc.invoice.validityDays >= 0)) {
      fields['invoice.validityDays'] = 'Integer ≥ 0.';
    }
  }
  if (Object.keys(fields).length) return validationError(res, fields);
  req.body.updatedAt = nowIso();
  return next();
});

// ---------------------------------------------------------------------------
// Patients
// ---------------------------------------------------------------------------

function nextPatientCode() {
  // Deleted patients keep their code; it is never handed out again.
  const deleted = (db.get('trash').value() || []).filter((t) => t.collection === 'patients').map((t) => t.record);
  const max = Math.max(
    0,
    ...[...db.get('patients').value(), ...deleted].map((p) => Number(String(p.code || '').replace(/\D/g, '')) || 0),
  );
  return `P-${pad((max || 0) + 1, 4)}`;
}

server.use('/api/patients/:id?', (req, res, next) => {
  const { id } = req.params;
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return next();
  // Nested routes like /patients/:id/appointments are handled by json-server directly.
  if (req.path !== '/' && req.path !== '') return next();

  const existing = id ? db.get('patients').find({ id }).value() : null;
  if (id && !existing) return notFound(res, 'Patient');

  if (req.method === 'DELETE') {
    // json-server would silently cascade-delete appointments and invoices. Refuse instead.
    const appts = db.get('appointments').filter({ patientId: id }).size().value();
    const invs = db.get('invoices').filter({ patientId: id }).size().value();
    if (appts || invs) {
      return res.status(409).json({
        error: 'Conflict',
        message: `Patient has ${appts} appointment(s) and ${invs} invoice(s). Set status to "inactive" instead.`,
      });
    }
    return next();
  }

  const doc = resultingDoc(req, existing || {});
  const fields = {};
  if (isBlank(doc.firstName)) fields.firstName = 'Required.';
  if (isBlank(doc.lastName)) fields.lastName = 'Required.';
  if (isBlank(doc.phone)) fields.phone = 'Required.';
  if (!isBlank(doc.email) && !/^\S+@\S+\.\S+$/.test(doc.email)) fields.email = 'Invalid email.';
  if (!isBlank(doc.birthDate) && !isDateOnly(doc.birthDate)) fields.birthDate = 'Format YYYY-MM-DD.';
  if (doc.status !== undefined && !PATIENT_STATUSES.includes(doc.status)) {
    fields.status = `One of: ${PATIENT_STATUSES.join(', ')}.`;
  }
  if (Object.keys(fields).length) return validationError(res, fields);

  stampWrite(req, existing);
  if (req.method === 'POST') {
    req.body.code = nextPatientCode();
    req.body.status = req.body.status || 'active';
    req.body.allergies = req.body.allergies || { has: false, details: null };
  } else {
    req.body.code = existing.code; // immutable
  }
  return next();
});

// ---------------------------------------------------------------------------
// Services (price list)
// ---------------------------------------------------------------------------

server.use('/api/services/:id?', (req, res, next) => {
  const { id } = req.params;
  if (!['POST', 'PUT', 'PATCH'].includes(req.method)) return next();
  const existing = id ? db.get('services').find({ id }).value() : null;
  if (id && !existing) return notFound(res, 'Service');

  const doc = resultingDoc(req, existing || {});
  const fields = {};
  if (isBlank(doc.name)) fields.name = 'Required.';
  if (doc.translations !== undefined && doc.translations !== null) {
    if (typeof doc.translations !== 'object' || Array.isArray(doc.translations)) {
      fields.translations = 'Object with en, it, sq (string or null).';
    } else {
      LANGUAGES.forEach((l) => {
        const v = doc.translations[l];
        if (v !== undefined && v !== null && typeof v !== 'string') fields[`translations.${l}`] = 'String or null.';
      });
    }
  }
  CURRENCIES.forEach((c) => {
    const price = doc.prices?.[c];
    if (typeof price !== 'number' || price < 0) fields[`prices.${c}`] = 'Number ≥ 0 required.';
  });
  if (Object.keys(fields).length) return validationError(res, fields);

  stampWrite(req, existing);
  if (req.method === 'POST' && req.body.active === undefined) req.body.active = true;
  if (req.method !== 'PATCH' || req.body.translations !== undefined) {
    // Always all three languages; blank means "use the main name".
    const given = req.body.translations || {};
    req.body.translations = Object.fromEntries(LANGUAGES.map((l) => [l, isBlank(given[l]) ? null : String(given[l]).trim()]));
  }
  return next();
});

// ---------------------------------------------------------------------------
// Appointments
// ---------------------------------------------------------------------------

server.use('/api/appointments/:id?', (req, res, next) => {
  const { id } = req.params;
  if (!['POST', 'PUT', 'PATCH'].includes(req.method)) return next();
  const existing = id ? db.get('appointments').find({ id }).value() : null;
  if (id && !existing) return notFound(res, 'Appointment');

  const doc = resultingDoc(req, existing || {});
  const fields = {};
  if (isBlank(doc.patientId)) fields.patientId = 'Required.';
  else if (!db.get('patients').find({ id: doc.patientId }).value()) fields.patientId = 'Patient does not exist.';
  if (!isDateTime(doc.start)) fields.start = 'ISO 8601 date-time required.';
  if (!isDateTime(doc.end)) fields.end = 'ISO 8601 date-time required.';
  if (!fields.start && !fields.end && Date.parse(doc.end) <= Date.parse(doc.start)) {
    fields.end = 'Must be after start.';
  }
  if (!Array.isArray(doc.reasons) || doc.reasons.length === 0) fields.reasons = 'At least one reason is required.';
  else {
    doc.reasons.forEach((r, i) => {
      if (!r || typeof r !== 'object' || isBlank(r.label)) fields[`reasons[${i}].label`] = 'Required.';
      else if (r.serviceId !== undefined && r.serviceId !== null && typeof r.serviceId !== 'string') {
        fields[`reasons[${i}].serviceId`] = 'String or null.';
      }
    });
  }
  if (doc.status !== undefined && !APPOINTMENT_STATUSES.includes(doc.status)) {
    fields.status = `One of: ${APPOINTMENT_STATUSES.join(', ')}.`;
  }
  if (Object.keys(fields).length) return validationError(res, fields);

  // Normalise to UTC ISO strings so range filters (start_gte / start_lte) compare correctly.
  if (req.body.start) req.body.start = new Date(req.body.start).toISOString();
  if (req.body.end) req.body.end = new Date(req.body.end).toISOString();
  if (req.body.reasons) {
    req.body.reasons = req.body.reasons.map((r) => ({ serviceId: r.serviceId || null, label: String(r.label).trim() }));
  }
  if (!existing || req.method === 'PUT') delete req.body.reason; // the old single-text field is gone
  stampWrite(req, existing);
  if (req.method === 'POST') req.body.status = req.body.status || 'scheduled';
  return next();
});

// ---------------------------------------------------------------------------
// Pro-forma invoices
// ---------------------------------------------------------------------------

function clinicSnapshot() {
  const c = db.get('clinic').value();
  return {
    name: c.name,
    logoUrl: c.logoUrl,
    phone: c.phone,
    email: c.email,
    address: c.address,
    city: c.city,
    country: c.country,
    taxId: c.taxId,
    dentistName: c.dentist?.displayName,
    dentistLicenseNo: c.dentist?.licenseNo ?? null,
    dentistSignatureUrl: c.dentist?.signatureUrl ?? null,
    bankDetails: c.invoice?.bankDetails,
    footerNote: c.invoice?.footerNote,
  };
}

function patientSnapshot(p) {
  return {
    code: p.code,
    firstName: p.firstName,
    lastName: p.lastName,
    phone: p.phone,
    email: p.email,
    address: p.address,
    city: p.city,
    idNumber: p.idNumber,
  };
}

/** Validates items and returns { items, subtotal, discountTotal, total } or { fields }. */
function computeTotals(items) {
  const fields = {};
  if (!Array.isArray(items) || items.length === 0) {
    return { fields: { items: 'At least one line is required.' } };
  }
  const out = items.map((raw, i) => {
    const qty = Number(raw.qty);
    const unitPrice = Number(raw.unitPrice);
    const discount = Number(raw.discount || 0);
    if (isBlank(raw.description)) fields[`items[${i}].description`] = 'Required.';
    if (!(qty > 0)) fields[`items[${i}].qty`] = 'Must be > 0.';
    if (!(unitPrice >= 0)) fields[`items[${i}].unitPrice`] = 'Must be ≥ 0.';
    if (!(discount >= 0) || discount > unitPrice) {
      fields[`items[${i}].discount`] = 'Must be between 0 and unitPrice.';
    }
    return {
      serviceId: raw.serviceId ?? null,
      description: raw.description,
      tooth: raw.tooth ?? null,
      qty,
      unitPrice: round2(unitPrice),
      discount: round2(discount),
      lineTotal: round2(qty * (unitPrice - discount)),
    };
  });
  if (Object.keys(fields).length) return { fields };
  const subtotal = round2(out.reduce((s, l) => s + l.qty * l.unitPrice, 0));
  const discountTotal = round2(out.reduce((s, l) => s + l.qty * l.discount, 0));
  return { items: out, subtotal, discountTotal, total: round2(subtotal - discountTotal) };
}

server.use('/api/invoices/:id?', (req, res, next) => {
  const { id } = req.params;
  if (!['POST', 'PUT', 'PATCH'].includes(req.method)) return next();
  const existing = id ? db.get('invoices').find({ id }).value() : null;
  if (id && !existing) return notFound(res, 'Invoice');

  const clinic = db.get('clinic').value();
  const doc = resultingDoc(req, existing || {});
  if (req.method === 'POST') {
    doc.currency = doc.currency || clinic.defaultCurrency;
    doc.issueDate = doc.issueDate || localDate();
    doc.validUntil = doc.validUntil || addDays(doc.issueDate, clinic.invoice.validityDays);
    doc.status = doc.status || 'issued';
  }
  // PDF options: given defaults, so a body without them stays valid.
  doc.language = doc.language ?? null;
  doc.paymentMethod = doc.paymentMethod ?? 'cash';
  doc.showDueDate = doc.showDueDate ?? false;

  const fields = {};
  const patient = doc.patientId && db.get('patients').find({ id: doc.patientId }).value();
  if (isBlank(doc.patientId)) fields.patientId = 'Required.';
  else if (!patient) fields.patientId = 'Patient does not exist.';
  if (!CURRENCIES.includes(doc.currency)) fields.currency = `One of: ${CURRENCIES.join(', ')}.`;
  if (!isDateOnly(doc.issueDate)) fields.issueDate = 'Format YYYY-MM-DD.';
  if (!isDateOnly(doc.validUntil)) fields.validUntil = 'Format YYYY-MM-DD.';
  else if (isDateOnly(doc.issueDate) && doc.validUntil < doc.issueDate) fields.validUntil = 'Must be on/after issueDate.';
  if (!INVOICE_STATUSES.includes(doc.status)) fields.status = `One of: ${INVOICE_STATUSES.join(', ')}.`;
  if (doc.language !== null && !LANGUAGES.includes(doc.language)) fields.language = `One of: ${LANGUAGES.join(', ')}.`;
  if (!PAYMENT_METHODS.includes(doc.paymentMethod)) fields.paymentMethod = `One of: ${PAYMENT_METHODS.join(', ')}.`;
  if (typeof doc.showDueDate !== 'boolean') fields.showDueDate = 'true or false.';
  const totals = computeTotals(doc.items);
  Object.assign(fields, totals.fields);
  if (Object.keys(fields).length) return validationError(res, fields);

  // A duplicate always points at the first pro-forma of its family.
  if (req.method === 'POST' && !isBlank(doc.appointmentId) && !db.get('appointments').find({ id: doc.appointmentId }).value()) {
    return validationError(res, { appointmentId: 'Appointment does not exist.' });
  }
  let original = null;
  if (req.method === 'POST' && !isBlank(doc.duplicateOf)) {
    const source = db.get('invoices').find({ id: doc.duplicateOf }).value();
    if (!source) return validationError(res, { duplicateOf: 'Invoice does not exist.' });
    original = source.duplicateOf || source.id;
  }

  stampWrite(req, existing);
  Object.assign(req.body, {
    currency: doc.currency,
    issueDate: doc.issueDate,
    validUntil: doc.validUntil,
    status: doc.status,
    language: doc.language,
    paymentMethod: doc.paymentMethod,
    showDueDate: doc.showDueDate,
    items: totals.items,
    subtotal: totals.subtotal,
    discountTotal: totals.discountTotal,
    total: totals.total,
  });

  if (req.method === 'POST') {
    const year = doc.issueDate.slice(0, 4);
    req.body.number = `${clinic.invoice.prefix}-${year}-${pad(clinic.invoice.nextNumber, 4)}`;
    req.body.patientSnapshot = patientSnapshot(patient);
    req.body.clinicSnapshot = clinicSnapshot();
    req.body.duplicateOf = original;
    req.body.appointmentId = isBlank(doc.appointmentId) ? null : doc.appointmentId;
    // The signed one is the client's invoice; a duplicate is left unsigned.
    if (original) req.body.clinicSnapshot.dentistSignatureUrl = null;
    db.get('clinic').set('invoice.nextNumber', clinic.invoice.nextNumber + 1).write();
  } else {
    // Number and clinic snapshot never change; patient snapshot follows a patient change only.
    req.body.number = existing.number;
    req.body.clinicSnapshot = existing.clinicSnapshot;
    req.body.duplicateOf = existing.duplicateOf ?? null;
    req.body.appointmentId = existing.appointmentId ?? null;
    req.body.patientSnapshot =
      doc.patientId === existing.patientId ? existing.patientSnapshot : patientSnapshot(patient);
  }
  return next();
});

// ---------------------------------------------------------------------------
// Soft delete
// ---------------------------------------------------------------------------

// A deleted record is moved to `trash` (with the time) instead of being erased, so it can be
// recovered and normal queries never have to skip it. Handling DELETE here also stops json-server
// from cascade-deleting related records.
server.delete('/api/:collection(patients|services|appointments|invoices)/:id', (req, res) => {
  const { collection, id } = req.params;
  const record = db.get(collection).find({ id }).value();
  if (!record) return notFound(res);
  if (!db.has('trash').value()) db.set('trash', []).write();
  db.get('trash').push({ collection, deletedAt: nowIso(), record }).write();
  db.get(collection).remove({ id }).write();
  return res.json({});
});

// The trash is not part of the API.
server.use('/api/trash', (req, res) => notFound(res));

// ---------------------------------------------------------------------------
// Generic CRUD from json-server
// ---------------------------------------------------------------------------

server.use('/api', router);

server.listen(PORT, HOST, () => {
  const lan = Object.values(os.networkInterfaces())
    .flat()
    .filter((i) => i && i.family === 'IPv4' && !i.internal)
    .map((i) => i.address);
  console.log(`\nManaDent mock API running`);
  console.log(`  Local:   http://localhost:${PORT}/api`);
  lan.forEach((ip) => console.log(`  Network: http://${ip}:${PORT}/api   (use this from your phone)`));
  console.log(`  Docs:    http://localhost:${PORT}/docs`);
  console.log(`  Auth:    ${AUTH_ENABLED ? 'on  (login: admin@manadent.local / admin123)' : 'OFF'}\n`);
});
