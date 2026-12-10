import { createHash } from 'node:crypto';

export const TIMEZONE = 'Europe/Bratislava';
export const ORDER = ['kozlovna', 'cool-bowling', 'tahiti', 'bluebell', 'stara-sypka'];
export const NAMES = { kozlovna: 'Kozlovňa Košice', 'cool-bowling': 'Cool Bowling', tahiti: 'Tahiti Restaurant', bluebell: 'Piváreň BlueBell', 'stara-sypka': 'Stará Sýpka' };
export const BLUEBELL_SOURCE_URL = 'https://www.facebook.com/pivarenbluebell/';
export const unavailableBluebell = () => ({ id: 'bluebell', unavailable: true, source: { url: BLUEBELL_SOURCE_URL }, soups: [], mains: [], desserts: [], notes: [] });
export const fold = s => String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
export const normalized = s => fold(s).replace(/[^a-z0-9]+/g, '');
export const sha256 = s => createHash('sha256').update(s).digest('hex');
export function localDate(now = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now).map(x => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}
export function dateISO(day, month, year) {
  const iso = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const d = new Date(`${iso}T12:00:00Z`);
  return Number.isFinite(+d) && d.toISOString().slice(0, 10) === iso ? iso : null;
}
export function validISO(iso) { return typeof iso === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(iso) && dateISO(iso.slice(8), iso.slice(5, 7), iso.slice(0, 4)) === iso; }
export const displayDate = iso => iso.split('-').reverse().join('.');
export const weekday = iso => new Date(`${iso}T12:00:00Z`).getUTCDay();
export function dateRanges(text) {
  // Dates must come from ONE menu image/document, never search queries or capture metadata.
  const ranges = [];
  const re = /(?<!\d)(\d{1,2})\s*\.\s*(\d{1,2})\s*\.\s*(\d{4})\s*(?:do|až|az|[-–—])\s*(\d{1,2})\s*\.\s*(\d{1,2})\s*\.\s*(\d{4})(?!\d)/gi;
  for (const m of String(text).matchAll(re)) {
    const from = dateISO(m[1], m[2], m[3]), to = dateISO(m[4], m[5], m[6]);
    if (from && to && from <= to) ranges.push({ from, to, text: m[0] });
  }
  return [...new Map(ranges.map(r => [`${r.from}/${r.to}`, r])).values()];
}
export function explicitDates(text) {
  return [...String(text).matchAll(/(?<!\d)(\d{1,2})\s*\.\s*(\d{1,2})\s*\.\s*(\d{4})(?!\d)/g)].map(m => dateISO(m[1], m[2], m[3])).filter(Boolean);
}
// Official HTML menus also publish 07.09.26 and 07.09-11.09.2026.
// Keep the image parser strict: BlueBell still requires both printed full years.
export function serviceDates(text, referenceDate) {
  const century = Math.floor(Number(referenceDate.slice(0, 4)) / 100) * 100;
  return [...String(text).matchAll(/(?<!\d)(\d{1,2})\s*\.\s*(\d{1,2})\s*\.\s*(\d{4}|\d{2})(?!\d)/g)]
    .map(m => dateISO(m[1], m[2], m[3].length === 2 ? century + Number(m[3]) : m[3])).filter(Boolean);
}
export function weeklyDateRanges(text) {
  const ranges = dateRanges(text);
  for (const m of String(text).matchAll(/(?<![\d.])(\d{1,2})\s*\.\s*(\d{1,2})\s*\.?\s*(?:do|až|az|[-–—])\s*(\d{1,2})\s*\.\s*(\d{1,2})\s*\.\s*(\d{4})(?!\d)/gi)) {
    // A shared printed year is valid only within that calendar year.
    const from = dateISO(m[1], m[2], m[5]), to = dateISO(m[3], m[4], m[5]);
    if (from && to && from <= to) ranges.push({ from, to, text: m[0] });
  }
  return [...new Map(ranges.map(r => [`${r.from}/${r.to}`, r])).values()];
}
// A full printed Mon–Fri timetable is reusable; the email still selects one dated day.
export function serviceHeadingLines(text) {
  // Some official HTML joins a promotion and Monday's dated heading in one DOM line.
  // Split only an explicit date + weekday + colon; never infer or rewrite a date.
  return String(text).split(/\r?\n/).flatMap(line=>line.split(/(?=(?<!\d)\d{1,2}\.\s*\d{1,2}\.\s*(?:\d{4}|\d{2})\s+(?:PONDELOK|UTOROK|STREDA|ŠTVRTOK|STVRTOK|PIATOK|SOBOTA|NEDEĽA|NEDELA)\s*:)/iu)).map(s=>s.trim()).filter(Boolean);
}
export function weeklyTimetable(text, date) {
  const names = ['pondelok', 'utorok', 'streda', 'stvrtok', 'piatok'];
  const headings = serviceHeadingLines(text).filter(s => /^\d{1,2}\.\s*\d{1,2}\.\s*\d{2,4}\s+(pondelok|utorok|streda|stvrtok|piatok)\b/.test(fold(s)));
  if (headings.length !== 5) return null;
  const dates = headings.map(s => serviceDates(s, date));
  if (dates.some(ds => ds.length !== 1)) return null;
  const days = dates.map(ds => ds[0]);
  if (days.some((d, i) => weekday(d) !== i + 1 || !new RegExp(`\\b${names[i]}\\b`).test(fold(headings[i])) || +new Date(d) !== +new Date(days[0]) + i * 86400000)) return null;
  return days.includes(date) ? { from: days[0], to: days[4] } : null;
}
export function moneyCents(value) {
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value <= 0 || Math.abs(value * 100 - Math.round(value * 100)) > 1e-7) throw Error('Invalid published price');
    return Math.round(value * 100);
  }
  const match = String(value).trim().match(/^(\d{1,3})[,.](\d{2})\s*(?:€|eur)?$/i);
  if (!match || +match[1] * 100 + +match[2] <= 0) throw Error('Missing/invalid published price');
  return +match[1] * 100 + +match[2];
}
export const discountedCents = cents => Math.floor((cents * 85 + 50) / 100);
export const euro = cents => `${Math.floor(cents / 100)},${String(cents % 100).padStart(2, '0')} €`;
export function officialBluebell(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && (['pivarenbluebell.sk', 'www.pivarenbluebell.sk'].includes(u.hostname) ||
      (['facebook.com', 'www.facebook.com', 'm.facebook.com'].includes(u.hostname) && /^\/pivarenbluebell(?:\/|$)/i.test(u.pathname)));
  } catch { return false; }
}
export function bluebellIdentity(source) {
  const identity = fold(source.identityText);
  return officialBluebell(source.ownerUrl || source.url) && /blue\s*bell/.test(identity) && /pivaren|pub/.test(identity) && !/bistro|kaviaren|cafe/.test(identity);
}
// A dated, authored Facebook post can list dishes even when the flyer is unreadable.
export function bluebellPostMenu(source, date, now = new Date()) {
  if (source.kind !== 'facebook-post' || source.ownerUrl !== BLUEBELL_SOURCE_URL ||
      !/^https:\/\/www\.facebook\.com\/pivarenbluebell\/(?:posts\/[a-zA-Z0-9]+\/?)?$/.test(source.url) ||
      !bluebellIdentity(source)) throw Error('bluebell: unconfirmed Facebook post');
  const captured = new Date(source.capturedAt);
  if (!Number.isFinite(+captured) || +captured > +now + 300000 || localDate(captured) > date)
    throw Error('bluebell: invalid post capture time');
  const lines = source.text.normalize('NFC').split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  if (!/^pivaren bluebell(?:$| je na mieste pivaren bluebell\.?$)/.test(fold(lines[0])))
    throw Error('bluebell: unconfirmed post author');
  const heading = lines.findIndex(line => /^tyzdnova obedova ponuka\b/.test(fold(line)));
  const ranges = dateRanges(lines[heading]);
  if (ranges.length !== 1 || dateRanges(source.text).length !== 1) throw Error('bluebell: ambiguous post dates');
  const [{from, to}] = ranges;
  if (from > date || to < date || (+new Date(to) - +new Date(from)) > 6 * 86400000)
    throw Error('bluebell: post outside service week');
  const end = lines.findIndex((line, i) => i > heading && /^kazdy den od\b/.test(fold(line)));
  const rows = lines.slice(heading + 1, end);
  const categories = { 'biznis menu': 'biznis', 'tradicne menu': 'tradicne', 'veggie menu': 'veggie',
    'special menu 1': 'special-1', 'special menu 2': 'special-2' };
  const mains = [];
  for (let i = 0; i < rows.length; i += 2) {
    const label = fold(rows[i]), name = rows[i + 1];
    const category = Object.hasOwn(categories, label) && categories[label];
    if (!category || !name || name.length < 6 || mains.some(m => m.category === category))
      throw Error('bluebell: unreadable post menu');
    mains.push({category, name});
  }
  if (end < 0 || !mains.length) throw Error('bluebell: incomplete post');
  return {id: 'bluebell', name: NAMES.bluebell, source, postOnly: true, validFrom: from, validTo: to,
    soups: [], mains, desserts: [], notes: []};
}

