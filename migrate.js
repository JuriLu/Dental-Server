/**
 * Upgrades an existing db.json to the current data shape, so owners keep their data instead of re-seeding.
 * Idempotent: runs on every start and only writes when something changed (after a one-time backup).
 *
 * 0.2.0: services get `translations`; appointments' `reason` (text) becomes `reasons` (a list).
 */
const fs = require('fs');
const { SEED_SERVICE_NAMES, SERVICE_TRANSLATIONS } = require('./seed');

const EMPTY_TRANSLATIONS = { en: null, it: null, sq: null };

function migrate(db, dbFile) {
  let services = 0;
  let appointments = 0;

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

  if (services + appointments === 0) return;
  const backup = dbFile.replace(/\.json$/, '.before-0.2.0.json');
  if (!fs.existsSync(backup)) fs.copyFileSync(dbFile, backup);
  db.write();
  console.log(`Upgraded db.json: ${services} service(s), ${appointments} appointment(s). Backup: ${backup}`);
}

module.exports = { migrate };
