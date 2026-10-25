// Exports every participant (team leaders and their team members) with the payment screenshot link as CSV.
//   node scripts/export-participants.js                 writes ./backups/participants-<timestamp>.csv
//   node scripts/export-participants.js out.csv         writes to the given path
// Team members have no account of their own, so they carry their leader's payment screenshot.
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const User = require('../models/User');
require('../models/Event');

const COLUMNS = ['Reg No', 'Participant ID', 'Name', 'Email', 'College', 'Student Type', 'Roll Number',
  'Accommodation', 'Registration Type', 'Role', 'Team Leader', 'Events', 'Transaction ID', 'Payment Screenshot', 'ID Document', 'Registered At'];

// Name and College are free text (Name only when a Google account has no display name; College
// always). A leading =, +, -, @, tab or CR makes Excel/Sheets run it as a formula when the sheet
// is opened, so prefix those with a plain quote the way Google Sheets/Excel's own exporters do.
const cell = (v) => {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

(async () => {
  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 10000 });
  const users = await User.find({ roles: { $ne: 'admin' } })
    .populate('events', 'name').sort({ registrationNum: 1 }).lean();

  const rows = [];
  for (const u of users) {
    const events = (u.events || []).map((e) => e.name).join('; ');
    const shared = [events, u.transactionId || '', u.paymentScreenshotUrl || '', u.idDocumentUrl || '', u.createdAt ? new Date(u.createdAt).toISOString() : ''];
    rows.push([u.registrationNum, u.participantId, u.name, u.email, u.collegeName, u.studentType, u.rollNumber,
      u.accommodation ? 'Yes' : 'No', u.registrationType, u.registrationType === 'team' ? 'Leader' : 'Individual', u.name, ...shared]);
    for (const m of u.teamMembers || []) {
      rows.push([u.registrationNum, m.participantId, m.name, '', u.collegeName, m.studentType, m.rollNumber,
        m.accommodation ? 'Yes' : 'No', u.registrationType, 'Member', u.name, ...shared]);
    }
  }

  const out = process.argv[2] || path.join(__dirname, '..', 'backups', `participants-${Date.now()}.csv`);
  fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
  fs.writeFileSync(out, [COLUMNS, ...rows].map((r) => r.map(cell).join(',')).join('\n') + '\n');

  const missing = users.filter((u) => !u.paymentScreenshotUrl).length;
  console.log(`${users.length} registrations, ${rows.length} participants -> ${out}`);
  if (missing) console.log(`${missing} registrations have no payment screenshot link`);
  await mongoose.disconnect();
})().catch((e) => { console.error(e.message); process.exit(1); });
