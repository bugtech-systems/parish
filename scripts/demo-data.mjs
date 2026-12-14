// Synthetic demo data for development databases. Every person, address, and payment reference here is fictional.
import { createHash, randomUUID } from 'node:crypto';
import { checkedSteps, fingerprint, hashPassword, requestFields } from '../api/domain.mjs';

export const demoDioceseId = '19d00a87-aa11-454e-9938-d4c9e364554a';

const staffAccounts = [
  { email: 'central.clerk@example.test', name: 'Ana Dizon (Parish Secretary)', role: 'clerk', parish: 'demo-central' },
  { email: 'coastal.clerk@example.test', name: 'Ramon Bautista (Parish Secretary)', role: 'clerk', parish: 'demo-coastal' },
  { email: 'chancery@example.test', name: 'Chancery Office Reviewer', role: 'diocese_observer', parish: null },
  { email: 'former.clerk@example.test', name: 'Former Parish Secretary', role: 'clerk', parish: 'demo-central', active: false },
];

const actorEmails = {
  CA: 'central@example.test', CC: 'central.clerk@example.test',
  KA: 'coastal@example.test', KC: 'coastal.clerk@example.test',
  DIO: 'diocese@example.test', CHA: 'chancery@example.test',
};

// Version 2 of the services whose real intake needs more than one free-text field.
const revisedServices = {
  baptism: {
    title: 'Baptism',
    description: 'Infant and child baptism. Bring a PSA birth certificate copy and attend the pre-baptism seminar before the schedule is confirmed.',
    booking: true,
    fields: [
      ['child_name', 'Full name of the child', 'text', true],
      ['birth_date', 'Date of birth', 'date', true],
      ['birth_place', 'Place of birth', 'text', true],
      ['father_name', 'Father’s full name', 'text', false],
      ['mother_name', 'Mother’s full maiden name', 'text', true],
      ['godparents', 'Godparents (ninong and ninang)', 'text', true],
      ['residence', 'Home address (barangay, city)', 'text', true],
    ],
    steps: ['Review the intake details', 'PSA birth certificate copy received', 'Parents’ marriage status noted',
      'Pre-baptism seminar attended', 'Godparents’ Confirmation verified'],
  },
  wedding: {
    title: 'Church wedding',
    description: 'Apply at least three months before the preferred date. The office schedules the canonical interview and publishes the banns.',
    booking: true,
    fields: [
      ['groom_name', 'Groom’s full name', 'text', true],
      ['bride_name', 'Bride’s full name', 'text', true],
      ['groom_parish', 'Groom’s parish of residence', 'text', true],
      ['bride_parish', 'Bride’s parish of residence', 'text', true],
    ],
    steps: ['Canonical interview completed', 'Baptismal and Confirmation certificates (for marriage) received',
      'PSA CENOMAR received for both parties', 'Marriage license or Article 34 affidavit received',
      'Pre-Cana seminar completed', 'Banns published for three Sundays'],
  },
  certificate: {
    title: 'Certificate request',
    description: 'Baptismal, Confirmation, and marriage certificates from this parish’s registers. Allow three working days for release.',
    booking: false,
    fields: [
      ['record_type', 'Certificate type (baptismal, Confirmation, or marriage)', 'text', true],
      ['name_on_record', 'Name as written in the record', 'text', true],
      ['sacrament_date', 'Date of the sacrament, if known', 'date', false],
      ['parents', 'Parents’ names (baptismal and Confirmation records)', 'text', false],
      ['purpose', 'Purpose (marriage, school, passport, employment)', 'text', true],
    ],
    steps: ['Verify requester details', 'Locate the entry in the register (book, page, line)',
      'Prepare the certificate for the parish priest’s signature', 'Release the certificate to the requester'],
  },
  intention: {
    title: 'Mass intention',
    description: 'Offer a Mass for the dead, in thanksgiving, for healing, or for a special intention.',
    booking: true,
    fields: [
      ['intention_type', 'Intention (for the dead, thanksgiving, healing, special)', 'text', true],
      ['offered_for', 'Name or names to be mentioned', 'text', true],
      ['requested_mass', 'Preferred Mass (day and time)', 'text', false],
      ['offered_by', 'Offered by (name to be announced)', 'text', false],
    ],
    steps: ['Review intention details', 'Check Mass availability'],
  },
  funeral: {
    title: 'Funeral arrangements',
    description: 'Funeral Mass or blessing of the remains. Call the office first for urgent arrangements.',
    booking: true,
    fields: [
      ['deceased_name', 'Full name of the deceased', 'text', true],
      ['date_of_death', 'Date of death', 'date', true],
      ['wake_location', 'Wake location', 'text', true],
      ['interment', 'Place of interment or inurnment', 'text', false],
      ['relationship', 'Your relationship to the deceased', 'text', true],
    ],
    steps: ['Review family details', 'Death certificate copy received', 'Confirm clergy and venue availability',
      'Cemetery or columbarium schedule coordinated'],
  },
};