export function validateSource(source, date, id, now = new Date()) {
  if (!source || !source.url || !source.text?.trim() || !source.dateText?.trim()) throw Error(`${id}: missing source evidence`);
  const u = new URL(source.url);
  if (u.protocol !== 'https:' || u.username || u.password) throw Error(`${id}: invalid source URL`);
  if (!source.text.includes(source.dateText)) throw Error(`${id}: date must be in the same menu document`);
  const captured = new Date(source.capturedAt);
  if (!Number.isFinite(+captured) || +captured > +now + 5 * 60_000) throw Error(`${id}: invalid capture time`);
  const weekly = id === 'bluebell' || (id === 'tahiti' && ['weekly', 'weekly-shared'].includes(source.scope)) || (id === 'cool-bowling' && weeklyTimetable(source.text, date));
  if (localDate(captured) > date || (!weekly && localDate(captured) !== date)) throw Error(`${id}: stale capture; refresh source`);
  if (id === 'bluebell') {
    if (!bluebellIdentity(source)) throw Error('bluebell: unconfirmed pub identity');
    if (!['image-ocr', 'verified-image'].includes(source.kind) || !/^[a-f0-9]{64}$/.test(source.imageSha256 || '')) throw Error('bluebell: missing image provenance');
    const ranges = dateRanges(source.text);
    if (ranges.length !== 1 || ranges[0].from > date || ranges[0].to < date || (new Date(ranges[0].to) - new Date(ranges[0].from)) / 86400000 > 6) throw Error('bluebell: image is expired, future, ambiguous or undated');
    if (source.validFrom !== ranges[0].from || source.validTo !== ranges[0].to) throw Error('bluebell: do not relabel source dates');
    if (source.kind === 'verified-image' && source.verification !== 'visual-transcription') throw Error('bluebell: unreviewed image');
  } else {
    const permitted = { kozlovna: ['kozlovnakosice.sk'], 'cool-bowling': ['www.coolbowling.sk', 'coolbowling.sk'], tahiti: ['www.tahitirestaurant.sk', 'tahitirestaurant.sk', 'menu.andiamogroup.eu'], 'stara-sypka': ['www.starasypka.sk', 'starasypka.sk'] };
    if (!permitted[id]?.includes(u.hostname)) throw Error(`${id}: unrecognized restaurant source`);
    if (!source.sectionText?.trim() || !normalized(source.text).includes(normalized(source.sectionText))) throw Error(`${id}: missing isolated menu section`);
    const ranges = weeklyDateRanges(source.dateText);
    const dayNames = ['nedela', 'pondelok', 'utorok', 'streda', 'stvrtok', 'piatok', 'sobota'];
    if (['weekly', 'weekly-shared'].includes(source.scope) && id === 'tahiti') {
      if (ranges.length !== 1 || ranges[0].from > date || ranges[0].to < date || (new Date(ranges[0].to) - new Date(ranges[0].from)) / 86400000 > 6 || source.serviceDate !== date) throw Error(`${id}: wrong weekly/day section`);
      const headings = dayNames.filter(d => new RegExp(`\\b${d}\\b`).test(fold(source.sectionText)));
      if (source.scope === 'weekly-shared') {
        if (!/tyzdenne\s+menu/.test(fold(source.dateText)) || !source.sectionText.includes(source.dateText) || headings.length) throw Error(`${id}: shared weekly menu not confirmed`);
        const body = source.sectionText.replace(source.dateText, '');
        if (serviceDates(body, date).length || weeklyDateRanges(body).length) throw Error(`${id}: mixed dates in weekly menu`);
      } else {
        if (!source.dayText || !source.sectionText.includes(source.dayText) || !(serviceDates(source.dayText, date).includes(date) || fold(source.dayText).trim() === dayNames[weekday(date)])) throw Error(`${id}: weekday heading not confirmed`);
        if (headings.some(d => d !== dayNames[weekday(date)])) throw Error(`${id}: mixed weekdays`);
        if (serviceDates(source.sectionText, date).some(d => d !== date)) throw Error(`${id}: mixed dates in daily section`);
      }
    } else {
      if (serviceDates(source.sectionText, date).some(d => d !== date)) throw Error(`${id}: mixed dates in daily section`);
      if (!serviceDates(source.dateText, date).includes(date) || source.serviceDate !== date || !source.sectionText.includes(source.dateText)) throw Error(`${id}: today's section not confirmed`);
    }
  }
}
export function validateMenu(data, { date = localDate(), now = new Date() } = {}) {
  if (!validISO(date) || data.date !== date) throw Error('Wrong email date');
  if ([0, 6].includes(weekday(date))) throw Error('Weekend: no lunch email');
  const restaurants = data.restaurants;
  if (!Array.isArray(restaurants) || new Set(restaurants.map(r => r.id)).size !== restaurants.length || restaurants.some(r => !ORDER.includes(r.id))) throw Error('Duplicate/unknown restaurants');
  const normalizedRestaurants = ORDER.map(id => {
    if (id === 'stara-sypka' && weekday(date) === 1) return { id, name: NAMES[id], closed: true, soups: [], mains: [] };
    const r = restaurants.find(r => r.id === id);
    if (r?.postOnly === true) {
      if (id !== 'bluebell' || r.closed || r.unavailable || r.linkOnly || r.reviewedComplete || r.needsVisualReview)
        throw Error('Invalid BlueBell post fallback');
      const post = bluebellPostMenu(r.source, date, now);
      if (JSON.stringify(r.mains) !== JSON.stringify(post.mains) ||
          [r.soups, r.desserts, r.notes].some(rows => !Array.isArray(rows) || rows.length))
        throw Error('bluebell: dishes differ from the published post');
      return post;
    }
    if (r?.linkOnly === true) {
      if(id!=='stara-sypka'||Object.keys(r).some(k=>!['id','linkOnly','source','soups','mains','desserts','notes'].includes(k))||
          ![r.soups,r.mains,r.desserts,r.notes].every(Array.isArray)||[r.soups,r.mains,r.desserts,r.notes].some(xs=>xs.length)||
          Object.keys(r.source||{}).length!==1||!/^https:\/\/(?:www\.)?starasypka\.sk\/media\/object\/[^?#]+\.pdf$/i.test(r.source.url||''))
        throw Error('stara-sypka: invalid date-mismatch link-only fallback');
      return {id,name:NAMES[id],linkOnly:true,source:{url:r.source.url},soups:[],mains:[],desserts:[],notes:[]};
    }
    if (r?.unavailable === true) {
      if (id !== 'bluebell') throw Error(`${id}: unavailable fallback is not permitted`);
      const empty = [r.soups, r.mains, r.desserts, r.notes];
      if (r.closed === true || r.reviewedComplete === true || r.needsVisualReview === true ||
          !empty.every(Array.isArray) || empty.some(items => items.length) ||
          r.source?.url !== BLUEBELL_SOURCE_URL || Object.keys(r.source || {}).length !== 1) {
        throw Error('bluebell: invalid source-link fallback');
      }
      return { ...unavailableBluebell(), name: NAMES[id] };
    }
    if (!r || r.closed) throw Error(`${id}: required restaurant missing`);
    validateSource(r.source, date, id, now);
    if (!r.soups?.length || !r.mains?.length || r.reviewedComplete !== true) throw Error(`${id}: incomplete menu`);
    const normalizeItems = (items, isMain) => items.map(item => {
      if (!item.name?.trim() || !item.sourceText?.trim()) throw Error(`${id}: unnamed/unproven meal`);
      const evidenceText = id === 'bluebell' ? r.source.text : r.source.sectionText;
      if (!normalized(evidenceText).includes(normalized(item.sourceText)) || !normalized(item.sourceText).includes(normalized(item.name))) throw Error(`${id}: meal not found in this source`);
      for (const field of ['description', 'portion']) if (item[field] != null && (typeof item[field] !== 'string' || !item[field].trim() || !normalized(item.sourceText).includes(normalized(item[field])))) throw Error(`${id}: unproven ${field}`);
      if(id==='kozlovna'&&!isMain&&r.soups.includes(item)&&item.price===null&&item.priceNotPublished===true) {
        if(/€|\bEUR\b/i.test(item.sourceText))throw Error('kozlovna: published soup price cannot be omitted');
        return {...item,priceCents:null,finalCents:null};
      }
      const cents = moneyCents(item.price);
      const prices = [...item.sourceText.matchAll(/(?<!\d)(\d{1,3}[,.]\d{2})\s*(?:€|eur)/gi)].map(m => moneyCents(m[1]));
      if (!prices.includes(cents)) throw Error(`${id}: price not present beside meal evidence`);
      return { ...item, priceCents: cents, finalCents: id === 'tahiti' && isMain ? discountedCents(cents) : cents };
    });
    const soups = normalizeItems(r.soups, false), mains = normalizeItems(r.mains, true), desserts = normalizeItems(r.desserts || [], false);
    const notes = r.notes || [];
    if (!Array.isArray(notes) || notes.some(n => typeof n !== 'string' || !n.trim() || !r.source.text.includes(n))) throw Error(`${id}: unproven menu note`);
    if (id === 'bluebell') {
      if (r.needsVisualReview === true) throw Error('bluebell: image still needs visual review');
      const expected = ['biznis', 'tradicne', 'special-1', 'special-2'];
      if (/veggie\s+menu/i.test(r.source.text)) expected.push('veggie');
      if (mains.length !== expected.length || !expected.every(x => mains.some(i => i.category === x))) throw Error('bluebell: all published menu categories required');
    }
    return { ...r, name: NAMES[id], soups, mains, desserts, notes };
  });
  return { date, restaurants: normalizedRestaurants };
}
