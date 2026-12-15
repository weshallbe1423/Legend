// fixed_v9.js
// matka_prediction_dual_enhanced.js — v9
//
// v9 = v8 + Test4 full integration:
//   + PANEL_COUNT/FAMILY charts + JODI_FAMILY/COUNT charts + reverse lookups
//   + ScoreCache wired into scoreAnks / scoreJodis / scorePattis
//   + Logger class (WARN default; CLI 'debug' toggles DEBUG)
//   + PatternLearner (5-jodi sequence) → PATTERN PREDICTIONS section
//   + generateStats → STATISTICS section
//   + getLiveBannerResult → live banner mismatch warning
//   + findRepeatPanels → REPEAT PANELS section
//   + ANK_STRONG_THRESHOLD = 50 gate (demotes weak top-anks)
//   + validateData safety check
//   + displayCurrentState upgraded with full metadata

const fs   = require('fs');
const path = require('path');

// ════════════════════════════════════════════════════════════════════════
//  CHARTS (from Test4)
// ════════════════════════════════════════════════════════════════════════

const PANEL_COUNT_CHART = {
  '1': ['128','137','146','236','245','290','380','470','489','560','678','579','119','155','227','335','344','399','588','669','777','100'],
  '2': ['129','138','147','156','237','246','345','390','480','570','679','589','110','228','255','336','499','660','688','778','444','200'],
  '3': ['120','139','148','157','238','247','256','346','490','580','670','689','166','229','337','355','445','599','779','788','111','300'],
  '4': ['130','149','158','167','239','248','257','347','356','590','680','789','112','220','266','338','446','455','699','770','888','400'],
  '5': ['140','159','168','230','249','258','267','348','357','456','690','780','113','122','177','339','366','447','799','889','555','500'],
  '6': ['123','150','169','178','240','259','268','349','358','457','367','790','114','277','330','448','466','556','880','899','222','600'],
  '7': ['124','160','179','250','269','278','340','359','368','458','467','890','115','133','188','223','377','449','557','566','999','700'],
  '8': ['125','134','170','189','260','279','350','369','378','459','567','468','116','224','233','288','440','477','558','990','666','800'],
  '9': ['126','135','180','234','270','289','360','379','450','469','117','478','568','144','199','225','388','559','577','667','333','900'],
  '0': ['127','136','145','190','235','280','370','389','460','479','569','578','118','226','244','299','334','488','668','677','000','550']
};

const PANEL_FAMILY_CHART = {
  '111': ['111','116','166','666'],
  '112': ['112','117','126','167','266','667'],
  '113': ['113','118','136','168','366','668'],
  '114': ['114','119','146','169','466','669'],
  '115': ['110','115','156','160','566','660'],
  '122': ['122','127','177','226','267','677'],
  '123': ['123','128','137','178','236','268','367','678'],
  '124': ['124','129','147','179','246','269','467','679'],
  '125': ['120','125','157','170','256','260','567','670'],
  '133': ['133','138','188','336','368','688'],
  '134': ['134','139','148','189','346','369','468','689'],
  '135': ['130','135','158','180','356','360','568','680'],
  '144': ['144','149','199','446','469','699'],
  '145': ['140','145','159','190','456','460','569','690'],
  '155': ['100','150','155','556','560','600'],
  '222': ['222','227','277','777'],
  '223': ['223','228','237','278','377','778'],
  '224': ['224','229','247','279','477','779'],
  '225': ['220','225','257','270','577','770'],
  '233': ['233','238','288','337','378','788'],
  '234': ['234','239','248','289','347','379','478','789'],
  '235': ['230','235','258','280','357','370','578','780'],
  '244': ['244','249','299','447','479','799'],
  '245': ['240','245','259','290','457','470','579','790'],
  '255': ['200','250','255','557','570','700'],
  '333': ['333','338','388','888'],
  '334': ['334','339','348','389','488','889'],
  '335': ['330','335','358','380','588','880'],
  '344': ['344','349','399','448','489','899'],
  '345': ['340','345','359','390','458','480','589','890'],
  '355': ['300','350','355','558','580','800'],
  '444': ['444','449','499','999'],
  '445': ['440','445','459','490','599','990'],
  '455': ['400','450','455','559','590','900'],
  '555': ['000','500','550','555']
};

const JODI_FAMILY_CHART = {
  '12': ['12','17','21','26','62','67','71','76'],
  '13': ['13','18','31','36','63','68','81','86'],
  '14': ['14','19','41','46','64','69','91','96'],
  '15': ['01','06','10','15','51','56','60','65'],
  '23': ['23','28','32','37','73','78','82','87'],
  '24': ['24','29','42','47','74','79','92','97'],
  '25': ['02','07','20','25','52','57','70','75'],
  '34': ['34','39','43','48','84','89','93','98'],
  '35': ['03','08','30','35','53','58','80','85'],
  '45': ['04','09','40','45','54','59','90','95'],
  'HALF_RED': ['05','16','27','38','49','50','61','72','83','94'],
  'FULL_RED': ['00','11','22','33','44','55','66','77','88','99']
};

const JODI_COUNT_CHART = {
  '0': ['00','19','28','37','46','55','64','73','82','91'],
  '1': ['01','10','29','38','47','56','65','74','83','92'],
  '2': ['02','11','20','39','48','57','66','75','84','93'],
  '3': ['03','12','21','30','49','58','67','76','85','94'],
  '4': ['04','13','22','31','40','59','68','77','86','95'],
  '5': ['05','14','23','32','41','50','69','78','87','96'],
  '6': ['06','15','24','33','42','51','60','79','88','97'],
  '7': ['07','16','25','34','43','52','61','70','89','98'],
  '8': ['08','17','26','35','44','53','62','71','80','99'],
  '9': ['09','18','27','36','45','54','63','72','81','90']
};

const CUT_MAP = { '0':'5', '1':'6', '2':'7', '3':'8', '4':'9', '5':'0', '6':'1', '7':'2', '8':'3', '9':'4' };

// ── Reverse lookups ─────────────────────────────────────────────────────
const PANEL_TO_COUNT  = {};
const PANEL_TO_FAMILY = {};
const JODI_TO_FAMILY  = {};
const JODI_TO_COUNT   = {};

Object.entries(PANEL_COUNT_CHART).forEach(([c, m]) => m.forEach(p => PANEL_TO_COUNT[p]  = c));
Object.entries(PANEL_FAMILY_CHART).forEach(([f, m]) => m.forEach(p => PANEL_TO_FAMILY[p] = f));
Object.entries(JODI_FAMILY_CHART).forEach(([f, m]) => m.forEach(j => JODI_TO_FAMILY[j]  = f));
Object.entries(JODI_COUNT_CHART).forEach(([c, m]) => m.forEach(j => JODI_TO_COUNT[j]   = c));

// ════════════════════════════════════════════════════════════════════════
//  CONSTANTS
// ════════════════════════════════════════════════════════════════════════
const REPEAT_BOOST = 30;
const ANK_STRONG_THRESHOLD = 50;
const DAY_NAMES = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
const isStrongTier = t => t === 'STRONG' || t === 'STRONG_BORDERLINE';

// ════════════════════════════════════════════════════════════════════════
//  CANONICAL / BASIC HELPERS
// ════════════════════════════════════════════════════════════════════════
const matkaSort = digits => {
  const nz    = digits.filter(x => x !== 0).sort((a, b) => a - b);
  const zeros = digits.filter(x => x === 0);
  return [...nz, ...zeros].join('');
};
const pattiCanonical = s => matkaSort(s.split('').map(Number));
const getAnk = p => p.split('').reduce((a,b) => a + Number(b), 0) % 10;

// ════════════════════════════════════════════════════════════════════════
//  METADATA HELPERS (from Test4)
// ════════════════════════════════════════════════════════════════════════
const getPanelDigit  = panel => getAnk(panel);
const getPanelCount  = panel => PANEL_TO_COUNT[panel]  || 'UNKNOWN';
const getPanelFamily = panel => PANEL_TO_FAMILY[panel] || 'UNKNOWN';
const getJodiFamily  = jodi  => JODI_TO_FAMILY[jodi]   || 'UNKNOWN';
const getJodiCount   = jodi  => JODI_TO_COUNT[jodi]    || 'UNKNOWN';
const getCut = panel => {
  const c  = panel.split('').map(d => CUT_MAP[d]);
  const nz = c.filter(d => d !== '0').sort();
  const z  = c.filter(d => d === '0');
  return [...nz, ...z].join('');
};
const getJodiFarak   = jodi => Math.abs(Number(jodi[0]) - Number(jodi[1]));
const getJodiBerij   = jodi => (Number(jodi[0]) + Number(jodi[1])) % 10;
const getJodiRedType = jodi => {
  if (jodi[0] === jodi[1]) return 'FULL_RED';
  if (CUT_MAP[jodi[0]] === jodi[1]) return 'HALF_RED';
  return 'NORMAL';
};
const getPanelType = panel => {
  const u = new Set(panel.split(''));
  if (u.size === 1) return 'TP';
  if (u.size === 2) return 'DP';
  return 'SP';
};
const getCPs = panel => [panel.slice(0, 2), panel.slice(1), panel[0] + panel[2]];
const getCPString = panel => getCPs(panel).sort().join('|');

// ════════════════════════════════════════════════════════════════════════
//  SYMBOLS
// ════════════════════════════════════════════════════════════════════════
const SYMBOLS = {
  strongRepeat:   '\uD83D\uDD04', moderateRepeat: '\u26A1',
  bridgeArrow:    '\u2192',      confirmedHit:   '\u2713',
  fromJodi:       '\uD83D\uDD3D', strongStar:     '\u2605',
  doubleStar:     '\uD83C\uDF1F', up:             '\u2191',
  down:           '\u2193',       repeatArrow:    '\u2B05'
};
const getRepeatIndicator = score =>
  score > 50 ? SYMBOLS.strongRepeat : score > 30 ? SYMBOLS.moderateRepeat : '';

// ════════════════════════════════════════════════════════════════════════
//  LOGGER
// ════════════════════════════════════════════════════════════════════════
class Logger {
  constructor(level = 'WARN') {
    this.level = level;
    this.levels = { ERROR: 0, WARN: 1, INFO: 2, DEBUG: 3 };
    this.logs = [];
  }
  log(level, message) {
    if (this.levels[level] > this.levels[this.level]) return;
    this.logs.push({ ts: new Date().toISOString(), level, message });
    const p = level === 'ERROR' ? '❌' : level === 'WARN' ? '⚠️' : level === 'INFO' ? 'ℹ️' : '🔍';
    console.log(`${p} [${level}] ${message}`);
  }
  error(m) { this.log('ERROR', m); }
  warn(m)  { this.log('WARN',  m); }
  info(m)  { this.log('INFO',  m); }
  debug(m) { this.log('DEBUG', m); }
}
const logger = new Logger('WARN');

// ════════════════════════════════════════════════════════════════════════
//  SCORE CACHE
// ════════════════════════════════════════════════════════════════════════
class ScoreCache {
  constructor(maxSize = 500) {
    this.cache = new Map();
    this.maxSize = maxSize;
    this.hits = 0;
    this.misses = 0;
    this.accessOrder = [];
  }
  get(key) {
    const v = this.cache.get(key);
    if (v !== undefined) { this.hits++; this.updateAccess(key); return v; }
    this.misses++; return null;
  }
  set(key, value) {
    if (this.cache.size >= this.maxSize) {
      const oldest = this.accessOrder.shift();
      this.cache.delete(oldest);
    }
    this.cache.set(key, value);
    this.updateAccess(key);
  }
  updateAccess(key) {
    this.accessOrder = this.accessOrder.filter(k => k !== key);
    this.accessOrder.push(key);
  }
  getStats() {
    const total = this.hits + this.misses;
    return { hits: this.hits, misses: this.misses, total,
             ratio: total > 0 ? (this.hits / total * 100) : 0, size: this.cache.size };
  }
}
const cache = new ScoreCache();

// ════════════════════════════════════════════════════════════════════════
//  DATA VALIDATION
// ════════════════════════════════════════════════════════════════════════
const validateData = (data) => {
  const valid = data.filter(d => /^\d{3}$/.test(d.open) && /^\d{2}$/.test(d.jodi) && /^\d{3}$/.test(d.close));
  if (valid.length < data.length) logger.warn(`Removed ${data.length - valid.length} invalid entries`);
  return valid;
};