// Philippine time has no daylight saving time, so a fixed +08:00 offset is exact.
function clock(now) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(now);
  const [y, m, d] = ['year', 'month', 'day'].map(type => Number(parts.find(part => part.type === type).value));
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  const at = (offset, hhmm) => {
    const [h, min] = hhmm.split(':').map(Number);
    return new Date(Date.UTC(y, m - 1, d + offset, h - 8, min));
  };
  const date = offset => new Date(Date.UTC(y, m - 1, d + offset)).toISOString().slice(0, 10);
  // n >= 1: nth upcoming weekday (never today). n <= -1: nth previous weekday (never today).
  const weekday = (target, n) => n > 0 ? ((target - dow + 7) % 7 || 7) + 7 * (n - 1) : -(((dow - target + 7) % 7) || 7) + 7 * (n + 1);
  const ago = minutes => new Date(Math.min(+now - 60_000, Math.max(+now - minutes * 60_000, +at(0, '00:05'))));
  return { at, date, ago, sunday: n => weekday(0, n), saturday: n => weekday(6, n) };
}

const demoHash = (label, key) => createHash('sha256').update(`parish-demo:${label}:${key}`).digest();
export const demoReference = key => `PR-${demoHash('reference', key).toString('hex').slice(0, 16).toUpperCase()}`;
export const demoTrackingKey = key => demoHash('tracking', key).toString('base64url');

