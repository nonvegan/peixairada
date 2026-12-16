// BambooHR (2026-12-15): your days off — how many are left, the ones booked and asked for, the company's holidays — and,
// when the setup says so, days asked for and cancelled from the board. Eden's side (no desk on a day off) reads
// `awayOn` here; server/eden-auto.mjs does the rest.
import { readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { autoAgain, autoAway, autoClaim } from './eden-auto.mjs';
import { eden, edenSay } from './eden.mjs';
import { STATE_FILE } from './env.mjs';
import { json, jsonBody } from './http.mjs';
import { privateDir } from './key.mjs';
import { dayKey } from './lunch.mjs';
import { nativeNotify } from './notify.mjs';
import { setup } from './setup.mjs';
import { broadcast } from './sse.mjs';
import { notificationsOn } from './state.mjs';

// BambooHR's public API, v1, as you. It wants an API key or an app an admin lets in; someone who can have neither is
// answered all the same when signed in to its web page, so the board signs in as that page does, with your session: the
// cookies of it, pasted in Settings › BambooHR. The file holds `<company> <cookies>`, the company with them so they only
// ever go to its own address; cookies alone, written by hand, wait for the company. Those BambooHR sets anew with an
// answer to you are kept (`renew`), as a browser would.
//
// What its docs warn of (documentation.bamboohr.com, read 2026-12-15): the id 0 is you on `GET /employees/0` and
// nowhere else; an empty list of requests can mean "not allowed"; sign-ins refused again and again get the API shut off
// for a while, so a session refused once (401) is not tried again till another is pasted; a 429 says how long to wait. A balance
// is as of a date. Whether it already has the days booked ahead taken off is not in the docs, so it is asked
// (`takesAhead`): only then is what is left after them said.
//
// One thing at a time with it (`inLine`): a look, a press with the look after it, another session pasted. Whatever is under
// way belongs to the session it began with, and stops when the file holds another (`moved`).
const FAKE = process.env.BAMBOO_API || ''; // the tests' stand-in: this machine's alone, as your cookies go to it
const LOOPBACK = /^http:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/;

if (FAKE && !LOOPBACK.test(FAKE)) console.error('[peixairada] bamboo: BAMBOO_API is not a loopback address: not used');
const API_PATH = '/api/v1';
const API_OF = company => (LOOPBACK.test(FAKE) ? FAKE : `https://${company}.bamboohr.com`);
const COMPANY_RE = /^[a-z0-9][a-z0-9-]{0,62}$/;
const SESSION = 'PHPSESSID'; // the cookie a bare value pasted is taken for
const COOKIES_MAX = 16_000;

export const BAMBOO_FILE = join(dirname(STATE_FILE), 'bamboo-session');
const LOOK_FILE = join(dirname(STATE_FILE), 'bamboo-look.json'); // the last look, for the next start

export const BAMBOO_TICK_MS = Number(process.env.BAMBOO_TICK_MS || 60_000);

const LOOK_MS = 15 * 60_000; // all of it asked again: a session left alone for half an hour was found signed out
const RETRY_MS = 10 * 60_000; // after a look that failed
const FRESH_MS = Number(process.env.BAMBOO_FRESH_MS ?? 5 * 60_000); // how new your days off must be before a desk is booked or let go on their word
const SETTLED_MS = 2 * 60 * 60_000; // how old they may be for the rest; and not read for this long, the last ones known do
const AGAIN_MS = 60_000; // a look that failed is not made again for a desk's sake before this
const WAIT_MS = 20_000; // an answer, at most
const OUT_DAYS = 200; // holidays and who is out, this many days a call, till the end of next year
const FULL = 0.9; // this much of a day off is the day off: your hours may be a little under the company's, seven and a half of eight
const NOTE_MAX = 500;
const ASK_MAX = 60; // days in one request
const CHECK_HOUR = 10; // the balance reminder, from this hour…
const CHECK_DAYS = 14; // …and for this long after its day, should the board have been off

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** A day there is: 29 February of another year is none, and reads as March. */
const isDate = date =>
  typeof date === 'string' && DATE_RE.test(date) && dayKey(new Date(`${date}T12:00:00`).getTime()) === date;

const fresh = () => ({
  me: null, // {id, name, country}
  kinds: [], // [{id, name, units, ask, policy, balance, used, next}]
  hours: [0, 8, 8, 8, 8, 8, 0], // the company's hours a day, from Sunday
  requests: [], // yours, as requestOf made them
  holidays: [], // [{start, end, name}]
  out: [], // [{name, start, end}]: others
  outTill: null, // the last day those two were read for
  balanceAt: 0, // the last look your balance was read in
  takes: null, // kind id → true when its balance, as of a later date, has the days booked till then taken off
  why: {}, // part → why it was not read: balance, out, kinds
  seen: null, // request id → its last status: what is new is told once; null before the first look
  checked: null, // the year the balance reminder was last said
  at: 0, // the last look your requests were read in
  freshAt: 0, // when they were asked for then: an answer is as old as its question
  shutAt: 0, // and the holidays
  since: {}, // look, out → since when it has not been read: past a restart too
});

const bamboo = {
  company: null,
  jar: null, // the cookies: {name: value}
  sworn: null, // whose days off they are, by BambooHR's word since this start: who it is, then requests with their number
  fileAt: '', // the file's stamp when read, or written here
  unread: null, // why the file there is could not be read
  pasted: 0, // one more each time the file came from elsewhere, or went
  working: 0, // `pasted` as what is under way began
  refusedAt: '', // the stamp of the file whose session was refused: not tried again
  tried: false, // a look was over since the start, well or badly
  error: null,
  lookedAt: 0, // the last time all of it was asked for
  failedAt: 0, // and the last time anything was, and did not come
  giving: null, // the days of a request being cancelled: no desk is let go for those
  failed: false,
  waitTill: 0, // a 429's word
  busy: null,
  acting: false,
  said: '',
  saidN: Date.now(),
  ...fresh(),
};

// ---- pure parts -----------------------------------------------------------------------------------------------------

/** The setup's bamboo, shaped — or why not. */
export function cleanBamboo(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { error: 'expected {on?, kind?, ask?, desks?, skip?, holidays?, out?, alerts?, check?}' };
  }

  const out = {};

  for (const key of ['on', 'skip', 'holidays', 'out', 'alerts']) if (input[key] === false) out[key] = false;
  if (input.ask === true) out.ask = true;

  if (input.kind != null && input.kind !== '') {
    if (!/^\d{1,12}$/.test(String(input.kind))) return { error: 'kind: the number BambooHR gives a kind of time off' };
    out.kind = String(input.kind);
  }

  if (input.desks != null && input.desks !== 'ask') {
    if (!['go', 'keep'].includes(input.desks)) return { error: 'desks: ask, go or keep' };
    out.desks = input.desks;
  }

  if (input.check != null && input.check !== '') {
    if (!isDate(typeof input.check === 'string' ? `2028-${input.check}` : '')) {
      return { error: 'check: a day, as MM-DD' };
    }

    out.check = input.check;
  }

  return { bamboo: Object.keys(out).length ? out : null };
}

/** A company's address as typed — acme, acme.bamboohr.com, its URL — as its name; null when it is none. */
export function companyOf(text) {
  const name = String(text || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '')
    .replace(/\.bamboohr\.com$/, '');

  return COMPANY_RE.test(name) ? name : null;
}

