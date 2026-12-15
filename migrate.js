/**
 * Upgrades an existing db.json to the current data shape, so owners keep their data instead of re-seeding.
 * Idempotent: runs on every start and only writes when something changed (after a one-time backup).
 *
 * 0.2.0: services get `translations`; appointments' `reason` (text) becomes `reasons` (a list).
 * 0.4.0: invoice clinic snapshots get `dentistLicenseNo` and `dentistSignatureUrl` (null on old invoices:
 *        a snapshot is what was true when the invoice was made, so today's signature is not copied in).
 *        Invoices also get `language` (null = the app's), `paymentMethod` ('cash') and `showDueDate` (false).
 * Unreleased: invoices get `appointmentId` (null = not made from a visit). The key must exist for the list filter
 *        `?appointmentId=` to work on this mock.
 * Unreleased: invoice discounts are per unit. Lines saved with a whole-line discount are divided by the quantity;
 *        their totals stay. Such a line is recognised by its own total, so this is safe to repeat.
 */
const fs = require('fs');
const { version } = require('./package.json');
const { SEED_SERVICE_NAMES, SERVICE_TRANSLATIONS } = require('./seed');

const round2 = (n) => Math.round(n * 100) / 100;
const EMPTY_TRANSLATIONS = { en: null, it: null, sq: null };

function migrate(db, dbFile) {
  let services = 0;
  let appointments = 0;
  let invoices = 0;

  const all = db.get('services').value() || [];
  for (const service of all) {
    if (service.translations) continue;
    const seeded = SEED_SERVICE_NAMES[service.id] === service.name ? SERVICE_TRANSLATIONS[service.id] : null;
    service.translations = { ...EMPTY_TRANSLATIONS, ...seeded };
    services += 1;
  }

  const byName = new Map(all.map((s) => [s.name.trim().toLowerCase(), s.id]));
  for (const appointment of db.get('appointments').value() || []) {
    if (Array.isArray(appointment.reasons)) continue;
    const label = String(appointment.reason || '').trim() || '—';
    appointment.reasons = [{ serviceId: byName.get(label.toLowerCase()) || null, label }];
    delete appointment.reason;
    appointments += 1;
  }

  for (const invoice of db.get('invoices').value() || []) {
    const snapshot = invoice.clinicSnapshot;
    const oldSnapshot = snapshot && !('dentistSignatureUrl' in snapshot);
    const oldOptions = !('paymentMethod' in invoice);
    if (oldSnapshot) {
      snapshot.dentistLicenseNo = null;
      snapshot.dentistSignatureUrl = null;
    }
    if (oldOptions) Object.assign(invoice, { language: null, paymentMethod: 'cash', showDueDate: false });
    let oldDiscounts = false;
    for (const item of invoice.items || []) {
      const { qty, unitPrice, discount, lineTotal } = item;
      if (!(discount > 0) || qty === 1 || lineTotal !== round2(qty * unitPrice - discount)) continue;
      item.discount = round2(discount / qty);
      oldDiscounts = true;
    }
    const oldVisitLink = !('appointmentId' in invoice);
    if (oldVisitLink) invoice.appointmentId = null;
    if (oldSnapshot || oldOptions || oldDiscounts || oldVisitLink) invoices += 1;
  }

  if (services + appointments + invoices === 0) return;
  const backup = dbFile.replace(/\.json$/, `.before-${version}.json`);
  if (!fs.existsSync(backup)) fs.copyFileSync(dbFile, backup);
  db.write();
  console.log(
    `Upgraded db.json: ${services} service(s), ${appointments} appointment(s), ${invoices} invoice(s). Backup: ${backup}`,
  );
}

module.exports = { migrate };