function scenarios(t) {
  const { at, date, ago, sunday, saturday } = t;
  const sun1 = sunday(1);
  const lastSun = sunday(-1);
  const wedding6 = saturday(6);
  const wedding4 = saturday(4);
  const pastWedding = saturday(-3);
  return [
    // Demo Central Parish: busy town parish.
    { key: 'c-baptism-new', parish: 'demo-central', service: 'baptism', version: 2, source: 'public',
      name: 'Kristine Joy Santos', email: 'kristine.santos@example.com', preferredOn: date(sun1), status: 'received',
      answers: { child_name: 'Gabriel Miguel Santos Reyes', birth_date: date(-62), birth_place: 'Demo City General Hospital',
        father_name: 'Mark Anthony Reyes', mother_name: 'Kristine Joy Santos', godparents: 'Ninong: Paolo Cruz; Ninang: Liza Mae Garcia',
        residence: 'Purok 4, Brgy. San Isidro, Demo City' },
      events: [[ago(140), null, 'received']] },
    { key: 'c-baptism-review', parish: 'demo-central', service: 'baptism', version: 2, source: 'public',
      name: 'Jerome Villanueva', email: 'jerome.villanueva@example.com', preferredOn: date(sunday(2)), status: 'in_review', steps: 2,
      answers: { child_name: 'Althea Faith Villanueva', birth_date: date(-110), birth_place: 'Demo Lying-in Clinic, Brgy. Poblacion',
        father_name: 'Jerome Villanueva', mother_name: 'Camille Ann Ocampo', godparents: 'Ninong: Rodel Aquino; Ninang: Joanna Perez',
        residence: 'Blk 2 Lot 7, Villa Esperanza Subd., Demo City' },
      events: [[at(-4, '19:42'), null, 'received'], [at(-3, '09:05'), 'CC', 'in_review'], [at(-3, '09:20'), 'CC', 'checklist_updated']] },
    { key: 'c-baptism-needs-info', parish: 'demo-central', service: 'baptism', version: 2, source: 'public',
      name: 'Maricel Domingo', email: 'maricel.domingo@example.com', preferredOn: date(sun1), status: 'needs_info',
      answers: { child_name: 'Lance Adrian Domingo', birth_date: date(-200), birth_place: 'Demo City General Hospital',
        father_name: '', mother_name: 'Maricel Domingo', godparents: 'Ninong: Arnel Sison; Ninang: Grace Valdez',
        residence: 'Sitio Malinis, Brgy. San Roque, Demo City' },
      events: [[at(-9, '13:10'), null, 'received'], [at(-8, '08:45'), 'CC', 'in_review'],
        [at(-8, '08:52'), 'CC', 'intake_updated'],
        [at(-8, '09:00'), 'CC', 'needs_info', 'The PSA birth certificate copy is not legible. Please bring a clear copy and the godparents’ Confirmation certificates.']] },
    { key: 'c-baptism-confirmed', parish: 'demo-central', service: 'baptism', version: 2, source: 'staff',
      name: 'Rowena Pascual', email: null, preferredOn: date(sun1), status: 'confirmed', steps: 'all',
      booking: { start: at(sun1, '10:30'), end: at(sun1, '11:15'), venue: 'Baptistry' },
      answers: { child_name: 'Elijah James Pascual Tan', birth_date: date(-95), birth_place: 'Demo Medical Center',
        father_name: 'Jonathan Tan', mother_name: 'Rowena Pascual', godparents: 'Ninong: Dennis Lao; Ninang: Rhea Concepcion',
        residence: 'Brgy. Mabini, Demo City' },
      events: [[at(-16, '10:15'), 'CC', 'received'], [at(-16, '10:16'), 'CC', 'in_review'], [at(-6, '16:30'), 'CC', 'checklist_updated'],
        [at(-6, '16:34'), 'CA', 'confirmed']] },
    { key: 'c-baptism-old-form', parish: 'demo-central', service: 'baptism', version: 1, source: 'public',
      name: 'Bernadette Flores', email: 'bernadette.flores@example.com', preferredOn: date(lastSun), status: 'completed', steps: 'all',
      booking: { start: at(lastSun, '10:30'), end: at(lastSun, '11:15'), venue: 'Baptistry' },
      answers: { subject: 'Sophia Isabelle Flores Mendoza' },
      events: [[at(-40, '21:02'), null, 'received'], [at(-38, '08:30'), 'CC', 'in_review'], [at(-25, '14:00'), 'CC', 'checklist_updated'],
        [at(-25, '14:05'), 'CA', 'confirmed'], [at(lastSun, '11:40'), 'CC', 'completed']] },
    { key: 'c-wedding-confirmed', parish: 'demo-central', service: 'wedding', version: 2, source: 'public',
      name: 'Patricia Anne Lim', email: 'patricia.lim@example.com', preferredOn: date(wedding6), status: 'confirmed', steps: 'all',
      booking: { start: at(wedding6, '15:00'), end: at(wedding6, '16:30'), venue: 'Main church' },
      answers: { groom_name: 'Joshua Miguel Ramos', bride_name: 'Patricia Anne Lim',
        groom_parish: 'Demo Central Parish', bride_parish: 'Demo Central Parish' },
      events: [[at(-120, '20:15'), null, 'received'], [at(-118, '09:00'), 'CC', 'in_review'], [at(-90, '15:00'), 'CC', 'checklist_updated'],
        [at(-20, '10:00'), 'CC', 'checklist_updated'], [at(-12, '11:30'), 'CA', 'confirmed']] },
    { key: 'c-wedding-mixed', parish: 'demo-central', service: 'wedding', version: 2, source: 'staff',
      name: 'Daniel Robles', email: 'daniel.robles@example.com', preferredOn: date(saturday(12)), status: 'in_review', steps: 3,
      answers: { groom_name: 'Daniel Robles', bride_name: 'Hannah Grace Mercado',
        groom_parish: 'Demo Central Parish', bride_parish: 'Baptized in another Christian denomination' },
      events: [[at(-21, '14:20'), 'CC', 'received'], [at(-21, '14:21'), 'CC', 'in_review'], [at(-7, '10:10'), 'CC', 'checklist_updated']],
      grants: [{ observer: 'DIO', by: 'CA', at: at(-2, '09:15'), expires: at(5, '09:15'),
        reason: 'Mixed marriage: Chancery review of the canonical interview and permission request.' }] },
    { key: 'c-wedding-referred', parish: 'demo-central', service: 'wedding', version: 2, source: 'public',
      name: 'Carlo Mendoza', email: 'carlo.mendoza@example.com', preferredOn: date(saturday(16)), status: 'referred', steps: 1,
      answers: { groom_name: 'Carlo Mendoza', bride_name: 'Janine Rose Abad',
        groom_parish: 'Demo Central Parish', bride_parish: 'Demo Coastal Parish' },
      events: [[at(-11, '18:45'), null, 'received'], [at(-10, '08:40'), 'CC', 'in_review'], [at(-10, '09:30'), 'CC', 'checklist_updated'],
        [at(-10, '09:45'), 'CA', 'referred', 'The couple will marry in the bride’s parish. Canonical interview done here; documents follow.']] },
    { key: 'c-wedding-done', parish: 'demo-central', service: 'wedding', version: 2, source: 'public',
      name: 'Mary Grace Navarro', email: 'marygrace.navarro@example.com', preferredOn: date(pastWedding), status: 'completed', steps: 'all',
      booking: { start: at(pastWedding, '14:00'), end: at(pastWedding, '15:30'), venue: 'Main church' },
      answers: { groom_name: 'Paulo Enrique Cruz', bride_name: 'Mary Grace Navarro',
        groom_parish: 'Demo Central Parish', bride_parish: 'Demo Central Parish' },
      events: [[at(-150, '19:30'), null, 'received'], [at(-149, '09:00'), 'CC', 'in_review'], [at(-60, '15:10'), 'CC', 'checklist_updated'],
        [at(-45, '10:00'), 'CA', 'confirmed'], [at(pastWedding, '16:10'), 'CA', 'completed']],
      grants: [{ observer: 'CHA', by: 'CA', at: at(-50, '11:00'), expires: at(-43, '11:00'), revoked: at(-46, '15:00'),
        reason: 'Verify the Article 34 affidavit before confirmation.' }] },
    { key: 'c-cert-done', parish: 'demo-central', service: 'certificate', version: 2, source: 'public',
      name: 'Liza Mae Garcia', email: 'lizamae.garcia@example.com', preferredOn: null, status: 'completed', steps: 'all',
      answers: { record_type: 'Baptismal', name_on_record: 'Liza Mae Garcia', sacrament_date: '1996-05-12',
        parents: 'Ernesto Garcia and Leonora Bautista', purpose: 'Passport application' },
      events: [[at(-3, '07:55'), null, 'received'], [at(-3, '08:30'), 'CC', 'in_review'], [at(-2, '10:00'), 'CC', 'checklist_updated'],
        [at(-1, '14:15'), 'CC', 'checklist_updated'], [at(-1, '14:20'), 'CC', 'completed']] },
    { key: 'c-cert-new', parish: 'demo-central', service: 'certificate', version: 2, source: 'public',
      name: 'Joanna Perez', email: 'joanna.perez@example.com', preferredOn: null, status: 'received',
      answers: { record_type: 'Confirmation', name_on_record: 'Joanna Marie Perez', sacrament_date: '',
        parents: 'Rogelio Perez and Amelia Santos', purpose: 'Marriage (requested by the bride’s parish)' },
      events: [[ago(55), null, 'received']] },
    { key: 'c-cert-duplicate', parish: 'demo-central', service: 'certificate', version: 2, source: 'public',
      name: 'Joanna Perez', email: 'joanna.perez@example.com', preferredOn: null, status: 'canceled',
      answers: { record_type: 'Confirmation', name_on_record: 'Joanna Marie Perez', sacrament_date: '',
        parents: 'Rogelio Perez and Amelia Santos', purpose: 'Marriage' },
      events: [[ago(58), null, 'received'], [ago(30), 'CC', 'canceled', 'Duplicate submission. The requester confirmed the other request.']] },
    { key: 'c-intention-confirmed', parish: 'demo-central', service: 'intention', version: 2, source: 'staff',
      name: 'Teresita Dela Cruz', email: null, preferredOn: date(sun1), status: 'confirmed', steps: 'all',
      booking: { start: at(sun1, '06:00'), end: at(sun1, '07:00'), venue: 'Main church' },
      answers: { intention_type: 'For the dead (40th day)', offered_for: '+ Lorenzo Dela Cruz',
        requested_mass: 'Sunday 6:00 AM', offered_by: 'The Dela Cruz family' },
      events: [[at(-2, '08:10'), 'CC', 'received'], [at(-2, '08:11'), 'CC', 'in_review'], [at(-2, '08:12'), 'CC', 'checklist_updated'],
        [at(-2, '08:13'), 'CC', 'confirmed']] },
    { key: 'c-intention-same-mass', parish: 'demo-central', service: 'intention', version: 2, source: 'public',
      name: 'Arnel Sison', email: 'arnel.sison@example.com', preferredOn: date(sun1), status: 'in_review', steps: 'all',
      answers: { intention_type: 'Thanksgiving', offered_for: '50th birthday of Grace Valdez-Sison',
        requested_mass: 'Sunday 6:00 AM', offered_by: 'Husband and children' },
      events: [[at(-1, '20:30'), null, 'received'], [ago(45), 'CC', 'in_review'], [ago(44), 'CC', 'checklist_updated']] },
    { key: 'c-funeral-to-close', parish: 'demo-central', service: 'funeral', version: 2, source: 'staff',
      name: 'Eduardo de Leon', email: 'eduardo.deleon@example.com', preferredOn: date(-1), status: 'confirmed', steps: 'all',
      booking: { start: at(-1, '09:00'), end: at(-1, '10:30'), venue: 'Main church' },
      answers: { deceased_name: 'Rosario Bautista vda. de Leon', date_of_death: date(-5),
        wake_location: 'Family residence, Purok 2, Brgy. Poblacion', interment: 'Demo City Memorial Park', relationship: 'Son' },
      events: [[at(-4, '07:40'), 'CC', 'received'], [at(-4, '07:41'), 'CC', 'in_review'], [at(-3, '16:00'), 'CC', 'checklist_updated'],
        [at(-3, '16:05'), 'CA', 'confirmed']] },
    { key: 'c-funeral-upcoming', parish: 'demo-central', service: 'funeral', version: 2, source: 'staff',
      name: 'Nenita Ocampo', email: null, preferredOn: date(2), status: 'confirmed', steps: 'all',
      booking: { start: at(2, '08:00'), end: at(2, '09:30'), venue: 'Main church' },
      answers: { deceased_name: 'Felipe Ocampo Sr.', date_of_death: date(-2),
        wake_location: 'Demo Funeral Homes, Rizal Avenue', interment: 'Demo City Public Cemetery', relationship: 'Wife' },
      events: [[at(-1, '15:20'), 'CC', 'received'], [at(-1, '15:21'), 'CC', 'in_review'], [ago(100), 'CC', 'checklist_updated'],
        [ago(95), 'CA', 'confirmed']] },
    { key: 'c-blessing-house', parish: 'demo-central', service: 'blessing', version: 1, source: 'public',
      name: 'Jonathan Tan', email: 'jonathan.tan@example.com', preferredOn: date(3), status: 'confirmed', steps: 'all',
      booking: { start: at(3, '16:00'), end: at(3, '17:00'), venue: 'House blessing: Blk 5 Lot 12, Villa Esperanza Subd.' },
      answers: { subject: 'Blessing of a newly built house, Blk 5 Lot 12, Villa Esperanza Subd.' },
      events: [[at(-6, '12:30'), null, 'received'], [at(-5, '09:00'), 'CC', 'in_review'], [at(-5, '09:05'), 'CC', 'checklist_updated'],
        [at(-5, '09:10'), 'CC', 'confirmed']] },
    { key: 'c-sick-call', parish: 'demo-central', service: 'pastoral', version: 1, source: 'staff',
      name: 'Gloria Aquino', email: null, preferredOn: date(-1), status: 'completed', steps: 'all',
      booking: { start: at(-1, '15:00'), end: at(-1, '15:45'), venue: 'Home visit: Brgy. San Roque' },
      answers: { subject: 'Anointing of the sick for a bedridden parent, 88 years old' },
      events: [[at(-1, '11:05'), 'CC', 'received'], [at(-1, '11:06'), 'CC', 'in_review'], [at(-1, '11:10'), 'CC', 'checklist_updated'],
        [at(-1, '11:12'), 'CC', 'confirmed'], [at(-1, '17:30'), 'CC', 'completed']] },
    { key: 'c-confirmation-walkin', parish: 'demo-central', service: 'confirmation', version: 1, source: 'staff',
      name: 'Angelica Mae Torres', email: null, preferredOn: null, status: 'received',
      answers: { subject: 'Angelica Mae Torres (Grade 10, Demo National High School)' },
      events: [[ago(25), 'CC', 'received']] },
    { key: 'c-communion-review', parish: 'demo-central', service: 'communion', version: 1, source: 'public',
      name: 'Rhea Concepcion', email: 'rhea.concepcion@example.com', preferredOn: date(sunday(8)), status: 'in_review', steps: 1,
      answers: { subject: 'Juan Carlo Navarro Concepcion (Grade 3)' },
      events: [[at(-13, '21:15'), null, 'received'], [at(-12, '10:00'), 'CC', 'in_review'], [at(-12, '10:05'), 'CC', 'checklist_updated']] },

    // Demo Coastal Parish: smaller fishing-town parish.
    { key: 'k-wedding-referral', parish: 'demo-coastal', service: 'wedding', version: 2, source: 'referral', referredFrom: 'c-wedding-referred',
      status: 'in_review', steps: 1,
      events: [[at(-10, '09:45'), 'CA', 'referral_received', 'The couple will marry in the bride’s parish. Canonical interview done here; documents follow.'],
        [at(-9, '10:30'), 'KC', 'in_review'], [at(-9, '10:40'), 'KC', 'checklist_updated']] },
    { key: 'k-boat-blessing', parish: 'demo-coastal', service: 'blessing', version: 1, source: 'staff',
      name: 'Samahan ng Mangingisda (fisherfolk association)', email: 'fisherfolk.assoc@example.com', preferredOn: date(5),
      status: 'confirmed', steps: 'all',
      booking: { start: at(5, '06:30'), end: at(5, '07:30'), venue: 'Fishing port (pantalan)' },
      answers: { subject: 'Blessing of fishing boats before the barangay fiesta, about 40 bancas' },
      events: [[at(-14, '09:00'), 'KC', 'received'], [at(-14, '09:01'), 'KC', 'in_review'], [at(-10, '14:00'), 'KC', 'checklist_updated'],
        [at(-10, '14:10'), 'KA', 'confirmed']] },
    { key: 'k-baptism-new', parish: 'demo-coastal', service: 'baptism', version: 2, source: 'public',
      name: 'Rosalie Manalo', email: 'rosalie.manalo@example.com', preferredOn: date(sunday(2)), status: 'received',
      answers: { child_name: 'Mikaela Rose Manalo', birth_date: date(-75), birth_place: 'Coastal Rural Health Unit',
        father_name: 'Efren Manalo', mother_name: 'Rosalie Jimenez', godparents: 'Ninong: Victor Salazar; Ninang: Nora Lacson',
        residence: 'Sitio Dalampasigan, Brgy. Talisay' },
      events: [[ago(200), null, 'received']] },
    { key: 'k-funeral-done', parish: 'demo-coastal', service: 'funeral', version: 2, source: 'staff',
      name: 'Victor Salazar', email: null, preferredOn: date(-6), status: 'completed', steps: 'all',
      booking: { start: at(-6, '14:00'), end: at(-6, '15:00'), venue: 'San Pedro Chapel, Brgy. Talisay' },
      answers: { deceased_name: 'Mario Salazar', date_of_death: date(-10), wake_location: 'Family residence, Brgy. Talisay',
        interment: 'Talisay Public Cemetery', relationship: 'Son' },
      events: [[at(-9, '08:00'), 'KC', 'received'], [at(-9, '08:01'), 'KC', 'in_review'], [at(-8, '10:00'), 'KC', 'checklist_updated'],
        [at(-8, '10:05'), 'KA', 'confirmed'], [at(-6, '16:00'), 'KC', 'completed']],
      grants: [{ observer: 'DIO', by: 'KA', at: at(-8, '11:00'), expires: at(-1, '11:00'),
        reason: 'Diocesan audit of funeral stipend practice.' }] },
    { key: 'k-intention-done', parish: 'demo-coastal', service: 'intention', version: 2, source: 'staff',
      name: 'Nora Lacson', email: null, preferredOn: date(lastSun), status: 'completed', steps: 'all',
      booking: { start: at(lastSun, '07:00'), end: at(lastSun, '08:00'), venue: 'Main church' },
      answers: { intention_type: 'Special intention', offered_for: 'Safety of fishermen at sea during the amihan season',
        requested_mass: 'Sunday 7:00 AM', offered_by: 'Lacson family' },
      events: [[at(-9, '15:00'), 'KC', 'received'], [at(-9, '15:01'), 'KC', 'in_review'], [at(-9, '15:02'), 'KC', 'checklist_updated'],
        [at(-9, '15:03'), 'KC', 'confirmed'], [at(lastSun, '09:00'), 'KC', 'completed']] },
    { key: 'k-cert-needs-info', parish: 'demo-coastal', service: 'certificate', version: 2, source: 'public',
      name: 'Efren Manalo', email: 'efren.manalo@example.com', preferredOn: null, status: 'needs_info', steps: 1,
      answers: { record_type: 'Baptismal', name_on_record: 'Efren Manalo', sacrament_date: '',
        parents: '', purpose: 'Employment abroad (OFW requirements)' },
      events: [[at(-5, '10:00'), null, 'received'], [at(-4, '09:00'), 'KC', 'in_review'], [at(-4, '09:05'), 'KC', 'checklist_updated'],
        [at(-4, '11:30'), 'KC', 'needs_info', 'No matching entry in the 1985–1988 registers. Please give your parents’ full names and the year of baptism.']] },
    { key: 'k-wedding-confirmed', parish: 'demo-coastal', service: 'wedding', version: 2, source: 'public',
      name: 'Nikki Salazar', email: 'nikki.salazar@example.com', preferredOn: date(wedding4), status: 'confirmed', steps: 'all',
      booking: { start: at(wedding4, '09:00'), end: at(wedding4, '10:30'), venue: 'Main church' },
      answers: { groom_name: 'Raymond Lacson', bride_name: 'Nikki Salazar',
        groom_parish: 'Demo Coastal Parish', bride_parish: 'Demo Coastal Parish' },
      events: [[at(-100, '18:00'), null, 'received'], [at(-99, '09:00'), 'KC', 'in_review'], [at(-30, '10:00'), 'KC', 'checklist_updated'],
        [at(-14, '10:00'), 'KA', 'confirmed']] },
    { key: 'k-sick-communion', parish: 'demo-coastal', service: 'pastoral', version: 1, source: 'public',
      name: 'Lourdes Jimenez', email: 'lourdes.jimenez@example.com', preferredOn: date(4), status: 'received',
      answers: { subject: 'Monthly Communion to the sick for an elderly mother who can no longer attend Mass' },
      events: [[ago(320), null, 'received']] },
  ];
}