/** Cookies as pasted — a request's whole Cookie header, or the session's value alone — by name; null when there are none. */
export function cookiesIn(text) {
  const line = String(text || '')
    .trim()
    .replace(/^cookie:\s*/i, '');

  if (!line || line.length > COOKIES_MAX || /[^\x20-\x7e]/.test(line)) return null;
  if (/^[\w%,-]{16,256}$/.test(line)) return { [SESSION]: line };
  const jar = {};

  for (const pair of line.split(';')) {
    const found = /^\s*([\w!#$%&'*+.^`|~-]+(?: \/[^\s;=]*)?)=(\S*)\s*$/.exec(pair); // with a path, only as kept here

    if (!found && pair.trim()) return null;
    // twice, for two paths: a browser sends the nearest first
    if (found && !Object.hasOwn(jar, found[1])) jar[found[1]] = found[2];
  }

  return Object.keys(jar).length ? jar : null;
}

/** Is a path one a cookie for `part` goes with (RFC 6265, 5.1.4)? */
const pathIn = (path, part) =>
  path === part || (path.startsWith(part) && (part.endsWith('/') || path[part.length] === '/'));

/** The cookies once an answer's `Set-Cookie` lines, from `host`, are in: those it ends taken out. One for a
 *  path — named, else that of the call `asked`, its last part off — is kept, and ended, as `name /its/path`, beside the
 *  session's own of that name (`cookiesFor`). */
export function cookiesAfter(jar, lines = [], host = 'bamboohr.com', asked = '/') {
  const out = { ...jar };

  for (const line of lines) {
    const found = /^\s*([\w!#$%&'*+.^`|~-]+)=([^;\s]*)/.exec(line);

    if (!found) continue;
    const said = name => new RegExp(`;\\s*${name}=([^;]*)`, 'i').exec(line)?.[1].trim();
    const [path, domain, age, ends] = ['path', 'domain', 'max-age', 'expires'].map(said);

    const part = path?.startsWith('/') ? path : asked.slice(0, asked.lastIndexOf('/')) || '/';

    // another path's or host's is not one a browser would send with these calls
    if (!(pathIn(`${API_PATH}/`, part) || part.startsWith(`${API_PATH}/`)) || /[\s=]/.test(part)) continue;
    const of = domain?.toLowerCase().replace(/^\./, '');

    if (of && !(`.${host}`.endsWith(`.${of}`) && /(^|\.)bamboohr\.com$/.test(of))) continue;
    const gone = /^-?\d+$/.test(age || '') ? Number(age) <= 0 : !!ends && Date.parse(ends) < Date.now();

    const name = part === '/' ? found[1] : `${found[1]} ${part}`;

    if (gone || !found[2]) delete out[name];
    else out[name] = found[2];
  }

  return out;
}

const cookieLine = jar =>
  Object.entries(jar)
    .map(([name, value]) => `${name}=${value}`)
    .join('; ');

/** The Cookie line of a call to `path`: the session's, and before them those kept for a part of the API it is in. */
export const cookiesFor = (jar, path) =>
  Object.entries(jar)
    .map(([key, value]) => [...key.split(' '), value])
    .filter(([, part, value]) => value === undefined || pathIn(path, part))
    .sort((left, right) => (right[2] ? right[1].length : 0) - (left[2] ? left[1].length : 0))
    .map(parts => `${parts[0]}=${parts.at(-1)}`)
    .join('; ');

/** The days from one date to another, both in. */
export function daysBetween(from, to) {
  const out = [];
  const date = new Date(`${from}T12:00:00`);

  for (; out.length < 800; date.setDate(date.getDate() + 1)) {
    const key = dayKey(date.getTime());

    if (key > to) break;
    out.push(key);
  }

  return out;
}

const weekdayOf = date => new Date(`${date}T12:00:00`).getDay();

/** What a day's amount is of a whole one: 1, 0.5 — in hours, against the company's for that weekday. */
const shareOf = (amount, units, date, hours) =>
  Math.round((units === 'hours' ? amount / (hours[weekdayOf(date)] || 8) : amount) * 10_000) / 10_000;

const STATUS = { superceded: 'superseded', canceled: 'cancelled' };
const STATES = new Set(['approved', 'requested', 'denied', 'cancelled', 'superseded']);

/** A request as BambooHR lists it, shaped: its days a share each (`days`) and in its own unit (`amounts`), as its amount. */
export function requestOf(raw, hours) {
  const units = raw.amount?.unit === 'hours' ? 'hours' : 'days';
  const days = {};
  const amounts = {};

  for (const [date, amount] of Object.entries(raw.dates || {})) {
    if (!DATE_RE.test(date) || !(Number(amount) > 0)) continue;
    days[date] = shareOf(Number(amount), units, date, hours);
    amounts[date] = Number(amount);
  }

  return {
    id: String(raw.id),
    status: STATUS[raw.status?.status] || String(raw.status?.status || ''),
    start: raw.start,
    end: raw.end,
    kind: String(raw.type?.id ?? ''),
    name: String(raw.type?.name || '').trim(),
    units,
    by: raw.employeeId == null ? null : String(raw.employeeId),
    amount: Number(raw.amount?.amount) || 0,
    days,
    amounts,
    canCancel: !!raw.actions?.cancel,
    note: String(raw.notes?.manager || '').trim() || null, // what came back with the answer
  };
}

/** Is a request listed whole enough to go by: whose state is said, and its days when it is one to come? */
export function requestRead(raw, today) {
  const status = STATUS[raw?.status?.status] || raw?.status?.status;

  if (raw?.id == null || !STATES.has(status)) return false;
  if (!DATE_RE.test(raw.start) || !DATE_RE.test(raw.end)) return false;
  if (!['approved', 'requested'].includes(status)) return true;
  const days = Object.entries(raw.dates && typeof raw.dates === 'object' ? raw.dates : {});

  if (!days.every(([date]) => DATE_RE.test(date) && date >= raw.start && date <= raw.end)) return false;
  if (raw.end < today) return true;
  if (!['days', 'hours'].includes(raw.amount?.unit)) return false; // four of what?
  const amounts = [raw.amount.amount, ...days.map(([, amount]) => amount)];

  if (!days.length) return false;
  if (!amounts.every(amount => /^\d+(\.\d+)?$/.test(String(amount)))) return false;
  const [total, ...each] = amounts.map(Number);

  // a day short of what the request says it is in all is a day not listed; each may be rounded by itself
  return Math.abs(each.reduce((sum, amount) => sum + amount, 0) - total) < 0.005 * (each.length + 1);
}

/** Your days off by date: how much of each, approved and asked for. */
export function daysOff(requests) {
  const out = {};

  for (const request of requests) {
    if (!['approved', 'requested'].includes(request.status)) continue;

    for (const [date, share] of Object.entries(request.days)) {
      out[date] ||= { approved: 0, requested: 0 };
      out[date][request.status] += share;
    }
  }

  return out;
}

/** Is it a whole day off? A request in hours may be a little under the company's day. */
export const wholeDay = share => share >= FULL;

/** The days a request from `from` to `to` would take: those with hours in them that are no holiday and not yours off
 *  already — `clash` the ones that are.
 *  @param {string} from @param {string} to
 *  @param {{ hours: number[], holidays: { start: string, end: string }[], off: Record<string, { approved: number, requested: number }> }} known */
export function askDays(from, to, { hours, holidays, off }) {
  const shut = date => holidays.some(holiday => holiday.start <= date && date <= holiday.end);
  const work = daysBetween(from, to).filter(date => hours[weekdayOf(date)] > 0 && !shut(date));

  return { work, clash: work.filter(date => off[date]) };
}

/** Does a balance, as of a date, have the days booked till then taken off? Asked the day before a request and on its
 *  last: a drop of just its days says yes. Anything else in between — days built up, days lost — reads as no. */
export const takesAhead = (before, after, booked) =>
  booked > 0 && Math.abs(before - after - booked) <= booked * 0.1 + 0.001;

/** The days booked ahead of a kind, from tomorrow, in its unit (today's is in today's balance): this year's (`amount`),
 *  apart from next year's (`later`), which may come out of days you are yet to get — and this year's, a request each. */
export function aheadOf(requests, kind, today) {
  const year = today.slice(0, 4);
  const spans = [];
  let amount = 0;
  let later = 0;

  for (const request of requests) {
    if (request.status !== 'approved' || request.kind !== kind) continue;
    const whole = Object.values(request.amounts).reduce((sum, amount) => sum + amount, 0) || 1;
    const span = { amount: 0, first: null, last: null };

    for (const date of Object.keys(request.amounts).sort()) {
      if (date <= today) continue;
      const part = (request.amount * request.amounts[date]) / whole;

      if (date.slice(0, 4) !== year) {
        later += part;
        continue;
      }

      span.amount += part;
      span.first ||= date;
      span.last = date;
    }

    amount += span.amount;
    if (span.first) spans.push(span);
  }

  const round = number => Math.round(number * 100) / 100;

  return { amount: round(amount), later: round(later), spans };
}

const REGIONS = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' });
const NO_COUNTRY = /^(EU|EZ|UN|QO|X[A-J]|XZ|ZZ)$/; // a union, or none: not somebody's country

/** Two letters as the code in use for a country, or null. */
function regionOf(code) {
  if (NO_COUNTRY.test(code)) return null;

  try {
    const now = new Intl.Locale(`und-${code}`).region;

    return REGIONS.of(now) ? now : null;
  } catch {
    return null; // not the shape of one
  }
}

// Every country by its English name; and by what else people write, the three letters too, as Intl has no names for those
const COUNTRIES = new Map();

for (const first of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
  for (const second of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
    const code = regionOf(first + second);

    if (code) COUNTRIES.set(REGIONS.of(code).toLowerCase(), code);
  }
}

for (const pair of (
  'england:GB scotland:GB wales:GB great britain:GB usa:US united states of america:US holland:NL ' +
  'the netherlands:NL czech republic:CZ turkey:TR'
).matchAll(/(\S[^:]*):(\w\w)/g)) {
  COUNTRIES.set(pair[1].trim(), pair[2]);
}

// every country's three letters (ISO 3166), and those sport has others for
const THREE = new Map(
  (
    'ABW:AW AFG:AF AGO:AO AIA:AI ALA:AX ALB:AL AND:AD ARE:AE ARG:AR ARM:AM ASM:AS ATA:AQ ATF:TF ATG:AG AUS:AU ' +
    'AUT:AT AZE:AZ BDI:BI BEL:BE BEN:BJ BES:BQ BFA:BF BGD:BD BGR:BG BHR:BH BHS:BS BIH:BA BLM:BL BLR:BY BLZ:BZ ' +
    'BMU:BM BOL:BO BRA:BR BRB:BB BRN:BN BTN:BT BVT:BV BWA:BW CAF:CF CAN:CA CCK:CC CHE:CH CHL:CL CHN:CN CIV:CI ' +
    'CMR:CM COD:CD COG:CG COK:CK COL:CO COM:KM CPV:CV CRI:CR CUB:CU CUW:CW CXR:CX CYM:KY CYP:CY CZE:CZ DEU:DE ' +
    'DJI:DJ DMA:DM DNK:DK DOM:DO DZA:DZ ECU:EC EGY:EG ERI:ER ESH:EH ESP:ES EST:EE ETH:ET FIN:FI FJI:FJ FLK:FK ' +
    'FRA:FR FRO:FO FSM:FM GAB:GA GBR:GB GEO:GE GGY:GG GHA:GH GIB:GI GIN:GN GLP:GP GMB:GM GNB:GW GNQ:GQ GRC:GR ' +
    'GRD:GD GRL:GL GTM:GT GUF:GF GUM:GU GUY:GY HKG:HK HMD:HM HND:HN HRV:HR HTI:HT HUN:HU IDN:ID IMN:IM IND:IN ' +
    'IOT:IO IRL:IE IRN:IR IRQ:IQ ISL:IS ISR:IL ITA:IT JAM:JM JEY:JE JOR:JO JPN:JP KAZ:KZ KEN:KE KGZ:KG KHM:KH ' +
    'KIR:KI KNA:KN KOR:KR KWT:KW LAO:LA LBN:LB LBR:LR LBY:LY LCA:LC LIE:LI LKA:LK LSO:LS LTU:LT LUX:LU LVA:LV ' +
    'MAC:MO MAF:MF MAR:MA MCO:MC MDA:MD MDG:MG MDV:MV MEX:MX MHL:MH MKD:MK MLI:ML MLT:MT MMR:MM MNE:ME MNG:MN ' +
    'MNP:MP MOZ:MZ MRT:MR MSR:MS MTQ:MQ MUS:MU MWI:MW MYS:MY MYT:YT NAM:NA NCL:NC NER:NE NFK:NF NGA:NG NIC:NI ' +
    'NIU:NU NLD:NL NOR:NO NPL:NP NRU:NR NZL:NZ OMN:OM PAK:PK PAN:PA PCN:PN PER:PE PHL:PH PLW:PW PNG:PG POL:PL ' +
    'PRI:PR PRK:KP PRT:PT PRY:PY PSE:PS PYF:PF QAT:QA REU:RE ROU:RO RUS:RU RWA:RW SAU:SA SDN:SD SEN:SN SGP:SG ' +
    'SGS:GS SHN:SH SJM:SJ SLB:SB SLE:SL SLV:SV SMR:SM SOM:SO SPM:PM SRB:RS SSD:SS STP:ST SUR:SR SVK:SK SVN:SI ' +
    'SWE:SE SWZ:SZ SXM:SX SYC:SC SYR:SY TCA:TC TCD:TD TGO:TG THA:TH TJK:TJ TKL:TK TKM:TM TLS:TL TON:TO TTO:TT ' +
    'TUN:TN TUR:TR TUV:TV TWN:TW TZA:TZ UGA:UG UKR:UA UMI:UM URY:UY USA:US UZB:UZ VAT:VA VCT:VC VEN:VE VGB:VG ' +
    'VIR:VI VNM:VN VUT:VU WLF:WF WSM:WS YEM:YE ZAF:ZA ZMB:ZM ZWE:ZW GER:DE POR:PT CRO:HR DEN:DK GRE:GR NED:NL ' +
    'SUI:CH'
  )
    .split(' ')
    .map(pair => /** @type {[string, string]} */ (pair.split(':'))),
);

/** A country as someone wrote it — PT, HUN, UK, Germany — as its two letters; null when it is none. */
export function countryOf(text) {
  const word = String(text || '').trim();

  if (word === 'UK') return 'GB';
  if (word === 'AM' || word === 'PM') return null; // half of a day, not Armenia
  if (/^[A-Z]{2}$/.test(word)) return regionOf(word);
  return THREE.get(word) || COUNTRIES.get(word.toLowerCase()) || null;
}

/** Is a holiday one of yours? A company with people in several countries lists every country's, and an employee is not
 *  told whose each is — but for its name: `HUN - Christmas Eve`, `Spain: …`, `Carnival (PT/ES)`. One that names countries and not
 *  yours is somebody else's; one that names none is everyone's, as all are when your country is not known. */
export function holidayMine(name, country) {
  const mine = countryOf(country);
  const before = /^(.{2,30}?)(?:\s+[-–]|\s*:)\s/.exec(name)?.[1] || '';
  const inside = [...String(name).matchAll(/[([]([^)\]]+)[)\]]/g)].map(found => found[1]);

  const named = [before, ...inside]
    .flatMap(text => text.split(/[/,&+]| and /))
    .map(countryOf)
    .filter(Boolean);

  return !mine || !named.length || named.includes(mine);
}

/** The kind the card is on when the setup names none: the one that reads like a holiday, else the first there is a
 *  balance of. */
export function usualKind(kinds) {
  const held = kinds.filter(kind => kind.balance != null);

  return (
    held.find(kind => /vacation|holiday|annual|f[ée]rias|\bpto\b|paid time/i.test(kind.name)) ||
    held.find(kind => kind.ask) ||
    held[0] ||
    null
  );
}

// ---- the session --------------------------------------------------------------------------------------------------------

const stampOf = stat => `${stat.mtimeMs}-${stat.ino}-${stat.size}`;

/** The company and the cookies as the file has them now, read again when it changed. Another file is another session, and
 *  whose is not known yet: nothing read with the one before is theirs. */
function readSession() {
  let stamp;
  let text = null;

  try {
    stamp = stampOf(statSync(BAMBOO_FILE));
    if (stamp !== bamboo.fileAt) text = readFileSync(BAMBOO_FILE, 'utf8').trim();
  } catch (error) {
    const why = error.code === 'ENOENT' ? null : error.message;

    if (why && why !== bamboo.unread) console.error('[peixairada] bamboo: the session not read —', why);
    if (bamboo.fileAt) bamboo.pasted++;
    Object.assign(bamboo, { company: null, jar: null, fileAt: '', unread: why });
    return false;
  }

  if (text !== null) {
    const [, name, rest] = /^([^\s=;]+)\s+(\S[^]*)$/.exec(text) || [null, null, text];
    const { checked } = bamboo; // the year's reminder was said to whoever sits here

    bamboo.pasted++;
    Object.assign(bamboo, fresh(), { checked, fileAt: stamp, jar: cookiesIn(rest), company: companyOf(name) });

    Object.assign(bamboo, {
      unread: null,
      error: null,
      failed: false,
      tried: false,
      lookedAt: 0,
      waitTill: 0,
      since: {},
    });
  }

  return !!(bamboo.jar && bamboo.company);
}

const refused = () => !!bamboo.fileAt && bamboo.refusedAt === bamboo.fileAt;

/** A session that was not refused: there is something to ask — on the bar or not, as your desks follow your days off. */
const live = () => readSession() && !refused();

function writeOwn(file, text) {
  privateDir(dirname(file));
  writeFileSync(`${file}.tmp`, text, { mode: 0o600 });
  renameSync(`${file}.tmp`, file);
}

/** The cookies BambooHR set with an answer to you, kept. */
function renew(response, asked) {
  const jar = cookiesAfter(bamboo.jar, response.headers.getSetCookie(), `${bamboo.company}.bamboohr.com`, asked);

  if (cookieLine(jar) === cookieLine(bamboo.jar)) return;
  bamboo.jar = jar;

  try {
    writeOwn(BAMBOO_FILE, `${bamboo.company} ${cookieLine(jar)}`);
    bamboo.fileAt = stampOf(statSync(BAMBOO_FILE));
  } catch (error) {
    console.error('[peixairada] bamboo: the renewed session not kept —', error.message);
  }
}

let line = Promise.resolve();

/** After whatever is under way with BambooHR, and before anything else: what `work` reads and does is one session's. */
function inLine(work) {
  const mine = line.then(() => {
    readSession();
    bamboo.working = bamboo.pasted;
    return work();
  });

  line = mine.then(
    () => {},
    () => {}, // whoever asked for it is told
  );

  return mine;
}

/** The session what is under way began with is there no more. */
const moved = () => !readSession() || bamboo.pasted !== bamboo.working;

/** One call, as you, from inside `inLine`. Throws `refused` when you are signed out (a 401, or sent to the sign-in page),
 *  and with `status` on anything else that is no 2xx; `unanswered` when nothing came back to this session: whether
 *  BambooHR did it is not known. A write it did may answer nothing (null).
 *  @param {string} path @param {{ method?: string, body?: unknown }} [ask] */
async function bambooAsk(path, { method = 'GET', body } = {}) {
  const another = () => Object.assign(new Error('the BambooHR session changed meanwhile'), { quiet: true });

  if (moved()) throw another();
  if (refused()) throw Object.assign(new Error('not connected to BambooHR'), { quiet: true });

  if (Date.now() < bamboo.waitTill) {
    const left = Math.ceil((bamboo.waitTill - Date.now()) / 60_000);

    throw Object.assign(new Error(`BambooHR asked the board to wait ${left} min`), { status: 429 });
  }

  const asked = `${API_PATH}${path.split('?')[0]}`;
  let response;
  let text;

  try {
    response = await fetch(`${API_OF(bamboo.company)}${API_PATH}${path}`, {
      method,
      redirect: 'manual', // the session goes to your company's address alone
      signal: AbortSignal.timeout(WAIT_MS),
      headers: {
        cookie: cookiesFor(bamboo.jar, asked),
        accept: 'application/json',
        ...(body !== undefined && { 'content-type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });

    text = await response.text();
  } catch (error) {
    throw Object.assign(new Error(`BambooHR did not answer (${error.cause?.code || error.name})`, { cause: error }), {
      unanswered: true,
    });
  }

  if (moved()) throw Object.assign(another(), { unanswered: true });
  let data = null;

  try {
    data = JSON.parse(text);
  } catch {
    // an error's empty or HTML body: its status and header say it
  }

  if (response.ok && (data !== null || (method !== 'GET' && !text.trim()))) {
    renew(response, asked);
    return data;
  }

  const away = response.status >= 300 && response.status < 400;

  if (response.status === 401 || (away && /login|sign-?in|sso|saml/i.test(response.headers.get('location') || ''))) {
    bamboo.refusedAt = bamboo.fileAt;
    throw Object.assign(new Error('BambooHR signed the board out'), { refused: true, quiet: true, status: 401 });
  }

  if (response.status === 429 || response.status === 503) {
    const wait = Number(response.headers.get('retry-after')) || 60;

    bamboo.waitTill = Date.now() + Math.min(wait, 6 * 3600) * 1000;
  }

  const said = response.headers.get('x-bamboohr-error-message') || data?.detail || data?.title || data?.error?.message;

  throw Object.assign(
    new Error(
      typeof said === 'string' && said
        ? said.slice(0, 300)
        : response.ok
          ? 'BambooHR’s answer was not read'
          : `BambooHR answered ${response.status}`,
    ),
    { status: response.status },
  );
}

// ---- the look -------------------------------------------------------------------------------------------------------

const yearOf = date => date.slice(0, 4);
const plusDays = (date, days) => dayKey(new Date(`${date}T12:00:00`).getTime() + days * 86_400_000);

/** A list BambooHR answers with; anything else in its place was not read, which is not the same as none. */
function listOf(data) {
  if (!Array.isArray(data)) throw new Error('BambooHR’s answer was not read');
  return data;
}

const balancesAt = async end =>
  listOf(await bambooAsk(`/employees/${bamboo.me.id}/time_off/calculator?end=${end}`)).map(row => ({
    id: String(row.timeOffType),
    name: String(row.name || '').trim(),
    units: row.units === 'hours' ? 'hours' : 'days',
    policy: row.policyType || null,
    balance: Number(row.balance),
    used: Number(row.usedYearToDate),
  }));

/** A part of the look that may be refused without ending it: your balance, who is out. Its reason is kept, its last
 *  answer too, unless you are not allowed to have it. */
async function part(name, work, clear) {
  try {
    await work();
    delete bamboo.why[name];
    delete bamboo.since[name];
  } catch (error) {
    if (error.refused || error.quiet) throw error;
    bamboo.since[name] ||= Date.now();
    const no = error.status === 403 || error.status === 404;

    bamboo.why[name] = no ? 'no' : 'failed';
    if (no) clear();
    else console.error(`[peixairada] bamboo: ${name} —`, error.message);
  }
}

async function kindsLook() {
  const types = await bambooAsk('/meta/time_off/types?mode=request');

  if (types.defaultHours?.length) {
    const names = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

    const hours = names.map(
      name => Number(types.defaultHours.find(day => String(day.name).startsWith(name.slice(0, 3)))?.amount) || 0,
    );

    if (hours.some(Boolean)) bamboo.hours = hours;
  }

  const asked = listOf(types.timeOffTypes).map(type => ({
    id: String(type.id),
    name: String(type.name || '').trim(),
    units: type.units === 'hours' ? 'hours' : 'days',
    ask: true,
  }));

  // the balances' own facts stay till they are asked again, right after
  const held = new Map(bamboo.kinds.map(kind => [kind.id, kind]));

  bamboo.kinds = [
    ...asked.map(kind => ({ policy: null, balance: null, used: null, next: null, ...held.get(kind.id), ...kind })),
    ...bamboo.kinds
      .filter(kind => kind.balance != null && !asked.some(entry => entry.id === kind.id))
      .map(kind => ({ ...kind, ask: false })),
  ];
}

async function requestsLook(today) {
  const asked = Date.now();
  const path = `/time_off/requests?action=myRequests&start=${yearOf(today)}-01-01&end=${Number(yearOf(today)) + 1}-12-31`;
  const rows = listOf(await bambooAsk(path));

  // another employee's: the session is someone else's by now, whoever it was when this look began — asked again who
  if (rows.some(row => row?.employeeId != null && String(row.employeeId) !== bamboo.me.id)) {
    Object.assign(bamboo, { sworn: null, freshAt: 0 });
    throw new Error('BambooHR listed another employee’s requests: none are taken');
  }

  // one request not read, and a day off may be missing: the last ones read are kept
  if (!rows.every(row => requestRead(row, today))) throw new Error('BambooHR’s answer was not read');

  // a request never leaves BambooHR's list, it changes status: none where there were some is a list not allowed
  if (!rows.length && bamboo.requests.some(request => yearOf(request.end) >= yearOf(today))) {
    throw new Error('BambooHR listed none of your requests: the last ones are kept');
  }

  bamboo.requests = rows
    .map(row => requestOf(row, bamboo.hours))
    .filter(request => request.status !== 'superseded')
    .sort((left, right) => left.start.localeCompare(right.start));

  bamboo.at = Date.now();
  bamboo.freshAt = asked;
  bamboo.sworn = whose();
}

async function balanceLook(today) {
  const now = await balancesAt(today);
  const next = await balancesAt(`${Number(yearOf(today)) + 1}-01-01`);
  const known = new Map(bamboo.kinds.map(kind => [kind.id, kind]));

  bamboo.kinds = [
    ...now.map(row => ({
      ...row,
      ask: !!known.get(row.id)?.ask,
      next: next.find(entry => entry.id === row.id)?.balance ?? null,
    })),
    ...bamboo.kinds
      .filter(kind => !now.some(row => row.id === kind.id) && kind.ask)
      .map(kind => ({ ...kind, balance: null, used: null, next: null })),
  ];

  bamboo.balanceAt = Date.now();

  // does the balance take the days booked off, once they are past? One kind is asked, the one shown, over its next
  // requests till one shows it: days built up during one can hide it
  const kind = kindShown();
  const at = rows => rows.find(row => row.id === kind.id)?.balance;

  bamboo.takes = null;

  for (const span of kind ? aheadOf(bamboo.requests, kind.id, today).spans.slice(0, 3) : []) {
    const before = await balancesAt(plusDays(span.first, -1));
    const after = await balancesAt(span.last);

    if (!takesAhead(at(before), at(after), span.amount)) continue;
    bamboo.takes = { [kind.id]: true };
    return;
  }
}

async function outLook(today) {
  const asked = Date.now();
  const last = `${Number(yearOf(today)) + 1}-12-31`; // as far as your requests are read
  const found = new Map(); // one over the seam of two calls is in both
  let till = null;

  while (!till || till < last) {
    const from = till ? plusDays(till, 1) : today;
    const end = plusDays(from, OUT_DAYS);
    const to = end < last ? end : last;

    try {
      for (const row of listOf(await bambooAsk(`/time_off/whos_out?start=${from}&end=${to}`))) {
        found.set(`${row.type} ${row.id} ${row.start}`, row);
      }
    } catch (error) {
      if (!till || error.refused || error.quiet) throw error;
      break; // further ahead than BambooHR says: the card tells which days are not checked
    }

    till = to;
  }

  bamboo.outTill = till;
  bamboo.shutAt = asked;
  const rows = [...found.values()];
  const spans = type => rows.filter(row => row.type === type && DATE_RE.test(row.start) && DATE_RE.test(row.end));

  bamboo.holidays = spans('holiday')
    .map(row => ({ start: row.start, end: row.end, name: String(row.name || 'Holiday').trim() }))
    .filter(holiday => holidayMine(holiday.name, bamboo.me.country));

  bamboo.out = spans('timeOff')
    .filter(row => String(row.employeeId) !== bamboo.me.id)
    .map(row => ({ name: String(row.name || '').trim(), start: row.start, end: row.end }));
}

/** Whose days off these are, for telling another's apart: the page's drafts and Eden's side go with them. */
const whose = () => (bamboo.company && bamboo.me ? `${bamboo.company}/${bamboo.me.id}` : null);

/** The look itself, from inside `inLine`. One call after another: each may answer with the cookies the next is to carry. */
async function lookNow({ only = false } = {}) {
  if (!live()) return;
  const owner = awayWho();
  const was = JSON.stringify(daysOff(bamboo.requests));
  const shut = JSON.stringify(bamboo.holidays);
  const missed = bamboo.since.look;

  try {
    const today = dayKey(Date.now());

    if (!only || !awayWho()) {
      const me = await bambooAsk('/employees/0?fields=firstName,country');

      if (!/^\d+$/.test(String(me.id || ''))) throw new Error('this account belongs to no employee');

      if (bamboo.me && bamboo.me.id !== String(me.id)) {
        Object.assign(bamboo, fresh()); // someone else's session now
        bamboo.working = ++bamboo.pasted; // and another sign-in for whatever waits, if not for this look
      }

      bamboo.me = {
        id: String(me.id),
        name: String(me.firstName || '').trim(),
        country: String(me.country || '').trim(),
      };

      autoAway(whose());
    }

    if (!only) {
      await part('kinds', kindsLook, () => {
        bamboo.kinds = bamboo.kinds.map(kind => ({ ...kind, ask: false }));
      });
    }

    await requestsLook(today);

    if (!only) {
      await part(
        'balance',
        () => balanceLook(today),
        () => {
          bamboo.kinds = bamboo.kinds.map(kind => ({ ...kind, balance: null, used: null, next: null }));
        },
      );

      await part(
        'out',
        () => outLook(today),
        () => Object.assign(bamboo, { out: [], outTill: null }), // the holidays known stay: they are no less true
      );
    }

    Object.assign(bamboo, { error: null, failed: false });
    delete bamboo.since.look;
    tellNew(today);
  } catch (error) {
    if (moved()) return; // another session, or none: what this one had to say is nobody's
    bamboo.failed = true;
    bamboo.error = error.refused || error.quiet ? null : error.message;
    bamboo.since.look ||= Date.now();
    if (!error.quiet) console.error('[peixairada] bamboo:', error.message);
  }

  bamboo.tried = true;
  if (!only) bamboo.lookedAt = Date.now();
  if (bamboo.failed) bamboo.failedAt = Date.now();
  keepLook();
  const changed = was !== JSON.stringify(daysOff(bamboo.requests)) || shut !== JSON.stringify(bamboo.holidays);

  // Book for me looks again: a day may want a desk, or want none — or one waited for BambooHR to answer
  if (changed || (missed && !bamboo.failed) || owner !== awayWho()) autoAgain();
  edenSay(); // another's days off, the same days or not: its presses say whose, and whether desks are let go
}

/** All of it, or your requests alone (`only`): the ones Eden's side waits for. One asked for while another is on its way
 *  is that one. */
export function bambooLook(how = {}) {
  if (bamboo.busy) return bamboo.busy;
  if (!live()) return Promise.resolve();

  bamboo.busy = inLine(() => lookNow(how)).finally(() => {
    bamboo.busy = null;
    bambooSay();
  });

  bambooSay(); // asking…
  return bamboo.busy;
}

// ---- what is kept ---------------------------------------------------------------------------------------------------

function keepLook() {
  if (!bamboo.fileAt) return;
  const kept = { stamp: bamboo.fileAt, refusedAt: bamboo.refusedAt }; // whose session it was read with

  for (const name of Object.keys(fresh())) kept[name] = bamboo[name];

  try {
    writeOwn(LOOK_FILE, JSON.stringify(kept));
  } catch (error) {
    console.error('[peixairada] bamboo: the last look not kept —', error.message);
  }
}

/** The last look back at boot, before Eden's Book for me first runs: a day off is known at once. */
export function bambooRestore() {
  if (!readSession()) return;

  try {
    const kept = JSON.parse(readFileSync(LOOK_FILE, 'utf8'));

    if (kept.stamp !== bamboo.fileAt) return; // another session since: whose is not known
    const base = fresh();

    for (const name of Object.keys(base)) {
      const value = kept[name];

      const same =
        base[name] === null ||
        (typeof value === typeof base[name] && Array.isArray(value) === Array.isArray(base[name]));

      if (value != null && same) bamboo[name] = value;
    }

    bamboo.refusedAt = String(kept.refusedAt || '');
    if (bamboo.me) autoAway(whose()); // what Eden's side keeps may be another's, had it not been written down
  } catch {
    // none kept, or not readable: asked again in a moment
  }
}

// ---- what Eden's side asks ------------------------------------------------------------------------------------------

const approvedOn = date => daysOff(bamboo.requests)[date]?.approved || 0;
const shutOn = date => bamboo.holidays.some(holiday => holiday.start <= date && date <= holiday.end);

/** What a day is by BambooHR's word, whatever the setup makes of it: `leave`, all of it off and approved, `holiday`, or
 *  null. */
export const awayFact = date =>
  !readSession() ? null : wholeDay(approvedOn(date)) ? 'leave' : shutOn(date) ? 'holiday' : null;

/** Why a day wants no desk, the setup having its say: `leave`, `holiday`, or null. */
export function awayOn(date) {
  const cfg = setup.bamboo || {};

  if (!readSession()) return null;
  if (cfg.skip !== false && wholeDay(approvedOn(date))) return 'leave';
  return cfg.holidays !== false && shutOn(date) ? 'holiday' : null;
}

/** A day off to the last hour, and yours by the number on the requests: nothing is let go unasked on less, whatever counts
 *  as a day elsewhere. */
export const awayAll = date =>
  awayOn(date) === 'leave' &&
  (daysOff(bamboo.requests.filter(request => request.by === bamboo.me?.id))[date]?.approved || 0) >= 1 &&
  !bamboo.giving?.[date];

/** Whose days off these are, company/employee, by BambooHR's word since the board started: null before it, and when the
 *  session is someone else's by now. The last days known do for a booking (`awayOn`), not for a desk let go unasked. */
export const awayWho = () => (bamboo.sworn && bamboo.sworn === whose() ? bamboo.sworn : null);

/** Which sign-in your days off are read with: another number, another file or another employee in it. */
export const awayMark = () => (readSession(), bamboo.pasted);

/** Your days off are known, or there are none to know: before the first look since a start with none kept, they are not. */
export const awayKnown = () => !live() || bamboo.at > 0 || bamboo.tried;

/** BambooHR has said which days are off: one that is not is a working day, rather than one nobody asked about. */
export const awayTold = () => readSession() && bamboo.at > 0;

const lost = name => bamboo.since[name] > 0 && Date.now() - bamboo.since[name] > SETTLED_MS;

/** The holidays are known well enough, or never will be: not yours to see, not wanted, not read for hours. */
const shutKnown = () =>
  setup.bamboo?.holidays === false ||
  bamboo.why.out === 'no' ||
  Date.now() - bamboo.shutAt <= SETTLED_MS ||
  lost('out') ||
  lost('look');

/** Read not long ago — or not to be had: none connected, signed out, or not answering for hours, when the last ones known
 *  do. What the board tells you about a day waits for this. */
export const awaySettled = () =>
  !live() || ((Date.now() - bamboo.freshAt <= SETTLED_MS || lost('look')) && shutKnown());

/** Your requests read in the last FRESH_MS, asked again if not: true when they are — or when there is no BambooHR. The
 *  only thing a desk is let go unasked on. */
export async function awayFresh() {
  if (!readSession()) return true;
  const from = Date.now() - FRESH_MS;

  // a look, or a request being made or cancelled, and what waits behind it: what comes of them is in
  for (let last = null; last !== line;) {
    last = line;
    await last;
  }

  const again = !bamboo.failed || Date.now() - bamboo.failedAt > AGAIN_MS;

  if (bamboo.freshAt < from && again) await bambooLook({ only: true });
  return bamboo.freshAt >= from;
}

/** May a desk be booked unasked on what is known? Just read, yes. Not answering, it waits for the next pass; signed out or
 *  silent for hours, the last days known do: a desk too many can be let go, one not booked is gone. */
export async function awayRead() {
  const fresh = await awayFresh();

  return !live() || ((fresh || lost('look')) && shutKnown());
}

// ---- what it tells you ----------------------------------------------------------------------------------------------

const shortDate = date => new Date(`${date}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

/** 21–23 Dec, 28 Dec – 2 Jan, 8 Jan. */
export function spanWords(start, end) {
  if (start === end) return shortDate(start);
  return start.slice(0, 7) === end.slice(0, 7)
    ? `${Number(start.slice(8))}–${shortDate(end)}`
    : `${shortDate(start)} – ${shortDate(end)}`;
}

/** A notification: no kind of leave, no colleague and no comment in it — it may show on a locked screen. */
function tell(title, snippet) {
  const evt = {
    kind: 'bamboo',
    sessionId: null,
    heading: 'Time off',
    title,
    snippet,
    ts: new Date().toISOString(),
    quiet: !notificationsOn,
  };

  broadcast('alert', evt);
  if (notificationsOn) nativeNotify(evt.heading, evt.title, evt.snippet);
}

const desksOn = request =>
  eden.days.filter(day => day.mine && day.date in request.days && wholeDay(request.days[day.date])).length;

/** Each request whose status moved since the last look, said once; on the first look nothing is new. */
function tellNew(today) {
  const before = bamboo.seen;

  bamboo.seen = Object.fromEntries(bamboo.requests.map(request => [request.id, request.status]));
  if (!before || setup.bamboo?.alerts === false) return;

  for (const request of bamboo.requests) {
    const was = before[request.id];

    if (was === request.status || request.end < today) continue;
    const span = spanWords(request.start, request.end);
    const desks = desksOn(request);

    if (request.status === 'approved') {
      const held = setup.bamboo?.skip === false ? 0 : desks;

      tell(
        `${span} approved`,
        held && setup.bamboo?.desks !== 'go'
          ? `You have ${held === 1 ? 'a desk' : `${held} desks`} booked then.`
          : `${amountWords(request.amount, request.units)} off.`,
      );
    } else if (request.status === 'denied' && was) {
      tell(`${span} wasn’t approved`, desks ? 'Your desks haven’t changed.' : 'The card has the answer.');
    } else if (request.status === 'cancelled' && was) tell(`${span} cancelled`, 'You’re no longer off then.');
  }
}

/** The yearly day (MM-DD) a reminder is due for today: this year's, or last year's still — late December is told in January,
 *  should the board have been off. Null when neither. */
export const dueOn = (day, today) =>
  [0, 1]
    .map(back => `${Number(yearOf(today)) - back}-${day}`)
    .find(date => today >= date && today <= plusDays(date, CHECK_DAYS)) || null;

/** The setup's day to check the balance (`check`), said once that year: what carries over is yours to look up. How much is
 *  left is in it only as read today, and only when that is sure. */
function checkDue(now) {
  const day = setup.bamboo?.check;
  const today = dayKey(now);

  if (!day || new Date(now).getHours() < CHECK_HOUR) return;

  const due = dueOn(day, today);

  if (!due || bamboo.checked === due) return;
  if (bamboo.failed || !bamboo.lookedAt || dayKey(bamboo.lookedAt) !== today || dayKey(bamboo.at) !== today) return;
  bamboo.checked = due;
  keepLook();
  const kind = kindShown();
  const left = kind && kind.policy !== 'discretionary' && dayKey(bamboo.balanceAt) === today && leftOf(kind, today);

  tell(
    left && left.sure && left.left != null
      ? `${amountWords(left.left, kind.units)} left`
      : 'Time to check your days off',
    'Check what carries over, and by when.',
  );
}

const amountWords = (amount, units) => `${Math.round(amount * 100) / 100} ${amount === 1 ? units.slice(0, -1) : units}`;

// ---- what the page gets ---------------------------------------------------------------------------------------------

/** The kind the bar and the card are on: the setup's, else the usual one. */
function kindShown() {
  return (
    bamboo.kinds.find(kind => kind.id === setup.bamboo?.kind && kind.balance != null) || usualKind(bamboo.kinds) || null
  );
}

/** What is left of a kind: its balance today less the days booked ahead this year, when the balance is known not to have them
 *  yet (`takes`) — else the balance as BambooHR says it, and `sure` false. */
function leftOf(kind, today) {
  if (kind.balance == null) return { left: null, sure: false, ahead: 0, later: 0 };
  const { amount, later } = aheadOf(bamboo.requests, kind.id, today);
  const sure = !amount || !!bamboo.takes?.[kind.id];

  return { left: Math.round((kind.balance - (sure ? amount : 0)) * 100) / 100, sure, ahead: amount, later };
}

export function bambooSummary() {
  const set = readSession();
  const cfg = setup.bamboo || {};
  const today = dayKey(Date.now());

  return {
    set,
    half: !!bamboo.jar && !bamboo.company, // cookies written by hand, its company not said yet
    on: cfg.on !== false,
    refused: refused(),
    company: bamboo.company,
    who: whose(), // drafts and presses are for this one alone
    url: bamboo.company ? `https://${bamboo.company}.bamboohr.com/` : null,
    name: bamboo.me?.name || null,
    country: countryOf(bamboo.me?.country) ? bamboo.me.country : null, // whose holidays are yours
    kind: kindShown()?.id || null,
    kinds: bamboo.kinds.map(kind => ({ ...kind, ...leftOf(kind, today) })),
    hours: bamboo.hours,
    requests: bamboo.requests.filter(request => request.end >= today),
    days: daysOff(bamboo.requests),
    holidays: bamboo.holidays,
    out: cfg.out === false ? [] : bamboo.out,
    outTill: bamboo.outTill,
    balanceAt: bamboo.balanceAt,
    why: { ...bamboo.why, ...(cfg.out === false && { out: 'off' }) },
    ask: cfg.ask === true,
    desks: cfg.desks || 'ask',
    skip: cfg.skip !== false,
    check: cfg.check || null,
    error: bamboo.unread ? 'The session kept could not be read' : bamboo.error,
    failed: bamboo.failed,
    at: bamboo.at,
    busy: !!bamboo.busy,
    n: bamboo.saidN, // the page takes no answer older than what it has
  };
}

/** Every page told, when what it would draw changed. */
export function bambooSay() {
  const { n, ...summary } = bambooSummary();
  const text = JSON.stringify(summary);

  if (text === bamboo.said) return;
  bamboo.said = text;
  bamboo.saidN = Math.max(n + 1, Date.now());
  broadcast('bamboo', { ...summary, n: bamboo.saidN });
}

/** The setup moved: said again; another kind, asked again. Eden's days follow it. */
export function bambooSetupChanged(was = 'null') {
  const before = JSON.parse(was) || {};
  const now = setup.bamboo || {};

  if (before.kind !== now.kind) {
    bamboo.lookedAt = 0;
    bambooLook();
  }

  if ((now.desks === 'go') !== (before.desks === 'go')) autoClaim('go', now.desks === 'go');
  bambooSay();
  autoAgain();
  edenSay();
}

/** Every BAMBOO_TICK_MS: asked again when due, or past midnight. */
export function bambooTick(now = Date.now()) {
  if (!live()) return bambooSay();
  checkDue(now);
  const since = now - bamboo.lookedAt;
  const overnight = bamboo.lookedAt && dayKey(bamboo.lookedAt) !== dayKey(now);

  if (!bamboo.busy && now >= bamboo.waitTill && (since >= (bamboo.failed ? RETRY_MS : LOOK_MS) || overnight)) {
    bambooLook();
  } else bambooSay(); // what is left to come moves with the day
}

// ---- asking and cancelling ------------------------------------------------------------------------------------------

const cleanNote = note =>
  String(typeof note === 'string' ? note : '')
    .replace(/[\x00-\x09\x0b-\x1f\x7f‪-‮⁦-⁩]/g, ' ')
    .trim()
    .slice(0, NOTE_MAX);

/** An amount in whole hundredths, as BambooHR keeps it: 7.99 is not 8. */
const cents = amount => Math.round(Number(amount) * 100);

const askOff = res => json(res, 403, { error: 'asking from the board is off — Settings › BambooHR' });

const another = res =>
  json(res, 409, { error: 'The BambooHR session changed. Check your days again', bamboo: bambooSummary() });

/** A request for days, from inside `inLine`: real, into BambooHR's approval. Your requests are read first, so one that
 *  went through unsaid (an answer lost on the way) is met as days already asked for, never sent twice. What is sent is what
 *  the press showed (`days`), or nothing. */
async function ask(res, body) {
  const today = dayKey(Date.now());
  const { from, to, days } = body; // days: {date: how much, in the kind's unit}
  const last = `${Number(yearOf(today)) + 1}-12-31`; // as far as your requests and the holidays are read

  if (!isDate(from) || !isDate(to) || from > to || from < today || to > last || !days || typeof days !== 'object') {
    return json(res, 400, { error: 'expected {from, to, days}: from today to the end of next year' });
  }

  const kind = bamboo.kinds.find(entry => entry.id === String(body.kind) && entry.ask);

  if (!kind) return json(res, 400, { error: 'not a kind of time off you can ask for' });
  await lookNow({ only: true });
  if (moved()) return another(res);
  if (bamboo.failed) return json(res, 502, { error: bamboo.error || 'BambooHR signed the board out' });

  const { work, clash } = askDays(from, to, {
    hours: bamboo.hours,
    holidays: bamboo.holidays,
    off: daysOff(bamboo.requests),
  });

  if (clash.length) {
    const held = clash.length > 1 ? `${clash.length} of those days are` : `${shortDate(clash[0])} is`;

    return json(res, 409, { error: `${held} off or asked for already`, bamboo: bambooSummary() });
  }

  if (!work.length) return json(res, 400, { error: 'no working day in those' });
  if (work.length > ASK_MAX) return json(res, 400, { error: `${ASK_MAX} days at most in one request` });
  const half = body.half === true;

  const dailyAmounts = work.map(date => ({
    date,
    amount: Math.round((kind.units === 'hours' ? bamboo.hours[weekdayOf(date)] : 1) * (half ? 0.5 : 1) * 100) / 100,
  }));

  const shown =
    body.unit === kind.units &&
    Object.keys(days).length === work.length &&
    dailyAmounts.every(({ date, amount }) => days[date] === amount);

  if (!shown || (half && work.length > 1)) {
    return json(res, 409, {
      error: 'The working days in those changed. Check them and ask again',
      bamboo: bambooSummary(),
    });
  }

  const had = new Set(bamboo.requests.map(request => request.id));

  const sent = {
    employeeId: Number(bamboo.me.id),
    categoryId: Number(kind.id),
    startDate: work[0],
    endDate: work.at(-1),
    dailyAmounts,
    ...(cleanNote(body.note) && { employeeNote: cleanNote(body.note) }),
  };

  if (setup.bamboo?.ask !== true) return askOff(res); // switched off while this waited
  let unsure = false;
  let id = null;

  try {
    id = (await bambooAsk('/time-off/requests', { method: 'POST', body: sent }))?.id ?? null;
  } catch (error) {
    if (!error.unanswered && !(error.status >= 500) && !(error.status >= 200 && error.status < 300)) throw error;
    unsure = true;
  }

  await lookNow({ only: true });

  // by its id; with none said, the very days, kind and amounts, new since: another made meanwhile is not this one
  const same = request =>
    !had.has(request.id) &&
    request.kind === kind.id &&
    ['requested', 'approved'].includes(request.status) &&
    request.units === kind.units &&
    request.by !== null &&
    request.by === bamboo.me?.id &&
    request.start === sent.startDate &&
    request.end === sent.endDate &&
    Object.keys(request.amounts).length === work.length &&
    sent.dailyAmounts.every(({ date, amount }) => cents(request.amounts[date]) === cents(amount));

  const found = moved()
    ? []
    : bamboo.requests.filter(request => (id == null ? same(request) : request.id === String(id)));

  const made = found.length === 1 ? found[0] : null; // two alike: which is this one is not known

  if (unsure && !made) {
    return json(res, 502, {
      error: 'We couldn’t confirm your request. Check again before sending another.',
      bamboo: bambooSummary(),
    });
  }

  return json(res, 200, { ...bambooSummary(), made: made?.id || null });
}

/** A request of yours cancelled, from inside `inLine`: real too — an approved one gives the days back. */
async function cancel(res, body) {
  const request = bamboo.requests.find(entry => entry.id === String(body.id));

  if (!request) return json(res, 404, { error: 'not a request of yours the board shows' });
  if (!request.canCancel) return json(res, 409, { error: 'BambooHR does not let you cancel this one' });
  if (setup.bamboo?.ask !== true) return askOff(res);
  let unsure = false;

  bamboo.giving = request.days;

  try {
    await bambooAsk(`/time-off/requests/${request.id}/cancellations`, { method: 'POST' });
    // done: no day off from here on, whether or not the list can be read again — and your own doing is no news
    Object.assign(request, { status: 'cancelled', canCancel: false });
    if (bamboo.seen) bamboo.seen[request.id] = 'cancelled';
  } catch (error) {
    if (!error.unanswered && !(error.status >= 500) && !(error.status >= 200 && error.status < 300)) throw error;
    unsure = true;
  }

  await lookNow({ only: true });
  autoAgain(); // a desk may be wanted on those days again
  edenSay();
  const now = moved() ? null : bamboo.requests.find(entry => entry.id === request.id);

  if (unsure ? now?.status !== 'cancelled' : ['requested', 'approved'].includes(now?.status)) {
    bamboo.freshAt = 0; // in doubt: no desk is let go on it before it is read again
    return json(res, 502, { error: 'We couldn’t confirm it was cancelled. Check again.', bamboo: bambooSummary() });
  }

  return json(res, 200, bambooSummary());
}

// ---- the routes -----------------------------------------------------------------------------------------------------

/** `/api/bamboo`: GET the summary; POST {act: look | ask {kind, unit, from, to, days, half?, note?} | cancel {id}}, the last
 *  two only with the setup's `ask`, and for `who` the page shows. `/api/bamboo/session`: PUT {company, cookie?}, write-only, the one held kept when left out; DELETE
 *  forgets it and all that was read with it. */
export async function bambooRoute(req, res, url, path) {
  if (path === '/api/bamboo/session') {
    if (req.method === 'DELETE') {
      rmSync(BAMBOO_FILE, { force: true }); // what is under way ends at its next call; what it had is forgotten after it

      await inLine(() => {
        Object.assign(bamboo, fresh(), {
          error: null,
          failed: false,
          refusedAt: '',
          waitTill: 0,
          tried: false,
          since: {},
        });

        rmSync(BAMBOO_FILE, { force: true }); // one pasted just before had still been waiting its turn
        rmSync(LOOK_FILE, { force: true });
      });

      bambooSay();
      autoAgain();
      edenSay();
      return json(res, 200, bambooSummary());
    }

    if (req.method !== 'PUT') return json(res, 405, { error: 'PUT or DELETE' });
    const body = await jsonBody(req);
    const company = companyOf(body.company);

    if (!company) return json(res, 400, { error: 'Your company’s address: what comes before .bamboohr.com' });

    const status = await inLine(async () => {
      const jar =
        typeof body.cookie === 'string' && body.cookie.trim()
          ? cookiesIn(body.cookie)
          : bamboo.company
            ? null
            : bamboo.jar;

      if (!jar) return 400;
      writeOwn(BAMBOO_FILE, `${company} ${cookieLine(jar)}`);
      readSession(); // nothing of the one before stays
      bamboo.working = bamboo.pasted;
      await lookNow();
      return refused() ? 401 : 200;
    });

    if (status === 400) return json(res, 400, { error: 'That is not a Cookie line: copy the whole of its value' });
    bambooSay();
    return json(res, status, {
      ...bambooSummary(),
      ...(status === 401 && { error: 'BambooHR did not take this session' }),
    });
  }

  if (path !== '/api/bamboo') return json(res, 404, { error: 'no such route' });
  if (req.method === 'GET') return json(res, 200, bambooSummary());
  if (req.method !== 'POST') return json(res, 405, { error: 'GET or POST' });
  const body = await jsonBody(req);

  if (!live()) return json(res, 409, { error: 'not connected to BambooHR — Settings › BambooHR' });

  if (body.act === 'look') {
    await bamboo.busy;
    await bambooLook();
    return json(res, 200, bambooSummary());
  }

  if (!['ask', 'cancel'].includes(body.act)) return json(res, 400, { error: 'expected {act: look | ask | cancel}' });

  if (setup.bamboo?.ask !== true) return askOff(res);
  if (bamboo.acting) return json(res, 409, { error: 'the last one is still being sent' });
  bamboo.acting = true;

  try {
    return await inLine(async () => {
      if (!bamboo.me) await lookNow();
      if (!whose() || body.who !== whose()) return another(res);
      return body.act === 'ask' ? ask(res, body) : cancel(res, body);
    });
  } catch (error) {
    return json(
      res,
      error.refused ? 401 : error.status === 429 ? 429 : error.status >= 400 && error.status < 500 ? 409 : 502,
      {
        error: error.message,
        bamboo: bambooSummary(),
      },
    );
  } finally {
    bamboo.acting = false;
    bamboo.giving = null;
    keepLook(); // a refusal met on the way holds past a restart too
    bambooSay();
  }
}