// ════════════════════════════════════════════════════════════════════════
//  PARSE
// ════════════════════════════════════════════════════════════════════════
const cleanCell = s => (s || '').replace(/<[^>]+>/g, '').replace(/\s+/g, '').trim();
const isTriplet = (o, j, c) => /^\d{3}$/.test(o) && /^\d{2}$/.test(j) && /^\d{3}$/.test(c);
const isDateCell = s => /^\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4}/.test(s);
const parseDateCell = s => {
  const m = s.match(/(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})/);
  if (!m) return null;
  let y = Number(m[3]); if (y < 100) y += 2000;
  return new Date(y, Number(m[2]) - 1, Number(m[1]));
};
const getDayIndex = date => date ? (date.getDay() + 6) % 7 : null;
const detectGridColumns = html => {
  const theadMatch = html.match(/<thead[^>]*>([\s\S]*?)<\/thead>/i);
  if (!theadMatch) return 0;
  const ths = [...theadMatch[1].matchAll(/<th[^>]*>([\s\S]*?)<\/th>/gi)].map(m => m[0]);
  let totalCols = 0;
  for (const th of ths) {
    const text = cleanCell(th).toUpperCase();
    if (text === 'DATE' || text === '') continue;
    const cs = th.match(/colspan\s*=\s*["']?(\d+)/i);
    totalCols += cs ? Number(cs[1]) : 1;
  }
  return Math.floor(totalCols / 3);
};
const closeDanglingRows = html => {
  let out = html;
  for (let i = 0; i < 5; i++) {
    if (out.lastIndexOf('<tr') <= out.lastIndexOf('</tr>')) break;
    out = out.replace(/(<\/tbody>|<\/table>)/i, '</tr>$1');
  }
  return out;
};
const findTripletStart = (cells, preferredStart) => {
  if (preferredStart + 2 < cells.length &&
      isTriplet(cells[preferredStart], cells[preferredStart+1], cells[preferredStart+2])) return preferredStart;
  for (let i = 0; i + 2 < cells.length; i++)
    if (isTriplet(cells[i], cells[i+1], cells[i+2])) return i;
  return -1;
};
const parse = html => {
  html = closeDanglingRows(html);
  const gridDays = detectGridColumns(html);
  const data = [];
  const rows = html.match(/<tr[^>]*>([\s\S]*?)<\/tr>/gi) || [];
  for (const row of rows) {
    const tds = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map(m => m[1]);
    if (tds.length === 0) continue;
    const cells    = tds.map(cleanCell);
    const isRedArr = tds.map(td => /class="[^"]*text-red/.test(td));
    if (gridDays > 0 && isDateCell(cells[0])) {
      const startDate = parseDateCell(cells[0]);
      for (let d = 0; d < gridDays; d++) {
        const base = 1 + d * 3;
        if (base + 2 >= cells.length) break;
        const [o, j, c] = [cells[base], cells[base + 1], cells[base + 2]];
        if (isTriplet(o, j, c)) {
          const date = startDate ? new Date(startDate.getTime() + d * 86400000) : null;
          const day  = date ? getDayIndex(date) : d;
          data.push({ open: o, jodi: j, close: c, day, date, isRed: !!isRedArr[base + 1] });
        }
      }
      continue;
    }
    const preferredStart = isDateCell(cells[0]) ? 1 : 0;
    const start = findTripletStart(cells, preferredStart);
    if (start < 0) continue;
    const date = isDateCell(cells[0]) ? parseDateCell(cells[0]) : null;
    const day  = getDayIndex(date);
    for (let i = start; i + 2 < cells.length; i += 3) {
      const [o, j, c] = [cells[i], cells[i + 1], cells[i + 2]];
      if (isTriplet(o, j, c))
        data.push({ open: o, jodi: j, close: c, day, date, isRed: !!isRedArr[i + 1] });
    }
  }
  return data;
};

const getLiveBannerResult = html => {
  const m = html.match(/<div class="chart-result">[\s\S]*?<span>(\d{3})-(\d{2})-(\d{3})<\/span>/);
  return m ? { open: m[1], jodi: m[2], close: m[3] } : null;
};

// ════════════════════════════════════════════════════════════════════════
//  DECAY / ENTROPY
// ════════════════════════════════════════════════════════════════════════
const decay = (n, lam=0.04) => Array.from({length:n}, (_,i) => Math.exp(-lam*(n-1-i)));
const entropyOf = counts => {
  const total = counts.reduce((a,b) => a+b, 0);
  if (total === 0) return 0;
  let H = 0;
  for (const c of counts) {
    if (c <= 0) continue;
    const p = c / total;
    H -= p * Math.log2(p);
  }
  return H;
};

// ════════════════════════════════════════════════════════════════════════
//  PATTERN LEARNER (from Test4)
// ════════════════════════════════════════════════════════════════════════
class PatternLearner {
  constructor(windowSize = 5, decayFactor = 0.9) {
    this.windowSize = windowSize;
    this.decayFactor = decayFactor;
    this.patterns = {};
    this.patternWeights = {};
  }
  learn(data) {
    for (let i = this.windowSize; i < data.length; i++) {
      const pattern = data.slice(i - this.windowSize, i).map(d => d.jodi).join('-');
      const next = data[i].jodi;
      const weight = Math.pow(this.decayFactor, data.length - i);
      if (!this.patterns[pattern]) {
        this.patterns[pattern] = {};
        this.patternWeights[pattern] = {};
      }
      this.patterns[pattern][next] = (this.patterns[pattern][next] || 0) + 1;
      this.patternWeights[pattern][next] = (this.patternWeights[pattern][next] || 0) + weight;
    }
  }
  predict(sequence) {
    const key = sequence.join('-');
    const pattern = this.patterns[key];
    if (!pattern) return null;
    const totalWeight = Object.values(this.patternWeights[key]).reduce((a, b) => a + b, 0);
    if (totalWeight === 0) return null;
    return Object.entries(pattern).map(([jodi, count]) => {
      const weight = this.patternWeights[key][jodi] || 0;
      return { jodi, confidence: (weight / totalWeight) * 100, occurrences: count };
    }).sort((a, b) => b.confidence - a.confidence);
  }
}

// ════════════════════════════════════════════════════════════════════════
//  FAMILIES (220 pattis, 22 per family)
// ════════════════════════════════════════════════════════════════════════
const buildFamilies = () => {
  const fam = {};
  for (let k = 0; k <= 9; k++) fam[k] = [];
  for (let a = 0; a <= 9; a++)
    for (let b = a + 1; b <= 9; b++)
      for (let c = b + 1; c <= 9; c++)
        fam[(a + b + c) % 10].push(matkaSort([a, b, c]));
  for (let d = 0; d <= 9; d++)
    for (let e = 0; e <= 9; e++) {
      if (d === e) continue;
      fam[(2 * d + e) % 10].push(matkaSort([d, d, e]));
    }
  for (let a = 0; a <= 9; a++) fam[(3 * a) % 10].push(matkaSort([a, a, a]));
  for (let k = 0; k <= 9; k++) fam[k] = [...new Set(fam[k])].sort();
  return fam;
};
const FAMILIES = buildFamilies();

// ════════════════════════════════════════════════════════════════════════
//  SCORING
// ════════════════════════════════════════════════════════════════════════

const scoreAnks = (data, role='open') => {
  const tailKey = data.slice(-20).map(d => d.open + d.jodi + d.close).join('|');
  const cacheKey = `anks-${role}-${data.length}-${tailKey}`;
  const cached = cache.get(cacheKey);
  if (cached) return cached;

  const n = data.length;
  const W = decay(n);
  const freqRec = Array(10).fill(0);
  data.slice(-10).forEach(d => freqRec[getAnk(d[role])]++);
  const maxFRec = Math.max(...freqRec, 1);
  const H      = entropyOf(freqRec);
  const Hnorm  = H / Math.log2(10);
  const regime = Hnorm > 0.7 ? 'DIVERSE' : 'CONCENTRATED';
  const momW    = regime === 'DIVERSE' ? 25 : 15;
  const gapMult = regime === 'DIVERSE' ? 0.40 : 0.60;

  const freqAll = Array(10).fill(0);
  const cnt     = Array(10).fill(0);
  data.forEach((d,i) => { const a=getAnk(d[role]); freqAll[a]+=W[i]; cnt[a]++; });
  const maxFAll = Math.max(...freqAll, 1);
  const last = Array(10).fill(-1);
  data.forEach((d,i) => { last[getAnk(d[role])] = i; });
  const gapRaw = Array(10).fill(0);
  for (let a=0; a<10; a++) {
    const avg = n / Math.max(cnt[a], 1);
    gapRaw[a] = Math.min(Math.max(0, (n-1-last[a])/avg - 0.5), 2) * 25;
  }
  const lastAnk  = getAnk(data[n-1][role]);
  const recMark  = data.slice(-100);
  const trans    = {};
  for (let a=0; a<10; a++) trans[a] = Array(10).fill(0);
  const nMark    = recMark.length;
  const lamMark  = 0.02;
  for (let i=1; i<nMark; i++) {
    const from = getAnk(recMark[i-1][role]);
    const to   = getAnk(recMark[i][role]);
    const w    = Math.exp(-lamMark * (nMark - 1 - i));
    trans[from][to] += w;
  }
  const smoothedRow = trans[lastAnk].map(v => v + 0.5);
  const tRowSum     = smoothedRow.reduce((a,b) => a+b, 0);
  const tScore      = smoothedRow.map(v => v / tRowSum * 100);

  const sourceRole = role === 'close' ? 'open' : 'close';
  const targetRole = role;
  const lastSource = getAnk(data[n-1][sourceRole]);
  const recCross = data.slice(-100);
  const crossCts = Array(10).fill(0);
  const nCross = recCross.length;
  const lamCross = 0.02;
  recCross.forEach((d, i) => {
    if (getAnk(d[sourceRole]) !== lastSource) return;
    const w = Math.exp(-lamCross * (nCross - 1 - i));
    crossCts[getAnk(d[targetRole])] += w;
  });
  const smoothedCross = crossCts.map(v => v + 0.5);
  const cSum = smoothedCross.reduce((a,b) => a+b, 0);
  const crossScore = smoothedCross.map(v => v / cSum * 100);

  const lastDay = data[n-1].day;
  const dayCts = Array(10).fill(0);
  if (lastDay !== null && lastDay !== undefined) {
    data.forEach((d, i) => {
      if (d.day !== lastDay) return;
      const w = Math.exp(-0.015 * (n - 1 - i));
      dayCts[getAnk(d[role])] += w;
    });
  }
  const maxDay = Math.max(...dayCts, 1);
  const dayScore = dayCts.map(v => v / maxDay * 100);

  const anks = Array.from({length:10}, (_,a) => {
    const momentum = freqRec[a] / maxFRec * momW;
    const longFreq = freqAll[a] / maxFAll * 15;
    const due      = gapRaw[a] * gapMult;
    const markov   = tScore[a] * 0.20;
    const cross    = crossScore[a] * 0.10;
    const weekday  = dayScore[a] * (role === 'close' ? 0.10 : 0);
    const repeatBonus = (role === 'open' && a === lastAnk) ? REPEAT_BOOST : 0;
    return {
      ank: a,
      score: momentum + longFreq + due + markov + cross + weekday + repeatBonus,
      momentum, longFreq, due, markov, cross, weekday, repeatBonus
    };
  }).sort((a,b) => b.score - a.score);

  const result = { anks, regime, entropy: Hnorm, momW, gapMult };
  cache.set(cacheKey, result);
  return result;
};

const scoreJodis = (data, openRanks, closeRanks) => {
  const tailKey = data.slice(-20).map(d => d.open + d.jodi + d.close).join('|');
  const cacheKey = `jodis-${data.length}-${tailKey}-${openRanks.map(a=>a.ank).join(',')}-${closeRanks.map(a=>a.ank).join(',')}`;
  const cached = cache.get(cacheKey);
  if (cached) return cached;

  const n = data.length;
  const W = decay(n);
  const coR = {};
  data.slice(-30).forEach(d => {
    const oa=getAnk(d.open), ca=getAnk(d.close);
    if (!coR[oa]) coR[oa] = {};
    coR[oa][ca] = (coR[oa][ca]||0) + 1;
  });
  for (const oa of Object.keys(coR)) {
    const tot = Object.values(coR[oa]).reduce((a,b)=>a+b,0);
    for (const ca of Object.keys(coR[oa])) coR[oa][ca] /= tot;
  }
  const coH = {};
  data.forEach(d => {
    const oa=getAnk(d.open), ca=getAnk(d.close);
    if (!coH[oa]) coH[oa] = {};
    coH[oa][ca] = (coH[oa][ca]||0) + 1;
  });
  for (const oa of Object.keys(coH)) {
    const tot = Object.values(coH[oa]).reduce((a,b)=>a+b,0);
    for (const ca of Object.keys(coH[oa])) coH[oa][ca] /= tot;
  }
  const jDecay={}, jLast={}, jCnt={};
  data.forEach((d,i) => {
    jDecay[d.jodi] = (jDecay[d.jodi]||0) + W[i];
    jLast[d.jodi]  = i;
    jCnt[d.jodi]   = (jCnt[d.jodi]||0) + 1;
  });
  const maxJD = Math.max(...Object.values(jDecay), 1);
  const jodiGap = {};
  for (let oa=0; oa<10; oa++) for (let ca=0; ca<10; ca++) {
    const j   = `${oa}${ca}`;
    const cnt = jCnt[j]||0;
    const gap = n-1-(jLast[j]??0);
    jodiGap[j] = Math.min(Math.max(0, gap/(n/Math.max(cnt,1)) - 0.5), 3) * 20;
  }
  const lastJodi  = data[n-1].jodi;
  const lastFarak = getJodiFarak(lastJodi);
  const lastBerij = getJodiBerij(lastJodi);
  const ftrans = {};
  for (let i=1; i<n; i++) {
    const fF = getJodiFarak(data[i-1].jodi);
    const fT = getJodiFarak(data[i].jodi);
    if (!ftrans[fF]) ftrans[fF] = {};
    ftrans[fF][fT] = (ftrans[fF][fT]||0) + 1;
  }
  const ftRow = ftrans[lastFarak]||{};
  const ftTot = Object.values(ftRow).reduce((a,b)=>a+b,0)||1;
  const nxF   = {};
  for (let f=0; f<=9; f++) nxF[f] = (ftRow[f]||0)/ftTot*100;
  const oRank={}, cRank={};
  openRanks.forEach((a,i)  => { oRank[a.ank]=i; });
  closeRanks.forEach((a,i) => { cRank[a.ank]=i; });
  const results = [];
  for (let oa=0; oa<10; oa++) for (let ca=0; ca<10; ca++) {
    const jodi = `${oa}${ca}`;
    const jF   = Math.abs(oa-ca);
    const jB   = (oa+ca)%10;
    const r    = coR[oa]?.[ca]||0;
    const h    = coH[oa]?.[ca]||0;
    const dcy  = (jDecay[jodi]||0)/maxJD*100;
    const fSig = nxF[jF]||0;
    const bSig = jB===lastBerij ? 15 : 0;
    const oR   = oRank[oa]!==undefined ? Math.max(0,6-oRank[oa])*5 : 0;
    const cR   = cRank[ca]!==undefined ? Math.max(0,6-cRank[ca])*5 : 0;
    const raw  = r*100*0.35 + h*100*0.15 + dcy*0.10 + (jodiGap[jodi]||0)*0.10
               + fSig*0.15 + bSig*0.05 + (oR+cR)*0.10;
    results.push({ jodi, score:(r===0&&h===0)?raw*0.2:raw, coR:r, coH:h });
  }
  const result = results.sort((a,b) => b.score - a.score);
  cache.set(cacheKey, result);
  return result;
};

const scorePattis = (data, allowedAnks, role, boostSet=[]) => {
  const tailKey = data.slice(-20).map(d => d.open + d.jodi + d.close).join('|');
  const cacheKey = `pattis-${role}-${data.length}-${tailKey}-${allowedAnks.join(',')}-${[...boostSet].sort().join(',')}`;
  const cached = cache.get(cacheKey);
  if (cached) return cached;

  const n       = data.length;
  const W       = decay(n);
  const allowed = new Set(allowedAnks);
  const boost   = new Set(boostSet);
  const cands   = new Set();
  allowedAnks.forEach(a => (FAMILIES[a]||[]).forEach(p => cands.add(p)));
  data.forEach(d => {
    const canon = pattiCanonical(d[role]);
    if (allowed.has(getAnk(canon))) cands.add(canon);
  });
  const freq={}, dMap={}, last={};
  data.forEach((d,i) => {
    const p = pattiCanonical(d[role]);
    if (!allowed.has(getAnk(p))) return;
    freq[p]  = (freq[p]||0) + 1;
    dMap[p]  = (dMap[p]||0) + W[i];
    last[p]  = i;
  });
  const maxD = Math.max(...Object.values(dMap), 1);
  const result = [...cands]
    .filter(p => allowed.has(getAnk(p)))
    .map(p => {
      const d = (dMap[p]||0)/maxD*100;
      const f = freq[p]||0;
      const g = f>0 ? Math.min(Math.max(0,(n-1-last[p])/(n/f)-0.5),2)*30 : 0;
      const b = boost.has(p) ? 25 : 0;
      return { patti:p, score:d*0.55+g*0.30+b*0.15, ank:getAnk(p) };
    })
    .sort((a,b) => b.score - a.score);
  cache.set(cacheKey, result);
  return result;
};

// ════════════════════════════════════════════════════════════════════════
//  CP LOGIC
// ════════════════════════════════════════════════════════════════════════
const getSourceCPs = p => {
  const raw = [p[0] + p[1], p[1] + p[2], p[0] + p[2]];
  return [...new Set(raw)];
};
const cpToPattis = cp => {
  const d1 = Number(cp[0]), d2 = Number(cp[1]);
  const seen = new Set();
  const results = [];
  for (let d3 = 0; d3 <= 9; d3++) {
    const digits = [d1, d2, d3];
    const patti = matkaSort(digits);
    if (seen.has(patti)) continue;
    seen.add(patti);
    results.push({ patti, ank: (d1 + d2 + d3) % 10 });
  }
  return results;
};
const findCPRepeats = (data, targetAnks, lookback=20, role='open') => {
  const recent = data.slice(-lookback);
  const flat   = recent.map(d => d[role]);
  const cpRepeats = {};
  const cpHistory = {};
  flat.forEach((patti, idx) => {
    getSourceCPs(patti).forEach(cp => {
      if (!cpHistory[cp]) cpHistory[cp] = [];
      cpHistory[cp].push(idx);
    });
  });
  Object.entries(cpHistory).forEach(([cp, positions]) => {
    if (positions.length < 2) return;
    const freq    = positions.length;
    const lastGap = positions[positions.length-1] - positions[positions.length-2];
    const recency = positions[positions.length-1] / flat.length;
    const score = (freq / lookback * 40) + (Math.max(0, 1 - lastGap/20) * 30) + (recency * 30);
    cpRepeats[cp] = { cp, frequency: freq, lastGap, recency, score: Math.min(100, score), positions };
  });
  const filtered = {};
  Object.entries(cpRepeats).forEach(([cp, info]) => {
    const pattis = cpToPattis(cp);
    if (pattis.some(p => targetAnks.includes(p.ank))) filtered[cp] = info;
  });
  return Object.values(filtered).sort((a,b) => b.score - a.score);
};

const findRepeatPanels = (data, targetAnks, lookback=30, role='open') => {
  const recent = data.slice(-lookback);
  const flat   = recent.map(d => d[role]);
  const history = {};
  flat.forEach((patti, idx) => {
    const key = pattiCanonical(patti);
    if (!history[key]) history[key] = { displayPatti: patti, positions: [] };
    history[key].positions.push(idx);
  });
  const repeats = [];
  Object.entries(history).forEach(([key, entry]) => {
    const positions = entry.positions;
    if (positions.length < 2) return;
    const freq    = positions.length;
    const lastGap = positions[positions.length-1] - positions[positions.length-2];
    const recency = positions[positions.length-1] / flat.length;
    const ank = getAnk(entry.displayPatti);
    if (targetAnks.length > 0 && !targetAnks.includes(ank)) return;
    const score = (freq / lookback * 40) + (Math.max(0, 1 - lastGap/lookback) * 30) + (recency * 30);
    repeats.push({ patti: entry.displayPatti, ank, frequency: freq, lastGap, recency, score: Math.min(100, score) });
  });
  return repeats.sort((a, b) => b.score - a.score);
};

const backtestCyclePatti = (data, maxGapToBridge=6, maxGapAfterBridge=6) => {
  const flat = [];
  data.forEach(d => { flat.push(d.open); flat.push(d.close); });
  let tested=0, hits=0;
  const examples = [];
  for (let i=0; i<flat.length-1; i++) {
    const src      = flat[i];
    const srcDigit = src.includes('0') ? 0 : Number(src[src.length-1]);
    const farak    = (10 - srcDigit) % 10;
    if (farak === 0) continue;
    for (let j=i+1; j<Math.min(i+1+maxGapToBridge, flat.length); j++) {
      const bridge = flat[j];
      if (!bridge.includes('0')) continue;
      const d = bridge.split('').map(Number);
      d[d.indexOf(0)] = farak;
      const cp = matkaSort(d);
      tested++;
      for (let k=j+1; k<Math.min(j+1+maxGapAfterBridge, flat.length); k++) {
        if (pattiCanonical(flat[k]) === cp) {
          hits++;
          if (examples.length < 5) examples.push({ src, bridge, cp, srcPos:i, bridgePos:j, hitPos:k });
          break;
        }
      }
      break;
    }
  }
  return { tested, hits, hitRate: tested>0 ? (hits/tested*100) : 0, examples };
};

// ════════════════════════════════════════════════════════════════════════
//  ANK TIERS (margin + threshold + cut inheritance)
// ════════════════════════════════════════════════════════════════════════
const buildAnkTiersWithMargins = (sortedAnks, marginThreshold = 5, strongScoreThreshold = ANK_STRONG_THRESHOLD) => {
  const top5 = sortedAnks.slice(0, 5);
  const margins = [];
  for (let i = 0; i < top5.length; i++) {
    const curr = top5[i];
    const next = i < top5.length - 1 ? top5[i+1] : { score: 0 };
    margins.push({
      ank: curr.ank, score: curr.score, rank: i + 1,
      marginToNext: curr.score - next.score,
      components: { momentum: curr.momentum, longFreq: curr.longFreq, due: curr.due,
                    markov: curr.markov, cross: curr.cross, weekday: curr.weekday, repeatBonus: curr.repeatBonus }
    });
  }
  const margin12 = margins.length > 1 ? margins[0].marginToNext : 0;
  const margin23 = margins.length > 2 ? margins[1].marginToNext : 0;
  const confidence =
    (margin12 >= 10 && margin23 >= 5) ? 'HIGH' :
    (margin12 < 3  || margin23 < 2)  ? 'LOW'  : 'MEDIUM';
  const tierMap = {};
  margins.forEach((m, i) => {
    if (i === 0) {
      tierMap[m.ank] = m.score > strongScoreThreshold ? 'STRONG' : 'STRONG_BORDERLINE';
    } else if (i === 1) {
      if (m.score <= strongScoreThreshold) {
        tierMap[m.ank] = 'BORDERLINE';
      } else {
        tierMap[m.ank] = margin23 < marginThreshold ? 'STRONG_BORDERLINE' : 'STRONG';
      }
    } else if (i === 2 && margin23 < marginThreshold && m.score > strongScoreThreshold) {
      tierMap[m.ank] = 'BORDERLINE';
    } else {
      tierMap[m.ank] = 'NORMAL';
    }
  });
  const strongList = margins.slice(0, 2)
    .filter(m => isStrongTier(tierMap[m.ank]))
    .map(m => m.ank);
  const borderlineList = margins
    .filter(m => tierMap[m.ank] === 'BORDERLINE')
    .map(m => m.ank);
  return { tierMap, margins, margin12, margin23, confidence, strongList, borderlineList, strongScoreThreshold };
};

const applyCutInheritance = (tiers) => {
  const newTierMap = { ...tiers.tierMap };
  const newStrongList = [...tiers.strongList];
  const inheritedList = [];
  Object.entries(newTierMap).forEach(([ankStr, tier]) => {
    if (tier === 'STRONG') {
      const cutAnk = Number(CUT_MAP[ankStr]);
      if (!isStrongTier(newTierMap[cutAnk])) {
        newTierMap[cutAnk] = 'STRONG';
        if (!newStrongList.includes(cutAnk)) {
          newStrongList.push(cutAnk);
          inheritedList.push(cutAnk);
        }
      }
    }
  });
  return { ...tiers, tierMap: newTierMap, strongList: newStrongList, inheritedList };
};

// ════════════════════════════════════════════════════════════════════════
//  CP → PANEL → STRONG ANK VALIDATION
// ════════════════════════════════════════════════════════════════════════
const buildCPPanelValidation = (cpRepeats, ownAnkTierMap, otherStrongAnkList, role) => {
  const topCPs = cpRepeats.slice(0, 3);
  const otherStrongSet = new Set(otherStrongAnkList);
  return topCPs.map(cpData => {
    const panels = cpToPattis(cpData.cp).map(p => {
      const ownTier = ownAnkTierMap[p.ank] || 'NORMAL';
      const ownStrong = isStrongTier(ownTier);
      const ownBorderline = ownTier === 'BORDERLINE';
      const crossStrong = otherStrongSet.has(p.ank);
      return { patti: p.patti, ank: p.ank, ownTier, ownStrong, ownBorderline, crossStrong,
               confirmed: ownStrong && crossStrong, role };
    });
    return {
      cp: cpData.cp, score: cpData.score, frequency: cpData.frequency, panels,
      strongPanels:     panels.filter(p => p.ownStrong),
      borderlinePanels: panels.filter(p => p.ownBorderline),
      confirmedPanels:  panels.filter(p => p.confirmed)
    };
  });
};

// ════════════════════════════════════════════════════════════════════════
//  BIDIRECTIONAL
// ════════════════════════════════════════════════════════════════════════
const derivePanelsFromJodis = (jodis) => {
  const openAnkScores = {}, closeAnkScores = {};
  jodis.forEach(j => {
    const openAnk = Number(j.jodi[0]), closeAnk = Number(j.jodi[1]);
    openAnkScores[openAnk]   = (openAnkScores[openAnk]  || 0) + j.score;
    closeAnkScores[closeAnk] = (closeAnkScores[closeAnk] || 0) + j.score;
  });
  return {
    openAnks:  Object.entries(openAnkScores).map(([ank, score]) => ({ ank: Number(ank), score })).sort((a, b) => b.score - a.score),
    closeAnks: Object.entries(closeAnkScores).map(([ank, score]) => ({ ank: Number(ank), score })).sort((a, b) => b.score - a.score)
  };
};

const predictJodisFromPanels = (data, openPattis, closePattis, topOpenAnks, topCloseAnks) => {
  const n = data.length;
  const W = decay(n);
  const results = [];

  const panelJodiScores = {};
  for (const openP of openPattis) {
    for (const closeP of closePattis) {
      const jodi = `${openP.ank}${closeP.ank}`;
      const weight = (openP.score / 100) * (closeP.score / 100) * 2;
      panelJodiScores[jodi] = (panelJodiScores[jodi] || 0) + weight;
    }
  }

  const jodiDecay = {}, jodiLast = {}, jodiCnt = {};
  data.forEach((d, i) => {
    const j = d.jodi;
    jodiDecay[j] = (jodiDecay[j] || 0) + W[i];
    jodiLast[j] = i;
    jodiCnt[j] = (jodiCnt[j] || 0) + 1;
  });
  const maxJDecay = Math.max(...Object.values(jodiDecay), 1);
  const farakTrans = {};
  for (let i = 1; i < n; i++) {
    const fPrev = getJodiFarak(data[i-1].jodi);
    const fCurr = getJodiFarak(data[i].jodi);
    farakTrans[`${fPrev}->${fCurr}`] = (farakTrans[`${fPrev}->${fCurr}`] || 0) + 1;
  }
  const lastJodi  = data[n-1].jodi;
  const lastFarak = getJodiFarak(lastJodi);

  const seen = new Set();
  for (let oa = 0; oa < 10; oa++) for (let ca = 0; ca < 10; ca++) {
    const jodi = `${oa}${ca}`;
    if (seen.has(jodi)) continue;
    seen.add(jodi);
    const histScore = (jodiDecay[jodi] || 0) / maxJDecay * 100;
    const freqScore = (jodiCnt[jodi] || 0) / n * 100;
    const lastPos   = jodiLast[jodi] ?? -1;
    const avgGap    = n / Math.max(jodiCnt[jodi] || 1, 1);
    const gapScore  = lastPos >= 0 ? Math.min(Math.max(0, (n - 1 - lastPos) / avgGap - 0.5), 3) * 15 : 0;
    const farakScore = (farakTrans[`${lastFarak}->${Math.abs(oa - ca)}`] || 0) * 5;
    const panelScore = (panelJodiScores[jodi] || 0) * 20;
    const openMatch  = topOpenAnks.some(a => a.ank === oa);
    const closeMatch = topCloseAnks.some(a => a.ank === ca);
    const validationScore = (openMatch && closeMatch) ? 15 : 0;
    results.push({
      jodi, openDigit: oa, closeDigit: ca,
      score: histScore * 0.20 + freqScore * 0.10 + gapScore * 0.10 +
             farakScore * 0.15 + panelScore * 0.30 + validationScore * 0.15,
      histScore, panelScore: panelScore / 20,
      farak: Math.abs(oa - ca), berij: (oa + ca) % 10,
      openMatch, closeMatch
    });
  }
  results.sort((a, b) => b.score - a.score);

  const selected = [];
  const usedOpen  = new Map(), usedClose = new Map(), usedFarak = new Map();
  const countsOf = r => ({
    oc: usedOpen.get(r.openDigit)   || 0,
    cc: usedClose.get(r.closeDigit) || 0,
    fc: usedFarak.get(r.farak)      || 0,
  });
  const bump = r => {
    usedOpen.set(r.openDigit,  (usedOpen.get(r.openDigit)  || 0) + 1);
    usedClose.set(r.closeDigit, (usedClose.get(r.closeDigit) || 0) + 1);
    usedFarak.set(r.farak,      (usedFarak.get(r.farak)      || 0) + 1);
  };
  for (const r of results) {
    if (selected.length >= 10) break;
    const { oc, cc, fc } = countsOf(r);
    const diverse = oc < 2 && cc < 2 && fc < 2;
    if (diverse || r.score > 55) { selected.push(r); bump(r); }
  }
  if (selected.length < 10) {
    for (const r of results) {
      if (selected.length >= 10) break;
      if (selected.some(s => s.jodi === r.jodi)) continue;
      const { oc, cc, fc } = countsOf(r);
      if (oc >= 3 || cc >= 3 || fc >= 3) continue;
      selected.push(r); bump(r);
    }
  }
  if (selected.length < 10) {
    for (const r of results) {
      if (selected.length >= 10) break;
      if (!selected.some(s => s.jodi === r.jodi)) selected.push(r);
    }
  }
  return selected;
};

const rebuildPanelsFromJodis = (data, topJodis, originalOpenPattis, originalClosePattis) => {
  const jodiDerived = derivePanelsFromJodis(topJodis);
  const sumOpen = {}, cntOpen = {};
  originalOpenPattis.forEach(p => {
    sumOpen[p.ank] = (sumOpen[p.ank] || 0) + p.score;
    cntOpen[p.ank] = (cntOpen[p.ank] || 0) + 1;
  });
  const rawOriginalOpen = {};
  Object.keys(sumOpen).forEach(ank => { rawOriginalOpen[ank] = sumOpen[ank] / cntOpen[ank]; });
  const sumClose = {}, cntClose = {};
  originalClosePattis.forEach(p => {
    sumClose[p.ank] = (sumClose[p.ank] || 0) + p.score;
    cntClose[p.ank] = (cntClose[p.ank] || 0) + 1;
  });
  const rawOriginalClose = {};
  Object.keys(sumClose).forEach(ank => { rawOriginalClose[ank] = sumClose[ank] / cntClose[ank]; });
  const maxOriginalOpen  = Math.max(...Object.values(rawOriginalOpen), 1);
  const maxOriginalClose = Math.max(...Object.values(rawOriginalClose), 1);
  const maxJodiOpen      = Math.max(...jodiDerived.openAnks.map(a => a.score), 1);
  const maxJodiClose     = Math.max(...jodiDerived.closeAnks.map(a => a.score), 1);
  const mergedOpenAnks = {}, mergedCloseAnks = {};
  Object.entries(rawOriginalOpen).forEach(([ank, s]) => {
    mergedOpenAnks[ank] = (mergedOpenAnks[ank] || 0) + (s / maxOriginalOpen * 100) * 0.6;
  });
  Object.entries(rawOriginalClose).forEach(([ank, s]) => {
    mergedCloseAnks[ank] = (mergedCloseAnks[ank] || 0) + (s / maxOriginalClose * 100) * 0.6;
  });
  jodiDerived.openAnks.forEach(a => {
    mergedOpenAnks[a.ank] = (mergedOpenAnks[a.ank] || 0) + (a.score / maxJodiOpen * 100) * 0.4;
  });
  jodiDerived.closeAnks.forEach(a => {
    mergedCloseAnks[a.ank] = (mergedCloseAnks[a.ank] || 0) + (a.score / maxJodiClose * 100) * 0.4;
  });
  const sortedOpen  = Object.entries(mergedOpenAnks).map(([ank, score]) => ({ ank: Number(ank), score })).sort((a, b) => b.score - a.score);
  const sortedClose = Object.entries(mergedCloseAnks).map(([ank, score]) => ({ ank: Number(ank), score })).sort((a, b) => b.score - a.score);

  const lastOpenAnk = getAnk(data[data.length - 1].open);
  let repeatForced = false;
  if (REPEAT_BOOST > 0 && sortedOpen.length > 0) {
    const repeatIdx = sortedOpen.findIndex(a => a.ank === lastOpenAnk);
    if (repeatIdx > 0) {
      const [repeatEntry] = sortedOpen.splice(repeatIdx, 1);
      repeatEntry.score = sortedOpen[0].score + 0.1;
      repeatEntry.repeatForced = true;
      sortedOpen.unshift(repeatEntry);
      repeatForced = true;
    }
  }

  const topMergedOpen  = sortedOpen.slice(0, 5).map(a => a.ank);
  const topMergedClose = sortedClose.slice(0, 5).map(a => a.ank);
  return {
    openAnks: sortedOpen, closeAnks: sortedClose,
    openPattis:  scorePattis(data, topMergedOpen,  'open',  []).slice(0, 8),
    closePattis: scorePattis(data, topMergedClose, 'close', []).slice(0, 8),
    jodiDerivedOpen: jodiDerived.openAnks,
    jodiDerivedClose: jodiDerived.closeAnks,
    repeatForced, repeatAnk: lastOpenAnk
  };
};

// ════════════════════════════════════════════════════════════════════════
//  STATS
// ════════════════════════════════════════════════════════════════════════
const generateStats = (data) => {
  const stats = {
    totalDraws: data.length,
    open:  { mode: 0, distribution: Array(10).fill(0) },
    close: { mode: 0, distribution: Array(10).fill(0) },
    longestStreak: { open: {}, close: {} },
    recentTrend: {}
  };
  const openFreq = Array(10).fill(0);
  const closeFreq = Array(10).fill(0);
  data.forEach(d => { openFreq[getAnk(d.open)]++; closeFreq[getAnk(d.close)]++; });
  stats.open.distribution  = openFreq;
  stats.close.distribution = closeFreq;
  stats.open.mode  = openFreq.indexOf(Math.max(...openFreq));
  stats.close.mode = closeFreq.indexOf(Math.max(...closeFreq));

  let co = 1, cc = 1, mo = 1, mc = 1;
  let od = getAnk(data[0].open), cd = getAnk(data[0].close);
  for (let i = 1; i < data.length; i++) {
    const oD = getAnk(data[i].open), cD = getAnk(data[i].close);
    if (oD === getAnk(data[i-1].open)) { co++; if (co > mo) { mo = co; od = oD; } } else co = 1;
    if (cD === getAnk(data[i-1].close)) { cc++; if (cc > mc) { mc = cc; cd = cD; } } else cc = 1;
  }
  stats.longestStreak.open  = { digit: od, length: mo };
  stats.longestStreak.close = { digit: cd, length: mc };
  const last30 = data.slice(-30);
  const ro = last30.map(d => getAnk(d.open));
  const rc = last30.map(d => getAnk(d.close));
  stats.recentTrend = {
    openAvg:  ro.reduce((a, b) => a + b, 0) / ro.length,
    closeAvg: rc.reduce((a, b) => a + b, 0) / rc.length
  };
  return stats;
};

// ════════════════════════════════════════════════════════════════════════
//  DISPLAY CURRENT STATE (full metadata)
// ════════════════════════════════════════════════════════════════════════
const displayCurrentState = (lastOpen, lastJodi, lastClose) => {
  console.log('\n  📊 CURRENT STATE:');
  console.log('  ' + '─'.repeat(60));
  console.log(`\n     OPEN PANEL: ${lastOpen}`);
  console.log(`        Panel Digit:  ${getPanelDigit(lastOpen)}`);
  console.log(`        Panel Count:  ${getPanelCount(lastOpen)}`);
  console.log(`        Panel Family: ${getPanelFamily(lastOpen)}`);
  console.log(`        Panel Type:   ${getPanelType(lastOpen)}`);
  console.log(`        Cut:          ${getCut(lastOpen)}`);
  console.log(`        CPs:          ${getCPs(lastOpen).join(', ')}`);
  console.log(`\n     JODI: ${lastJodi}`);
  console.log(`        Jodi Farak:   ${getJodiFarak(lastJodi)}`);
  console.log(`        Jodi Berij:   ${getJodiBerij(lastJodi)}`);
  console.log(`        Jodi Family:  ${getJodiFamily(lastJodi)}`);
  console.log(`        Jodi Count:   ${getJodiCount(lastJodi)}`);
  console.log(`        Jodi Red:     ${getJodiRedType(lastJodi)}`);
  console.log(`\n     CLOSE PANEL: ${lastClose}`);
  console.log(`        Panel Digit:  ${getPanelDigit(lastClose)}`);
  console.log(`        Panel Count:  ${getPanelCount(lastClose)}`);
  console.log(`        Panel Family: ${getPanelFamily(lastClose)}`);
  console.log(`        Panel Type:   ${getPanelType(lastClose)}`);
  console.log(`        Cut:          ${getCut(lastClose)}`);
  console.log(`        CPs:          ${getCPs(lastClose).join(', ')}`);
  console.log('  ' + '─'.repeat(60));
};

// ════════════════════════════════════════════════════════════════════════
//  FULL PREDICT
// ════════════════════════════════════════════════════════════════════════
const fullPredict = (data) => {
  const openAnkResult  = scoreAnks(data, 'open');
  const closeAnkResult = scoreAnks(data, 'close');
  const openAnks  = openAnkResult.anks;
  const closeAnks = closeAnkResult.anks;
  const top5Open  = openAnks.slice(0, 5);
  const top5Close = closeAnks.slice(0, 5);

  const jodis = scoreJodis(data, top5Open, top5Close);
  const lastOpen  = data[data.length-1].open;
  const lastClose = data[data.length-1].close;
  const cpOpen  = { cpPanels: [], chainHits: [], bridges: [], cps: getSourceCPs(lastOpen), farak: 0 };
  const cpClose = { cpPanels: [], chainHits: [], bridges: [], cps: getSourceCPs(lastClose), farak: 0 };

  const buildCPPanel = (sourcePatti, targetAnks, role) => {
    const cps = getSourceCPs(sourcePatti);
    const hist = {};
    data.forEach(d => {
      const p = pattiCanonical(d[role]);
      hist[p] = (hist[p]||0) + 1;
    });
    const maxH = Math.max(...Object.values(hist), 1);
    const panels = cps.map(cp => {
      const all = cpToPattis(cp);
      const filtered = targetAnks.length > 0 ? all.filter(x => targetAnks.includes(x.ank)) : all;
      return {
        cp,
        pattis: filtered.map(x => ({ ...x, score:(hist[x.patti]||0)/maxH*100 })).sort((a,b) => b.score - a.score)
      };
    });
    const flat = data.map(d => d[role]);
    const chainHits = new Set();
    for (let i=0; i<flat.length-1; i++) {
      const cpsA = getSourceCPs(flat[i]);
      const cpsB = getSourceCPs(flat[i+1]);
      if (cpsA.some(cp => cps.includes(cp)) && cpsA.some(cp => cpsB.includes(cp)))
        chainHits.add(pattiCanonical(flat[i+1]));
    }
    const srcDigit = sourcePatti.includes('0') ? 0 : Number(sourcePatti[sourcePatti.length-1]);
    const farak = (10 - srcDigit) % 10;
    const bridges = [];
    if (farak > 0) {
      const bFreq = {};
      data.forEach(d => { if (d[role].includes('0')) bFreq[d[role]] = (bFreq[d[role]]||0) + 1; });
      Object.entries(bFreq).sort((a,b)=>b[1]-a[1]).slice(0,4).forEach(([br, freq]) => {
        const dd = br.split('').map(Number);
        dd[dd.indexOf(0)] = farak;
        bridges.push({ bridge:br, cyclePatti: matkaSort(dd), freq });
      });
    }
    return { sourcePatti, cps, cpPanels: panels, farak, bridges, chainHits:[...chainHits] };
  };

  const cpOpenR  = buildCPPanel(lastOpen,  top5Open.map(a=>a.ank),  'open');
  const cpCloseR = buildCPPanel(lastClose, top5Close.map(a=>a.ank), 'close');

  const openCPRepeats  = findCPRepeats(data, top5Open.map(a=>a.ank),  20, 'open');
  const closeCPRepeats = findCPRepeats(data, top5Close.map(a=>a.ank), 20, 'close');
  const openRepeatPanels  = findRepeatPanels(data, top5Open.map(a=>a.ank),  30, 'open');
  const closeRepeatPanels = findRepeatPanels(data, top5Close.map(a=>a.ank), 30, 'close');

  const boostSet = [
    ...cpOpenR.cpPanels.flatMap(c => c.pattis.slice(0,3).map(x=>x.patti)),
    ...cpCloseR.cpPanels.flatMap(c => c.pattis.slice(0,3).map(x=>x.patti)),
  ];
  const openPattis  = scorePattis(data, top5Open.map(a=>a.ank),  'open',  boostSet).slice(0,8);
  const closePattis = scorePattis(data, top5Close.map(a=>a.ank), 'close', boostSet).slice(0,8);
  const panelJodis  = predictJodisFromPanels(data, openPattis, closePattis, top5Open, top5Close);
  const traditionalJodis = jodis.slice(0, 15);
  const maxPanel = Math.max(...panelJodis.map(p => p.score), 1);
  const maxTrad  = Math.max(...traditionalJodis.map(t => t.score), 1);

  const combinedJodis = [];
  const seenJodis = new Set();
  panelJodis.forEach(pj => {
    if (seenJodis.has(pj.jodi)) return;
    seenJodis.add(pj.jodi);
    const trad = traditionalJodis.find(t => t.jodi === pj.jodi);
    const normPanel = pj.score / maxPanel * 100;
    const normTrad  = trad ? (trad.score / maxTrad * 100) : 0;
    const bonus = (pj.openMatch && pj.closeMatch) ? 10 : 0;
    combinedJodis.push({
      jodi: pj.jodi, score: normPanel * 0.6 + normTrad * 0.4 + bonus,
      panelScore: normPanel, traditionalScore: normTrad,
      openDigit: pj.openDigit, closeDigit: pj.closeDigit,
      farak: pj.farak, berij: pj.berij, validated: pj.openMatch && pj.closeMatch
    });
  });
  traditionalJodis.forEach(tj => {
    if (seenJodis.has(tj.jodi)) return;
    seenJodis.add(tj.jodi);
    const normTrad = tj.score / maxTrad * 100;
    combinedJodis.push({
      jodi: tj.jodi, score: normTrad * 0.7,
      panelScore: 0, traditionalScore: normTrad,
      openDigit: Number(tj.jodi[0]), closeDigit: Number(tj.jodi[1]),
      farak: getJodiFarak(tj.jodi), berij: getJodiBerij(tj.jodi),
      validated: false
    });
  });
  combinedJodis.sort((a, b) => b.score - a.score);
  const top10Jodis = combinedJodis.slice(0, 10);

  const allAnks = [0,1,2,3,4,5,6,7,8,9];
  const openPattisFull  = scorePattis(data, allAnks, 'open',  boostSet);
  const closePattisFull = scorePattis(data, allAnks, 'close', boostSet);
  const rebuiltPanels = rebuildPanelsFromJodis(data, top10Jodis, openPattisFull, closePattisFull);

  let openTiers  = buildAnkTiersWithMargins(rebuiltPanels.openAnks);
  let closeTiers = buildAnkTiersWithMargins(rebuiltPanels.closeAnks);
  openTiers  = applyCutInheritance(openTiers);
  closeTiers = applyCutInheritance(closeTiers);

  const openAnkTierMap  = openTiers.tierMap;
  const closeAnkTierMap = closeTiers.tierMap;
  const openStrongAnks  = openTiers.strongList;
  const closeStrongAnks = closeTiers.strongList;

  const openCPValidation  = buildCPPanelValidation(openCPRepeats,  openAnkTierMap,  closeStrongAnks, 'open');
  const closeCPValidation = buildCPPanelValidation(closeCPRepeats, closeAnkTierMap, openStrongAnks,  'close');

  const openConfirmedSet  = new Set(openCPValidation.flatMap(v => v.confirmedPanels.map(p => p.patti)));
  const openStrongSet     = new Set(openCPValidation.flatMap(v => v.strongPanels.map(p => p.patti)));
  const closeConfirmedSet = new Set(closeCPValidation.flatMap(v => v.confirmedPanels.map(p => p.patti)));
  const closeStrongSet    = new Set(closeCPValidation.flatMap(v => v.strongPanels.map(p => p.patti)));

  const confirmedOpenMap  = new Map();
  openCPValidation.forEach(v => v.confirmedPanels.forEach(p => confirmedOpenMap.set(p.patti, { ...p, cp: v.cp })));
  const confirmedCloseMap = new Map();
  closeCPValidation.forEach(v => v.confirmedPanels.forEach(p => confirmedCloseMap.set(p.patti, { ...p, cp: v.cp })));
  const doubleConfirmed = [...confirmedOpenMap.entries()]
    .filter(([patti]) => confirmedCloseMap.has(patti))
    .map(([patti, info]) => ({ patti, ank: info.ank, cpOpen: info.cp, cpClose: confirmedCloseMap.get(patti).cp }));

  const finalPanelJodis = predictJodisFromPanels(
    data, rebuiltPanels.openPattis, rebuiltPanels.closePattis,
    rebuiltPanels.openAnks.slice(0, 5), rebuiltPanels.closeAnks.slice(0, 5)
  );
  const maxFinalPanel = Math.max(...finalPanelJodis.map(p => p.score), 1);
  const maxCombined   = Math.max(...combinedJodis.map(c => c.score), 1);
  const finalCombined = [];
  const finalSeen = new Set();
  finalPanelJodis.forEach(pj => {
    if (finalSeen.has(pj.jodi)) return;
    finalSeen.add(pj.jodi);
    const trad = traditionalJodis.find(t => t.jodi === pj.jodi);
    const origScore = combinedJodis.find(c => c.jodi === pj.jodi)?.score || 0;
    const normPanel = pj.score / maxFinalPanel * 100;
    const normOrig  = origScore / maxCombined * 100;
    const normTrad  = trad ? (trad.score / maxTrad * 100) : 0;
    const bonus = (pj.openMatch && pj.closeMatch) ? 15 : 0;
    finalCombined.push({
      jodi: pj.jodi, score: normPanel * 0.4 + normOrig * 0.3 + normTrad * 0.3 + bonus,
      panelScore: normPanel, traditionalScore: normTrad,
      openDigit: pj.openDigit, closeDigit: pj.closeDigit,
      farak: pj.farak, berij: pj.berij,
      validated: pj.openMatch && pj.closeMatch, fromRebuild: true
    });
  });
  top10Jodis.forEach(j => {
    if (!finalSeen.has(j.jodi) && finalCombined.length < 10) {
      finalSeen.add(j.jodi);
      finalCombined.push({ ...j, fromRebuild: false });
    }
  });
  finalCombined.sort((a, b) => b.score - a.score);
  const finalTop10 = finalCombined.slice(0, 10);

  const cpOpenSet = new Map(), cpCloseSet = new Map();
  cpOpenR.cpPanels.forEach(item => item.pattis.forEach(x => {
    cpOpenSet.set(x.patti, (cpOpenSet.get(x.patti)||0) + x.score + 30);
  }));
  cpCloseR.cpPanels.forEach(item => item.pattis.forEach(x => {
    cpCloseSet.set(x.patti, (cpCloseSet.get(x.patti)||0) + x.score + 30);
  }));
  const cpRepeatOpenMap  = new Map();
  const cpRepeatCloseMap = new Map();
  openCPRepeats.forEach(cpData => {
    cpToPattis(cpData.cp).forEach(p => {
      if (top5Open.some(a => a.ank === p.ank))
        cpRepeatOpenMap.set(p.patti, Math.max(cpRepeatOpenMap.get(p.patti)||0, cpData.score));
    });
  });
  closeCPRepeats.forEach(cpData => {
    cpToPattis(cpData.cp).forEach(p => {
      if (top5Close.some(a => a.ank === p.ank))
        cpRepeatCloseMap.set(p.patti, Math.max(cpRepeatCloseMap.get(p.patti)||0, cpData.score));
    });
  });
  const chainOpenSet  = new Set(cpOpenR.chainHits);
  const chainCloseSet = new Set(cpCloseR.chainHits);
  const cycleOpenSet  = new Set(cpOpenR.bridges.map(b => b.cyclePatti));
  const cycleCloseSet = new Set(cpCloseR.bridges.map(b => b.cyclePatti));

  const openFinalAll = scorePattis(data, top5Open.map(a => a.ank), 'open', []).map(p => {
    const cp = pattiCanonical(p.patti);
    const ankCheckBoost = openConfirmedSet.has(p.patti) ? 8 : openStrongSet.has(p.patti) ? 3 : 0;
    return {
      patti: p.patti, ank: p.ank,
      score: p.score*0.35 + (cpOpenSet.get(cp)||0)*0.25
           + (chainOpenSet.has(cp)?20:0)*0.15
           + (cycleOpenSet.has(cp)?10:0)*0.10
           + (cpRepeatOpenMap.get(p.patti)||0)*0.15
           + ankCheckBoost,
      repeatScore: cpRepeatOpenMap.get(p.patti) || 0,
      ankCheckBoost
    };
  }).sort((a,b) => b.score - a.score);

  const closeFinalAll = scorePattis(data, top5Close.map(a => a.ank), 'close', []).map(p => {
    const cp = pattiCanonical(p.patti);
    const ankCheckBoost = closeConfirmedSet.has(p.patti) ? 8 : closeStrongSet.has(p.patti) ? 3 : 0;
    return {
      patti: p.patti, ank: p.ank,
      score: p.score*0.35 + (cpCloseSet.get(cp)||0)*0.25
           + (chainCloseSet.has(cp)?20:0)*0.15
           + (cycleCloseSet.has(cp)?10:0)*0.10
           + (cpRepeatCloseMap.get(p.patti)||0)*0.15
           + ankCheckBoost,
      repeatScore: cpRepeatCloseMap.get(p.patti) || 0,
      ankCheckBoost
    };
  }).sort((a,b) => b.score - a.score);

  // SANGAM
  const openStrongPattis  = openFinalAll.filter(p => isStrongTier(openTiers.tierMap[p.ank]  || 'NORMAL')).sort((a, b) => b.score - a.score);
  const closeStrongPattis = closeFinalAll.filter(p => isStrongTier(closeTiers.tierMap[p.ank] || 'NORMAL')).sort((a, b) => b.score - a.score);
  const openStrongAnkList  = openTiers.strongList;
  const closeStrongAnkList = closeTiers.strongList;

  const sangamFull = [];
  if (openStrongPattis.length > 0 && closeStrongPattis.length > 0) {
    const combos = [];
    openStrongPattis.forEach(op => {
      closeStrongPattis.forEach(cp => {
        combos.push({ openPatti: op.patti, closePatti: cp.patti, oAnk: op.ank, cAnk: cp.ank, score: op.score + cp.score });
      });
    });
    combos.sort((a, b) => b.score - a.score);
    sangamFull.push(...combos.slice(0, 4));
  }
  const sangamHalf1 = [];
  const sangamHalf2 = [];
  if (openStrongPattis.length > 0 && closeStrongAnkList.length > 0) {
    openStrongPattis.slice(0, 2).forEach(op => {
      sangamHalf1.push({ openPatti: op.patti, closeAnk: closeStrongAnkList[0], oAnk: op.ank, score: op.score });
    });
  }
  if (openStrongAnkList.length > 0 && closeStrongPattis.length > 0) {
    closeStrongPattis.slice(0, 2).forEach(cp => {
      sangamHalf2.push({ openAnk: openStrongAnkList[0], closePatti: cp.patti, cAnk: cp.ank, score: cp.score });
    });
  }
  const sangamHalf1Fallback = [];
  const sangamHalf2Fallback = [];
  if (sangamFull.length === 0) {
    const openNormalPattis  = openFinalAll.filter(p => !isStrongTier(openTiers.tierMap[p.ank]  || 'NORMAL')).sort((a, b) => b.score - a.score);
    const closeNormalPattis = closeFinalAll.filter(p => !isStrongTier(closeTiers.tierMap[p.ank] || 'NORMAL')).sort((a, b) => b.score - a.score);
    const openNormalAnkList  = rebuiltPanels.openAnks.filter(a => !isStrongTier(openTiers.tierMap[a.ank]  || 'NORMAL')).map(a => a.ank);
    const closeNormalAnkList = rebuiltPanels.closeAnks.filter(a => !isStrongTier(closeTiers.tierMap[a.ank] || 'NORMAL')).map(a => a.ank);
    if (openNormalPattis.length > 0 && closeNormalAnkList.length > 0) {
      openNormalPattis.slice(0, 2).forEach(op => {
        sangamHalf1Fallback.push({ openPatti: op.patti, closeAnk: closeNormalAnkList[0], oAnk: op.ank, score: op.score });
      });
    }
    if (openNormalAnkList.length > 0 && closeNormalPattis.length > 0) {
      closeNormalPattis.slice(0, 2).forEach(cp => {
        sangamHalf2Fallback.push({ openAnk: openNormalAnkList[0], closePatti: cp.patti, cAnk: cp.ank, score: cp.score });
      });
    }
  }

  return {
    openAnks, closeAnks, top5Open, top5Close,
    openAnkResult, closeAnkResult,
    jodis, cpOpen: cpOpenR, cpClose: cpCloseR,
    openCPRepeats, closeCPRepeats,
    openRepeatPanels, closeRepeatPanels,
    openCPValidation, closeCPValidation, doubleConfirmed,
    openFinal: openFinalAll.slice(0, 8),
    closeFinal: closeFinalAll.slice(0, 8),
    openFinalAll, closeFinalAll,
    rebuiltPanels, finalTop10, finalCombined,
    openTiers, closeTiers,

    sections: {
      rebuilt: {
        openPattis:  rebuiltPanels.openPattis,
        closePattis: rebuiltPanels.closePattis,
        openAnks:    rebuiltPanels.openAnks.slice(0, 5),
        closeAnks:   rebuiltPanels.closeAnks.slice(0, 5),
        openStrongAnks:      openTiers.strongList,
        closeStrongAnks:     closeTiers.strongList,
        openBorderlineAnks:  openTiers.borderlineList,
        closeBorderlineAnks: closeTiers.borderlineList,
        openConfidence:  openTiers.confidence,
        closeConfidence: closeTiers.confidence,
        openRegime:  openAnkResult.regime,
        closeRegime: closeAnkResult.regime
      },
      original: { openPattis: openFinalAll.slice(0, 8), closePattis: closeFinalAll.slice(0, 8), openAnks: top5Open, closeAnks: top5Close },
      cp:    { openPattis: cpOpenR.cpPanels.flatMap(p => p.pattis), closePattis: cpCloseR.cpPanels.flatMap(p => p.pattis) },
      chain: { openHits: cpOpenR.chainHits, closeHits: cpCloseR.chainHits },
      cycle: { openPattis: cpOpenR.bridges.map(b => b.cyclePatti), closePattis: cpCloseR.bridges.map(b => b.cyclePatti) },
      jodis: finalTop10,
      sangam: { full: sangamFull, half1: sangamHalf1, half2: sangamHalf2,
                half1Fallback: sangamHalf1Fallback, half2Fallback: sangamHalf2Fallback },
    }
  };
};

// ════════════════════════════════════════════════════════════════════════
//  BACKTEST
// ════════════════════════════════════════════════════════════════════════
const runBacktestByDay = (allData, options = {}) => {
  const { minHistory = 50, maxTests = 100, progress = true, days = null } = options;
  const allowedDays = days && days.length > 0 ? new Set(days) : null;
  const testIndices = [];
  for (let i = allData.length - 1; i >= minHistory && testIndices.length < maxTests; i--) {
    const d = allData[i];
    if (d.day === null || d.day === undefined) continue;
    const dayName = DAY_NAMES[d.day];
    if (!dayName) continue;
    if (allowedDays && !allowedDays.has(dayName)) continue;
    testIndices.push(i);
  }
  testIndices.reverse();

  const blank = () => ({
    total: 0, openPanelStrict: 0, closePanelStrict: 0,
    openAnkStrict: 0, closeAnkStrict: 0,
    openStrongHit: 0, closeStrongHit: 0, jodiHit: 0,
    sangamFullTop1Hit: 0, sangamFullTop4Any: 0, sangamHalfAny: 0,
    openStrongHighConfTot: 0, openStrongHighConfHit: 0,
    openStrongLowConfTot: 0,  openStrongLowConfHit: 0,
    closeStrongHighConfTot: 0, closeStrongHighConfHit: 0,
    closeStrongLowConfTot: 0,  closeStrongLowConfHit: 0,
  });
  const stats = {};
  DAY_NAMES.forEach(d => { stats[d] = blank(); });
  let skippedNoDay = 0;

  for (let k = 0; k < testIndices.length; k++) {
    const i = testIndices[k];
    const actual = allData[i];
    if (actual.day === null || actual.day === undefined) { skippedNoDay++; continue; }
    const dayName = DAY_NAMES[actual.day];
    if (!dayName) { skippedNoDay++; continue; }

    const trainData = allData.slice(0, i);
    const pred = fullPredict(trainData);
    const s = pred.sections;

    const actualOpenAnk  = getAnk(actual.open);
    const actualCloseAnk = getAnk(actual.close);
    const rebuiltOpenPattiSet  = new Set(s.rebuilt.openPattis.map(p => p.patti));
    const rebuiltClosePattiSet = new Set(s.rebuilt.closePattis.map(p => p.patti));
    const rebuiltOpenAnkSet    = new Set(s.rebuilt.openAnks.map(a => a.ank));
    const rebuiltCloseAnkSet   = new Set(s.rebuilt.closeAnks.map(a => a.ank));
    const rebuiltOpenStrongSet = new Set(s.rebuilt.openStrongAnks);
    const rebuiltCloseStrongSet = new Set(s.rebuilt.closeStrongAnks);
    const jodiSet = new Set(s.jodis.map(j => j.jodi));

    const st = stats[dayName];
    st.total++;
    if (rebuiltOpenPattiSet.has(actual.open))         st.openPanelStrict++;
    if (rebuiltClosePattiSet.has(actual.close))       st.closePanelStrict++;
    if (rebuiltOpenAnkSet.has(actualOpenAnk))         st.openAnkStrict++;
    if (rebuiltCloseAnkSet.has(actualCloseAnk))       st.closeAnkStrict++;
    if (rebuiltOpenStrongSet.has(actualOpenAnk))      st.openStrongHit++;
    if (rebuiltCloseStrongSet.has(actualCloseAnk))    st.closeStrongHit++;
    if (jodiSet.has(actual.jodi))                     st.jodiHit++;

    const full = s.sangam.full;
    if (full.length > 0 && full[0].openPatti === actual.open && full[0].closePatti === actual.close) st.sangamFullTop1Hit++;
    if (full.some(p => p.openPatti === actual.open && p.closePatti === actual.close))              st.sangamFullTop4Any++;
    const halfHit =
      s.sangam.half1.some(p => p.openPatti === actual.open && p.closeAnk === actualCloseAnk) ||
      s.sangam.half2.some(p => p.openAnk === actualOpenAnk && p.closePatti === actual.close) ||
      s.sangam.half1Fallback.some(p => p.openPatti === actual.open && p.closeAnk === actualCloseAnk) ||
      s.sangam.half2Fallback.some(p => p.openAnk === actualOpenAnk && p.closePatti === actual.close);
    if (halfHit) st.sangamHalfAny++;

    const openHighConf = s.rebuilt.openConfidence === 'HIGH';
    if (openHighConf) { st.openStrongHighConfTot++; if (rebuiltOpenStrongSet.has(actualOpenAnk)) st.openStrongHighConfHit++; }
    else              { st.openStrongLowConfTot++;  if (rebuiltOpenStrongSet.has(actualOpenAnk)) st.openStrongLowConfHit++; }
    const closeHighConf = s.rebuilt.closeConfidence === 'HIGH';
    if (closeHighConf) { st.closeStrongHighConfTot++; if (rebuiltCloseStrongSet.has(actualCloseAnk)) st.closeStrongHighConfHit++; }
    else               { st.closeStrongLowConfTot++;  if (rebuiltCloseStrongSet.has(actualCloseAnk)) st.closeStrongLowConfHit++; }

    if (progress && (k + 1) % 10 === 0) process.stderr.write('\r  Backtest: ' + (k + 1) + '/' + testIndices.length + ' done   ');
  }
  if (progress) process.stderr.write('\r  Backtest: ' + testIndices.length + '/' + testIndices.length + ' done   \n');

  const actualTested = DAY_NAMES.reduce((s, d) => s + stats[d].total, 0);
  return { stats, requested: testIndices.length, tested: actualTested, skippedNoDay, minHistory, days: allowedDays ? [...allowedDays] : null };
};

const pct = (n, t) => t > 0 ? (n/t*100).toFixed(1) + '%' : '-';

const printBacktest = (result) => {
  const { stats, tested, requested, skippedNoDay, minHistory, days } = result;
  const LINE = '═'.repeat(84);
  console.log('\n' + LINE);
  console.log('  DAY-BASED BACKTEST');
  console.log('  min history: ' + minHistory + '   requested: ' + requested + '   tested: ' + tested +
              '   day filter: ' + (days ? days.join(',') : 'all') +
              (skippedNoDay > 0 ? '   skipped no-day: ' + skippedNoDay : ''));
  console.log(LINE);
  if (tested === 0) { console.log('\n  No testable draws.\n'); return; }

  const pad = (s, w) => String(s).padStart(w);
  const T = {};
  ['total','openPanelStrict','closePanelStrict','openAnkStrict','closeAnkStrict',
   'openStrongHit','closeStrongHit','jodiHit',
   'sangamFullTop1Hit','sangamFullTop4Any','sangamHalfAny',
   'openStrongHighConfTot','openStrongHighConfHit','openStrongLowConfTot','openStrongLowConfHit',
   'closeStrongHighConfTot','closeStrongHighConfHit','closeStrongLowConfTot','closeStrongLowConfHit']
    .forEach(k => T[k] = 0);
  DAY_NAMES.forEach(d => { const s = stats[d]; if (s.total === 0) return; Object.keys(T).forEach(k => { T[k] += s[k]; }); });

  console.log('\n  PRIMARY');
  console.log('  ┌──────┬───────┬────────────┬────────────┬────────────┬────────────┬─────────┐');
  console.log('  │ DAY  │ TESTS │ OPEN-PNL   │ CLOSE-PNL  │ OPEN-ANK   │ CLOSE-ANK  │ JODI    │');
  console.log('  ├──────┼───────┼────────────┼────────────┼────────────┼────────────┼─────────┤');
  DAY_NAMES.forEach(d => {
    const s = stats[d]; if (s.total === 0) return;
    console.log('  │ ' + d.padEnd(4) + ' │ ' + pad(s.total, 5) + ' │ ' +
      pad(s.openPanelStrict + '/' + s.total, 10) + ' │ ' +
      pad(s.closePanelStrict + '/' + s.total, 10) + ' │ ' +
      pad(s.openAnkStrict + '/' + s.total, 10) + ' │ ' +
      pad(s.closeAnkStrict + '/' + s.total, 10) + ' │ ' +
      pad(s.jodiHit + '/' + s.total, 7) + ' │');
  });
  console.log('  ├──────┼───────┼────────────┼────────────┼────────────┼────────────┼─────────┤');
  console.log('  │ TOT  │ ' + pad(T.total, 5) + ' │ ' +
    pad(T.openPanelStrict + '/' + T.total, 10) + ' │ ' +
    pad(T.closePanelStrict + '/' + T.total, 10) + ' │ ' +
    pad(T.openAnkStrict + '/' + T.total, 10) + ' │ ' +
    pad(T.closeAnkStrict + '/' + T.total, 10) + ' │ ' +
    pad(T.jodiHit + '/' + T.total, 7) + ' │');
  console.log('  └──────┴───────┴────────────┴────────────┴────────────┴────────────┴─────────┘');

  console.log('\n  SANGAM  (STRONG-tier intersection)');
  console.log('  ' + '─'.repeat(66));
  console.log('  Full Sangam Top-1 hit:   ' + pct(T.sangamFullTop1Hit, T.total) + '   (' + T.sangamFullTop1Hit + '/' + T.total + ')');
  console.log('  Full Sangam Top-4 any:   ' + pct(T.sangamFullTop4Any, T.total) + '   (' + T.sangamFullTop4Any + '/' + T.total + ')');
  console.log('  Half Sangam any:         ' + pct(T.sangamHalfAny, T.total) + '   (' + T.sangamHalfAny + '/' + T.total + ')');

  console.log('\n  STRONG-ANK (top-2 + cuts, with margin confidence):');
  console.log('  ' + '─'.repeat(66));
  console.log('  OPEN  STRONG hit: ' + pct(T.openStrongHit, T.total) + '   (' + T.openStrongHit + '/' + T.total + ')');
  console.log('    HIGH conf: ' + pct(T.openStrongHighConfHit, T.openStrongHighConfTot) + '   (' + T.openStrongHighConfHit + '/' + T.openStrongHighConfTot + ')');
  console.log('    LOW  conf: ' + pct(T.openStrongLowConfHit, T.openStrongLowConfTot) + '   (' + T.openStrongLowConfHit + '/' + T.openStrongLowConfTot + ')');
  const openLift = T.openStrongHighConfTot > 0 && T.openStrongLowConfTot > 0
    ? ((T.openStrongHighConfHit / T.openStrongHighConfTot) - (T.openStrongLowConfHit / T.openStrongLowConfTot)) * 100 : 0;
  console.log('    HIGH-vs-LOW lift: ' + (openLift >= 0 ? '+' : '') + openLift.toFixed(1) + 'pp  ' +
              (openLift >= 0 ? SYMBOLS.up + ' predictive' : SYMBOLS.down + ' anti-predictive'));
  console.log('  CLOSE STRONG hit: ' + pct(T.closeStrongHit, T.total) + '   (' + T.closeStrongHit + '/' + T.total + ')');
  console.log('    HIGH conf: ' + pct(T.closeStrongHighConfHit, T.closeStrongHighConfTot) + '   (' + T.closeStrongHighConfHit + '/' + T.closeStrongHighConfTot + ')');
  console.log('    LOW  conf: ' + pct(T.closeStrongLowConfHit, T.closeStrongLowConfTot) + '   (' + T.closeStrongLowConfHit + '/' + T.closeStrongLowConfTot + ')');
  const closeLift = T.closeStrongHighConfTot > 0 && T.closeStrongLowConfTot > 0
    ? ((T.closeStrongHighConfHit / T.closeStrongHighConfTot) - (T.closeStrongLowConfHit / T.closeStrongLowConfTot)) * 100 : 0;
  console.log('    HIGH-vs-LOW lift: ' + (closeLift >= 0 ? '+' : '') + closeLift.toFixed(1) + 'pp  ' +
              (closeLift >= 0 ? SYMBOLS.up + ' predictive' : SYMBOLS.down + ' anti-predictive'));

  const thin = DAY_NAMES.filter(d => stats[d].total > 0 && stats[d].total < 20);
  if (thin.length > 0) console.log('\n  ⚠ Small per-day sample: ' + thin.map(d => d + '=' + stats[d].total).join(', '));
  console.log('\n' + LINE + '\n');
};

// ════════════════════════════════════════════════════════════════════════
//  MAIN REPORT
// ════════════════════════════════════════════════════════════════════════
const run = (filePath, daysLimit) => {
  const html  = fs.readFileSync(filePath,'utf-8');
  const all   = validateData(parse(html));
  const name  = path.basename(filePath, path.extname(filePath)).toUpperCase();
  const today = new Date().toLocaleDateString('en-GB');
  const LINE  = '═'.repeat(70);
  const startTime = Date.now();

  if (all.length < 20) { console.log('Not enough data (need 20+ draws)'); return; }

  const liveBanner = getLiveBannerResult(html);
  if (liveBanner && all.length > 0) {
    const lastRow = all[all.length - 1];
    const bannerMatch = lastRow.open === liveBanner.open && lastRow.jodi === liveBanner.jodi && lastRow.close === liveBanner.close;
    if (!bannerMatch) console.log('\n  ⚠️  WARNING: Live banner does not match last table row.');
  }

  const data = (daysLimit && daysLimit>0 && daysLimit<all.length) ? all.slice(-daysLimit) : all;
  const P = fullPredict(data);
  const { cpOpen, cpClose, openCPRepeats, closeCPRepeats,
          openRepeatPanels, closeRepeatPanels,
          openCPValidation, closeCPValidation, doubleConfirmed,
          openFinal, closeFinal, openFinalAll, closeFinalAll,
          rebuiltPanels, finalTop10, openTiers, closeTiers, openAnkResult, closeAnkResult } = P;
  const s = P.sections;

  const bt = backtestCyclePatti(data, 6, 6);
  const stats = generateStats(data);

  // Pattern learner
  const learner = new PatternLearner(5, 0.9);
  learner.learn(data);
  const recentJodis = data.slice(-5).map(d => d.jodi);
  const patternPreds = learner.predict(recentJodis);

  console.log('\n' + LINE);
  console.log('  ' + name + '  \u2014  ' + today + '  (using ' + data.length + ' of ' + all.length + ' draws)');
  console.log(LINE);
  console.log('  LEGEND  ' + SYMBOLS.strongStar + ' strong ank   ' + SYMBOLS.doubleStar + ' confirmed both sides   ' +
              SYMBOLS.repeatArrow + ' repeat   ' + SYMBOLS.bridgeArrow + ' bridge   ' + SYMBOLS.fromJodi + ' from jodi');
  console.log('  SIGNAL: REPEAT_BOOST=' + REPEAT_BOOST + ' (reduced open-ank repeat weighting)');
  console.log('  SIGNAL: ANK_STRONG_THRESHOLD=' + ANK_STRONG_THRESHOLD + ' (top-anks below this demoted)');
  console.log('  SIGNAL: cut-of-STRONG inherits STRONG (CUT_MAP 0↔5, 1↔6, 2↔7, 3↔8, 4↔9)');

  const lastOpen  = data[data.length - 1].open;
  const lastJodi  = data[data.length - 1].jodi;
  const lastClose = data[data.length - 1].close;
  displayCurrentState(lastOpen, lastJodi, lastClose);

  // Top anks
  const showAnkBlock = (title, tiers, ankResult, repeatForced) => {
    console.log('\n     ' + title + '  [regime=' + ankResult.regime +
                ', H=' + ankResult.entropy.toFixed(2) + ', conf=' + tiers.confidence + ']' +
                (repeatForced ? '  (' + SYMBOLS.repeatArrow + ' repeat forced to top)' : ''));
    tiers.margins.forEach(m => {
      const tier = tiers.tierMap[m.ank];
      const isInherited = tiers.inheritedList && tiers.inheritedList.includes(m.ank);
      let tag;
      if (tier === 'STRONG') tag = isInherited ? '[STRONG-inherited]' : '[' + SYMBOLS.strongStar + ' STRONG]';
      else if (tier === 'STRONG_BORDERLINE') tag = '[STRONG*]';
      else if (tier === 'BORDERLINE') tag = '[BORDERLINE]';
      else tag = '[NORMAL]';
      const margin = m.marginToNext > 0 ? '  margin→' + m.marginToNext.toFixed(1) : '';
      const repeatMark = (m.components.repeatBonus > 0) ? ' ' + SYMBOLS.repeatArrow + ' repeat' : '';
      console.log('       ' + m.rank + '. Ank ' + m.ank + '  score ' + m.score.toFixed(1) + '  ' + tag + margin + repeatMark);
    });
  };

  console.log('\n  🎯 TOP ANK  (top-2 + cuts = STRONG; threshold=' + ANK_STRONG_THRESHOLD + '):');
  showAnkBlock('Open:',  openTiers,  openAnkResult,  rebuiltPanels.repeatForced);
  showAnkBlock('Close:', closeTiers, closeAnkResult, false);
  console.log('\n     Margin analysis:');
  console.log('       Open  : rank1→2 = ' + openTiers.margin12.toFixed(1) + '   rank2→3 = ' + openTiers.margin23.toFixed(1));
  console.log('       Close : rank1→2 = ' + closeTiers.margin12.toFixed(1) + '   rank2→3 = ' + closeTiers.margin23.toFixed(1));
  if (openTiers.inheritedList && openTiers.inheritedList.length > 0)
    console.log('       Open inherited via cut: ' + openTiers.inheritedList.join(', '));
  if (closeTiers.inheritedList && closeTiers.inheritedList.length > 0)
    console.log('       Close inherited via cut: ' + closeTiers.inheritedList.join(', '));

  // Pattern predictions
  console.log('\n  🧠 PATTERN PREDICTIONS (5-jodi sequence):');
  console.log('     Last 5 jodis: ' + recentJodis.join(' → '));
  if (patternPreds && patternPreds.length > 0) {
    console.log('     Top predictions:');
    patternPreds.slice(0, 3).forEach((p, i) => {
      console.log('       ' + (i + 1) + '. Jodi ' + p.jodi + '   confidence=' + p.confidence.toFixed(1) + '%   (' + p.occurrences + ' occurrences)');
    });
  } else {
    console.log('     (no pattern match for current sequence — model has no data for this context)');
  }

  // Top jodis
  const jodiTierFn = jodi => {
    const oTier = openTiers.tierMap[Number(jodi[0])];
    const cTier = closeTiers.tierMap[Number(jodi[1])];
    return (isStrongTier(oTier) && isStrongTier(cTier)) ? 'STRONG' : 'NORMAL';
  };
  console.log('\n  🎯 TOP 10 JODIS:');
  finalTop10.forEach((j, idx) => {
    const indicator = j.validated ? ' ✓' : '';
    const fromRebuild = j.fromRebuild ? ' ' + SYMBOLS.fromJodi : '';
    const status = j.validated ? 'VALID' : 'PENDING';
    const tier = jodiTierFn(j.jodi);
    console.log(`     ${(idx+1).toString().padStart(2)}. Jodi ${j.jodi}   score=${j.score.toFixed(1)} (panel=${j.panelScore.toFixed(1)}, trad=${j.traditionalScore.toFixed(1)})   farak=${j.farak} berij=${j.berij}   ${status}${indicator}${fromRebuild}  [${tier}]`);
  });

  // Sangam
  console.log('\n  🎯 SANGAM RECOMMENDATIONS  (STRONG-tier only):');
  const jodiLookup = {};
  finalTop10.forEach(j => {
    jodiLookup[j.jodi] = {
      validated: j.validated,
      tier: (isStrongTier(openTiers.tierMap[Number(j.jodi[0])]) && isStrongTier(closeTiers.tierMap[Number(j.jodi[1])])) ? 'STRONG' : 'NORMAL'
    };
  });
  const annotateJodi = (oAnk, cAnk) => {
    const entry = jodiLookup[String(oAnk) + String(cAnk)];
    if (!entry) return '[Jodi: not in Top 10]';
    if (entry.validated) return '[Jodi: VALID ✓]';
    if (entry.tier === 'STRONG') return '[Jodi: STRONG]';
    return '[Jodi: PENDING]';
  };

  if (s.sangam.full.length === 0 && s.sangam.half1Fallback.length === 0 && s.sangam.half2Fallback.length === 0) {
    console.log('     ⚠️  No STRONG candidates and no fallback available this run');
  } else if (s.sangam.full.length === 0) {
    console.log('     ⚠️  Not enough STRONG candidates this run');
    console.log('\n  🔸 HALF SANGAM — NORMAL-TIER FALLBACK:');
    s.sangam.half1Fallback.forEach((p, i) => {
      console.log('       ' + (i + 1) + '. ' + p.openPatti + '-' + p.closeAnk + '   patti score=' + p.score.toFixed(1) + '   ' + annotateJodi(p.oAnk, p.closeAnk));
    });
    s.sangam.half2Fallback.forEach((p, i) => {
      console.log('       ' + (i + 1) + '. ' + p.openAnk + '-' + p.closePatti + '   patti score=' + p.score.toFixed(1) + '   ' + annotateJodi(p.openAnk, p.cAnk));
    });
  } else {
    console.log('     Full Sangam (Open-Close):');
    s.sangam.full.forEach((p, i) => {
      console.log('       ' + (i + 1) + '. ' + p.openPatti + '-' + p.closePatti + '   combined score=' + p.score.toFixed(1) + '   ' + annotateJodi(p.oAnk, p.cAnk));
    });
    if (s.sangam.half1.length > 0) {
      console.log('     Half Sangam (Open Patti + Close Ank):');
      s.sangam.half1.forEach((p, i) => {
        console.log('       ' + (i + 1) + '. ' + p.openPatti + '-' + p.closeAnk + '   patti score=' + p.score.toFixed(1) + '   ' + annotateJodi(p.oAnk, p.closeAnk));
      });
    }
    if (s.sangam.half2.length > 0) {
      console.log('     Half Sangam (Open Ank + Close Patti):');
      s.sangam.half2.forEach((p, i) => {
        console.log('       ' + (i + 1) + '. ' + p.openAnk + '-' + p.closePatti + '   patti score=' + p.score.toFixed(1) + '   ' + annotateJodi(p.openAnk, p.cAnk));
      });
    }
  }

  // CP validation
  if (openCPValidation.length > 0 || closeCPValidation.length > 0) {
    console.log('\n  ' + SYMBOLS.doubleStar + '  CP → PANEL → STRONG ANK VALIDATION');
    console.log('  ' + '─'.repeat(66));
    const showCP = (title, validation) => {
      if (validation.length === 0) return;
      console.log('  ' + title);
      validation.forEach(v => {
        const strongStr = v.strongPanels.length > 0 ? v.strongPanels.map(p => `${p.patti}(${p.ank})`).join(', ') : '(none)';
        const confStr = v.confirmedPanels.length > 0 ? v.confirmedPanels.map(p => `${p.patti}(${p.ank})${SYMBOLS.strongStar}`).join(', ') : '(none)';
        console.log(`    CP ${v.cp}  [freq=${v.frequency} score=${v.score.toFixed(1)}]  strong: ${strongStr}  confirmed: ${confStr}`);
      });
    };
    showCP('OPEN',  openCPValidation);
    showCP('CLOSE', closeCPValidation);
    if (doubleConfirmed.length > 0) {
      console.log('\n  ' + SYMBOLS.doubleStar + '  DOUBLE-CONFIRMED:');
      doubleConfirmed.forEach(dc => console.log(`      ${dc.patti} (ank ${dc.ank})  open CP ${dc.cpOpen} + close CP ${dc.cpClose}`));
    }
  }

  // Repeat panels
  if (openRepeatPanels.length > 0 || closeRepeatPanels.length > 0) {
    console.log('\n  🔁 REPEAT PANELS (exact patti repeats in last 30):');
    if (openRepeatPanels.length > 0) {
      console.log('    Open:');
      openRepeatPanels.slice(0, 5).forEach(r => {
        console.log('      ' + r.patti + '   ank=' + r.ank + '   freq=' + r.frequency + 'x   lastGap=' + r.lastGap + '   score=' + r.score.toFixed(1));
      });
    }
    if (closeRepeatPanels.length > 0) {
      console.log('    Close:');
      closeRepeatPanels.slice(0, 5).forEach(r => {
        console.log('      ' + r.patti + '   ank=' + r.ank + '   freq=' + r.frequency + 'x   lastGap=' + r.lastGap + '   score=' + r.score.toFixed(1));
      });
    }
  }

  // Rebuilt panels
  console.log('\n  📋 REBUILT PANELS:');
  console.log('     Open:');
  rebuiltPanels.openPattis.slice(0,5).forEach((p, idx) => {
    const tier = openTiers.tierMap[p.ank] || 'NORMAL';
    console.log('          ' + (idx+1) + '. ' + p.patti + ' (ank=' + p.ank + ', score=' + p.score.toFixed(1) + ')  [' + tier + ']');
  });
  console.log('     Close:');
  rebuiltPanels.closePattis.slice(0,5).forEach((p, idx) => {
    const tier = closeTiers.tierMap[p.ank] || 'NORMAL';
    console.log('          ' + (idx+1) + '. ' + p.patti + ' (ank=' + p.ank + ', score=' + p.score.toFixed(1) + ')  [' + tier + ']');
  });

  // Original panels
  console.log('\n  PANEL   Open (after CP boost):');
  openFinal.forEach((p, idx) => {
    const boost = p.ankCheckBoost > 0 ? ' ' + SYMBOLS.strongStar + '+' + p.ankCheckBoost : '';
    console.log('          ' + (idx+1) + '. ' + p.patti + ' (ank=' + p.ank + ', score=' + p.score.toFixed(1) + getRepeatIndicator(p.repeatScore) + boost + ')');
  });
  console.log('          Close (after CP boost):');
  closeFinal.forEach((p, idx) => {
    const boost = p.ankCheckBoost > 0 ? ' ' + SYMBOLS.strongStar + '+' + p.ankCheckBoost : '';
    console.log('          ' + (idx+1) + '. ' + p.patti + ' (ank=' + p.ank + ', score=' + p.score.toFixed(1) + getRepeatIndicator(p.repeatScore) + boost + ')');
  });

  // CP repeats
  const cpTierFn = score => score > 50 ? 'STRONG' : 'NORMAL';
  if (openCPRepeats.length > 0 || closeCPRepeats.length > 0) {
    console.log('\n  CP REPEATS:');
    if (openCPRepeats.length > 0) {
      console.log('    Open CPs:');
      openCPRepeats.slice(0,3).forEach(cpData => console.log('      CP ' + cpData.cp + ' (freq=' + cpData.frequency + ', score=' + cpData.score.toFixed(1) + ')  [' + cpTierFn(cpData.score) + ']'));
    }
    if (closeCPRepeats.length > 0) {
      console.log('    Close CPs:');
      closeCPRepeats.slice(0,3).forEach(cpData => console.log('      CP ' + cpData.cp + ' (freq=' + cpData.frequency + ', score=' + cpData.score.toFixed(1) + ')  [' + cpTierFn(cpData.score) + ']'));
    }
  }

  // Cycle backtest
  console.log('\n  CYCLE BACKTEST over ' + data.length + ' draws:');
  console.log('  Tested ' + bt.tested + ' chains  →  ' + bt.hits + ' hits  (' + bt.hitRate.toFixed(1) + '% hit rate)');
  if (bt.examples.length > 0) {
    console.log('  Recent confirmed chains:');
    bt.examples.slice(0,3).forEach(e => console.log('    ' + e.src + ' ' + SYMBOLS.bridgeArrow + ' ' + e.bridge + ' ' + SYMBOLS.bridgeArrow + ' ' + e.cp + ' ' + SYMBOLS.confirmedHit));
  }

  // Statistics
  console.log('\n  📊 STATISTICS:');
  console.log('     Open Mode:  ' + stats.open.mode  + '   Close Mode: ' + stats.close.mode);
  console.log('     Longest Open Streak:  ' + stats.longestStreak.open.digit  + ' (' + stats.longestStreak.open.length  + 'x)');
  console.log('     Longest Close Streak: ' + stats.longestStreak.close.digit + ' (' + stats.longestStreak.close.length + 'x)');
  console.log('     Recent Open Avg:  ' + stats.recentTrend.openAvg.toFixed(2)  + '   Close Avg: ' + stats.recentTrend.closeAvg.toFixed(2));

  // Cache stats
  const cs = cache.getStats();
  console.log('\n  💾 CACHE:  hits=' + cs.hits + '  misses=' + cs.misses + '  ratio=' + cs.ratio.toFixed(1) + '%  size=' + cs.size);

  console.log('\n  ✅ Analysis complete in ' + ((Date.now() - startTime) / 1000).toFixed(2) + 's');
  console.log('\n' + LINE + '\n');
};

// ── ENTRY ──────────────────────────────────────────────────────────────────
const filePath = process.argv[2];
if (!filePath) { console.log('Usage: node fixed_v9.js ./inputData/kalyan.html'); process.exit(1); }

const readline = require('readline');
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const allData = validateData(parse(fs.readFileSync(filePath, 'utf-8')));

console.log('\n📂 ' + path.basename(filePath) + '  \u2014  ' + allData.length + ' total draws available');

const _famSizes = Object.values(FAMILIES).map(f => f.length);
const _famTotal = _famSizes.reduce((a,b) => a+b, 0);
const _famOk = _famTotal === 220 && new Set(Object.values(FAMILIES).flat()).size === 220 && _famSizes.every(s => s === 22);
console.log('   FAMILIES: ' + _famTotal + ' pattis, 22/family ' + (_famOk ? '✓' : '⚠ INVALID'));
console.log('   Charts loaded: PANEL_COUNT(' + Object.keys(PANEL_COUNT_CHART).length + ' fam), PANEL_FAMILY(' + Object.keys(PANEL_FAMILY_CHART).length + ' fam), JODI_FAMILY(' + Object.keys(JODI_FAMILY_CHART).length + ' fam), JODI_COUNT(' + Object.keys(JODI_COUNT_CHART).length + ' cnt)');

const presentDays = new Set(allData.map(d => d.day).filter(d => d !== null && d !== undefined));
const activeDays = DAY_NAMES.filter((_, i) => presentDays.has(i));
const dayCoverage = [0,0,0,0,0,0,0];
let noDay = 0;
allData.forEach(d => {
  if (d.day === null || d.day === undefined) noDay++;
  else dayCoverage[d.day]++;
});
console.log('   Day coverage: ' + activeDays.map(n => n + ':' + dayCoverage[DAY_NAMES.indexOf(n)]).join('  ') +
            (noDay > 0 ? '   (no-day: ' + noDay + ')' : ''));
if (activeDays.length < 7) {
  const missing = DAY_NAMES.filter(d => !activeDays.includes(d));
  console.log('   (market does not run on: ' + missing.join(', ') + ')');
}

const suggestTestCount = (dataLength, minHistory = 50) => {
  const available = dataLength - minHistory;
  if (available < 20) return Math.max(0, available);
  return Math.min(500, Math.max(100, Math.floor(available / 7) * 7));
};
const suggested = suggestTestCount(allData.length);

console.log('\n   1. Last 30 draws   2. Last 60   3. Last 90 (recommended)   4. Last 180   5. All ' + allData.length);
console.log('   Or type any number, or "debug" for verbose logging\n');

rl.question('How many draws to use? ', answer => {
  let ans = (answer || '').trim();
  if (ans.toLowerCase() === 'debug') {
    logger.level = 'DEBUG';
    console.log('🔍 Debug mode enabled');
    ans = '3';
  }
  const presets = { '1':30, '2':60, '3':90, '4':180, '5':0 };
  let days = presets[ans] !== undefined ? presets[ans] : parseInt(ans);
  if (isNaN(days)) days = 0;
  run(filePath, days);
  rl.question('Run day-based backtest?  (y = ' + suggested + ' tests / number = custom / Enter = skip): ', ans1 => {
    const t1 = (ans1 || '').trim().toLowerCase();
    if (!(t1 === 'y' || t1 === 'yes' || /^\d+$/.test(t1))) { rl.close(); return; }
    const maxTests = /^\d+$/.test(t1) ? Math.max(1, parseInt(t1)) : suggested;
    rl.question('Day filter?  (Enter = all, or e.g. Mon, or Mon,Wed): ', ans2 => {
      rl.close();
      const dayStr = (ans2 || '').trim();
      let dayFilter = null;
      if (dayStr.length > 0 && dayStr.toLowerCase() !== 'all') {
        const tokens = dayStr.split(',').map(s => s.trim()).filter(Boolean);
        const valid = tokens.filter(t => DAY_NAMES.some(dn => dn.toLowerCase() === t.toLowerCase()))
                            .map(t => DAY_NAMES.find(dn => dn.toLowerCase() === t.toLowerCase()));
        const inactive = valid.filter(d => !activeDays.includes(d));
        if (inactive.length > 0) console.log('\n  ⚠ ' + inactive.join(',') + ' is not a draw day for this market. Ignoring.');
        const activeValid = valid.filter(d => activeDays.includes(d));
        if (activeValid.length > 0) dayFilter = activeValid;
      }
      const result = runBacktestByDay(allData, { minHistory: 50, maxTests, progress: true, days: dayFilter });
      printBacktest(result);
    });
  });
});