function collectionEntries(t) {
  const { at, ago } = t;
  return [
    { parish: 'demo-central', at: ago(150), by: 'CC', method: 'cash', category: 'offering', amount: '300.00', request: 'c-intention-confirmed' },
    { parish: 'demo-central', at: ago(130), by: 'CC', method: 'cash', category: 'approved_charge', amount: '500.00', request: 'c-baptism-confirmed' },
    { parish: 'demo-central', at: ago(110), by: 'CA', method: 'verified_transfer', category: 'approved_charge', amount: '8000.00',
      reference: 'GCash 9031245718263', request: 'c-wedding-confirmed' },
    { parish: 'demo-central', at: ago(90), by: 'CC', method: 'cash', category: 'donation', amount: '1000.00' },
    { parish: 'demo-central', at: ago(70), by: 'CC', method: 'cash', category: 'offering', amount: '3000.00', request: 'c-intention-same-mass',
      void: { by: 'CA', at: ago(40), reason: 'Entered ₱3,000 instead of ₱300. Re-entered with the correct amount.' } },
    { parish: 'demo-central', at: ago(39), by: 'CC', method: 'cash', category: 'offering', amount: '300.00', request: 'c-intention-same-mass' },
    { parish: 'demo-central', at: ago(20), by: 'CC', method: 'cash', category: 'approved_charge', amount: '100.00', request: 'c-cert-new' },
    { parish: 'demo-central', at: at(-1, '10:45'), by: 'CC', method: 'cash', category: 'donation', amount: '2000.00', request: 'c-funeral-to-close' },
    { parish: 'demo-central', at: at(-1, '14:20'), by: 'CC', method: 'cash', category: 'approved_charge', amount: '150.00', request: 'c-cert-done' },
    { parish: 'demo-central', at: at(-1, '16:05'), by: 'CA', method: 'verified_transfer', category: 'donation', amount: '5000.00',
      reference: 'BPI online 004571' },
    { parish: 'demo-central', at: at(-2, '08:20'), by: 'CC', method: 'cash', category: 'offering', amount: '500.00' },
    { parish: 'demo-coastal', at: ago(120), by: 'KC', method: 'cash', category: 'offering', amount: '200.00' },
    { parish: 'demo-coastal', at: ago(80), by: 'KA', method: 'verified_transfer', category: 'approved_charge', amount: '2500.00',
      reference: 'Maya 6F2K9PXQ', request: 'k-wedding-confirmed' },
    { parish: 'demo-coastal', at: at(-1, '09:30'), by: 'KC', method: 'cash', category: 'donation', amount: '1500.00', request: 'k-funeral-done' },
  ];
}

const changesRevision = new Set(['intake_updated', 'checklist_updated', 'in_review', 'needs_info', 'confirmed', 'completed', 'canceled', 'referred']);

async function ensureAccounts(db, parishes) {
  const password = process.env.DEMO_PASSWORD;
  const hash = await hashPassword(password);
  for (const account of staffAccounts) {
    await db.query(`INSERT INTO staff_users (diocese_id, parish_id, email, display_name, password_hash, role, active)
      VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (email) DO NOTHING`,
    [demoDioceseId, account.parish ? parishes[account.parish].id : null, account.email, account.name, hash, account.role, account.active ?? true]);
  }
}

async function ensureRevisedServices(db, parishes) {
  const services = {};
  for (const [slug, parish] of Object.entries(parishes)) {
    const rows = await db.query(`SELECT s.code, s.id, v.version, v.fields, v.steps, v.booking_required
      FROM services s JOIN service_versions v ON v.service_id = s.id WHERE s.parish_id = $1`, [parish.id]);
    for (const [code, revised] of Object.entries(revisedServices)) {
      const v1 = rows.rows.find(row => row.code === code && row.version === 1);
      if (!v1) throw new Error(`Run npm run db:seed first: ${slug} has no ${code} service.`);
      const fields = revised.fields.map(([key, label, type, required]) => ({ key, label, type, required }));
      const v2 = rows.rows.find(row => row.code === code && row.version === 2);
      if (!v2) {
        await db.query(`INSERT INTO service_versions (parish_id, service_id, version, title, description, booking_required, public_intake, fields, steps)
          VALUES ($1, $2, 2, $3, $4, $5, true, $6, $7)`,
        [parish.id, v1.id, revised.title, revised.description, revised.booking, JSON.stringify(fields), JSON.stringify(revised.steps)]);
      } else if (JSON.stringify(v2.fields.map(field => field.key)) !== JSON.stringify(fields.map(field => field.key))) {
        throw new Error(`${slug} already has a different version 2 of ${code}. Load demo data into a fresh database.`);
      }
    }
    const all = await db.query(`SELECT s.code, s.id, v.version, v.fields, v.steps, v.booking_required
      FROM services s JOIN service_versions v ON v.service_id = s.id WHERE s.parish_id = $1`, [parish.id]);
    for (const row of all.rows) services[`${slug}:${row.code}:${row.version}`] = row;
  }
  return services;
}

export async function loadDemo(db, { reset = false, now = new Date() } = {}) {
  const parishRows = await db.query('SELECT id, slug, diocese_id FROM parishes WHERE diocese_id = $1', [demoDioceseId]);
  const parishes = Object.fromEntries(parishRows.rows.map(row => [row.slug, row]));
  if (!parishes['demo-central'] || !parishes['demo-coastal']) throw new Error('Run npm run db:seed before loading demo data.');
  const parishIds = parishRows.rows.map(row => row.id);

  await ensureAccounts(db, parishes);
  const services = await ensureRevisedServices(db, parishes);

  const t = clock(now);
  const list = scenarios(t);
  const existing = await db.query('SELECT count(*)::int AS total FROM requests WHERE reference = ANY($1)', [list.map(item => demoReference(item.key))]);
  if (existing.rows[0].total && !reset) return { skipped: true };
  if (reset) {
    await db.query('DELETE FROM case_grants WHERE diocese_id = $1', [demoDioceseId]);
    await db.query('DELETE FROM collections WHERE parish_id = ANY($1)', [parishIds]);
    await db.query('DELETE FROM request_events WHERE parish_id = ANY($1)', [parishIds]);
    await db.query('DELETE FROM requests WHERE parish_id = ANY($1)', [parishIds]);
  }

  const actorRows = await db.query('SELECT id, email FROM staff_users WHERE email = ANY($1)', [Object.values(actorEmails)]);
  const actors = Object.fromEntries(Object.entries(actorEmails).map(([key, email]) => {
    const row = actorRows.rows.find(item => item.email === email);
    if (!row) throw new Error(`Missing demo account ${email}. Run npm run db:seed first.`);
    return [key, row.id];
  }));

  const inserted = {};
  const bookings = [];
  for (const item of list) {
    const parish = parishes[item.parish];
    const service = services[`${item.parish}:${item.service}:${item.version}`];
    if (!service) throw new Error(`${item.key}: ${item.service} version ${item.version} is missing.`);
    const parent = item.referredFrom ? inserted[item.referredFrom] : null;
    if (item.referredFrom && !parent) throw new Error(`${item.key}: list the referring request first.`);

    const answerSource = parent ? Object.fromEntries(service.fields.flatMap(field => {
      const match = parent.service.fields.find(old => old.key === field.key && old.type === field.type && old.label === field.label);
      return match && parent.answers[field.key] ? [[field.key, parent.answers[field.key]]] : [];
    })) : item.answers;
    const data = requestFields({ name: parent ? parent.name : item.name, preferredOn: parent ? parent.preferredOn : item.preferredOn,
      answers: answerSource }, service.fields);
    const steps = item.steps === 'all' ? service.steps : service.steps.slice(0, item.steps || 0);
    checkedSteps(steps, service.steps);

    const booking = item.booking || null;
    const scheduled = ['confirmed', 'completed'].includes(item.status) && service.booking_required;
    if (scheduled !== Boolean(booking)) throw new Error(`${item.key}: booking does not match its status and service.`);
    if (['confirmed', 'completed'].includes(item.status) && steps.length !== service.steps.length) {
      throw new Error(`${item.key}: complete the checklist before ${item.status}.`);
    }
    if (item.status === 'completed' && booking && booking.start > now) throw new Error(`${item.key}: completed before its start.`);
    if (booking) {
      const clash = bookings.find(other => other.parish === item.parish && other.venue.toLowerCase() === booking.venue.toLowerCase()
        && other.start < booking.end && other.end > booking.start);
      if (clash) throw new Error(`${item.key}: overlaps ${clash.key} at ${booking.venue}.`);
      bookings.push({ ...booking, parish: item.parish, key: item.key });
    }
    const times = item.events.map(([at]) => at);
    if (times.some((time, index) => index && time < times[index - 1]) || times.at(-1) > now) {
      throw new Error(`${item.key}: events must be in order and in the past.`);
    }

    const email = parent ? parent.email : item.email;
    const tracking = item.source === 'public' ? fingerprint(demoTrackingKey(item.key)) : null;
    const revision = item.events.filter(([, , action]) => changesRevision.has(action)).length;
    const row = (await db.query(`INSERT INTO requests (diocese_id, parish_id, service_id, service_version, reference, source,
        referred_from_id, requester_name, email, tracking_hash, status, answers, completed_steps, preferred_on,
        starts_at, ends_at, venue, revision, created_at, updated_at)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20) RETURNING id`,
    [demoDioceseId, parish.id, service.id, item.version, demoReference(item.key), item.source, parent?.id ?? null,
      data.name, email, tracking, item.status, JSON.stringify(data.answers), steps, data.preferredOn,
      booking?.start ?? null, booking?.end ?? null, booking?.venue ?? null, revision, times[0], times.at(-1)])).rows[0];

    for (const [at, actor, action, detail] of item.events) {
      const text = action === 'confirmed' ? `${booking.venue} · ${booking.start.toISOString()} · ${booking.end.toISOString()}` : detail ?? null;
      await db.query(`INSERT INTO request_events (parish_id, request_id, actor_id, action, detail, created_at) VALUES ($1, $2, $3, $4, $5, $6)`,
        [parish.id, row.id, actor ? actors[actor] : null, action, text, at]);
    }
    for (const grant of item.grants || []) {
      await db.query(`INSERT INTO case_grants (diocese_id, request_id, observer_id, granted_by, reason, expires_at, revoked_at)
        VALUES ($1, $2, $3, $4, $5, $6, $7)`, [demoDioceseId, row.id, actors[grant.observer], actors[grant.by], grant.reason,
        grant.expires, grant.revoked ?? null]);
      await db.query(`INSERT INTO request_events (parish_id, request_id, actor_id, action, detail, created_at) VALUES ($1, $2, $3, 'access_granted', $4, $5)`,
        [parish.id, row.id, actors[grant.by], grant.reason, grant.at]);
      if (grant.revoked) {
        await db.query(`INSERT INTO request_events (parish_id, request_id, actor_id, action, created_at) VALUES ($1, $2, $3, 'access_revoked', $4)`,
          [parish.id, row.id, actors[grant.by], grant.revoked]);
      }
    }
    inserted[item.key] = { id: row.id, service, answers: data.answers, name: data.name, preferredOn: data.preferredOn, email };
  }

  for (const entry of collectionEntries(t)) {
    const request = entry.request ? inserted[entry.request] : null;
    const status = entry.request && list.find(item => item.key === entry.request).status;
    if (['canceled', 'referred'].includes(status)) throw new Error(`Collection for ${entry.request} is not allowed.`);
    const [pesos, centavos] = entry.amount.split('.');
    const amount = Number(pesos) * 100 + Number(centavos);
    const reference = entry.request ? demoReference(entry.request) : '';
    const paymentRef = entry.reference ?? null;
    await db.query(`INSERT INTO collections (parish_id, submission_id, submission_hash, request_id, received_by, method, category,
        amount_minor, payment_reference, received_at, voided_at, voided_by, void_reason)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
    [parishes[entry.parish].id, randomUUID(), fingerprint(JSON.stringify([entry.method, entry.category, amount, paymentRef, reference])),
      request?.id ?? null, actors[entry.by], entry.method, entry.category, amount, paymentRef, entry.at,
      entry.void?.at ?? null, entry.void ? actors[entry.void.by] : null, entry.void?.reason ?? null]);
  }

  return {
    skipped: false, requests: list.length, collections: collectionEntries(t).length,
    tracking: list.filter(item => item.source === 'public').map(item => ({
      parish: item.parish, service: item.service, status: item.status, reference: demoReference(item.key), trackingKey: demoTrackingKey(item.key),
    })),
  };
}
