// matka_prediction_dual_enhanced_v2.js
// Minimal version — only cut-STRONG inheritance kept from the signal experiments
// + Open-ank repeat boost (validated on sridevi: 13.7% vs 10% baseline, n=2107, all windows 11-17%)
// + Force-to-top in rebuildPanelsFromJodis so the boost survives jodi-rebuild
// + Fixed diversity guard in predictJodisFromPanels (Set→Map, ||→&&)
// https://dpbossss.com/panel-chart-record/sridevi-night.php#bottom

const fs = require('fs');
const path = require('path');

// ════════════════════════════════════════════════════════════════════════
//  CHARTS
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

const CUT_MAP = {
  '0': '5', '1': '6', '2': '7', '3': '8', '4': '9',
  '5': '0', '6': '1', '7': '2', '8': '3', '9': '4'
};

// ─── Reverse Lookups ───
const PANEL_TO_COUNT = {};
Object.entries(PANEL_COUNT_CHART).forEach(([c, m]) => m.forEach(p => PANEL_TO_COUNT[p] = c));

const PANEL_TO_FAMILY = {};
Object.entries(PANEL_FAMILY_CHART).forEach(([f, m]) => m.forEach(p => PANEL_TO_FAMILY[p] = f));

const JODI_TO_FAMILY = {};
Object.entries(JODI_FAMILY_CHART).forEach(([f, m]) => m.forEach(j => JODI_TO_FAMILY[j] = f));

const JODI_TO_COUNT = {};
Object.entries(JODI_COUNT_CHART).forEach(([c, m]) => m.forEach(j => JODI_TO_COUNT[j] = c));

// ════════════════════════════════════════════════════════════════════════
//  HELPERS
// ════════════════════════════════════════════════════════════════════════

const getPanelDigit = (panel) => {
  const d = panel.padStart(3, '0').split('').map(Number);
  return (d[0] + d[1] + d[2]) % 10;
};
const getPanelCount = (panel) => PANEL_TO_COUNT[panel] || 'UNKNOWN';
const getPanelFamily = (panel) => PANEL_TO_FAMILY[panel] || 'UNKNOWN';
const getJodiFamily = (jodi) => JODI_TO_FAMILY[jodi] || 'UNKNOWN';
const getJodiCount = (jodi) => JODI_TO_COUNT[jodi] || 'UNKNOWN';
const getCut = (panel) => {
  const c = panel.split('').map(d => CUT_MAP[d]);
  const nz = c.filter(d => d !== '0').sort();
  const z = c.filter(d => d === '0');
  return [...nz, ...z].join('');
};
const getJodiFarak = (jodi) => Math.abs(Number(jodi[0]) - Number(jodi[1]));
const getJodiBerij = (jodi) => (Number(jodi[0]) + Number(jodi[1])) % 10;
const getJodiRedType = (jodi) => {
  if (jodi[0] === jodi[1]) return 'FULL_RED';
  if (CUT_MAP[jodi[0]] === jodi[1]) return 'HALF_RED';
  return 'NORMAL';
};
const getPanelType = (panel) => {
  const u = new Set(panel.split(''));
  if (u.size === 1) return 'TP';
  if (u.size === 2) return 'DP';
  return 'SP';
};
const getCPs = (panel) => [panel.slice(0, 2), panel.slice(1), panel[0] + panel[2]];
const getCPString = (panel) => getCPs(panel).sort().join('|');

// ════════════════════════════════════════════════════════════════════════
//  DISPLAY
// ════════════════════════════════════════════════════════════════════════

const displayCurrentState = (lastOpen, lastJodi, lastClose) => {
  console.log('\n  📊 CURRENT STATE (Full Features):');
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
//  LOGGING
// ════════════════════════════════════════════════════════════════════════

class Logger {
  constructor(level = 'INFO') {
    this.level = level;
    this.levels = { ERROR: 0, WARN: 1, INFO: 2, DEBUG: 3 };
    this.logs = [];
    this.enabled = true;
  }
  log(level, message) {
    if (!this.enabled) return;
    if (this.levels[level] <= this.levels[this.level]) {
      const entry = { timestamp: new Date().toISOString(), level, message };
      this.logs.push(entry);
      const prefix = level === 'ERROR' ? '❌' : level === 'WARN' ? '⚠️' : level === 'INFO' ? 'ℹ️' : '🔍';
      console.log(`${prefix} [${level}] ${message}`);
    }
  }
  error(m) { this.log('ERROR', m); }
  warn(m) { this.log('WARN', m); }
  info(m) { this.log('INFO', m); }
  debug(m) { this.log('DEBUG', m); }
}
const logger = new Logger('INFO');

// ════════════════════════════════════════════════════════════════════════
//  CACHE
// ════════════════════════════════════════════════════════════════════════

class ScoreCache {
  constructor(maxSize = 100) {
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
    return {
      hits: this.hits, misses: this.misses, total,
      ratio: total > 0 ? (this.hits / total * 100) : 0,
      size: this.cache.size
    };
  }
}
const cache = new ScoreCache();

// ════════════════════════════════════════════════════════════════════════
//  DATA VALIDATION
// ════════════════════════════════════════════════════════════════════════

const validateData = (data) => {
  const valid = data.filter(d => {
    const ok = /^\d{3}$/.test(d.open) && /^\d{2}$/.test(d.jodi) && /^\d{3}$/.test(d.close);
    if (!ok) logger.warn('Invalid entry found');
    return ok;
  });
  if (valid.length < data.length) logger.warn(`Removed ${data.length - valid.length} invalid entries`);
  return valid;
};

// ════════════════════════════════════════════════════════════════════════
//  BASE FUNCTIONS
// ════════════════════════════════════════════════════════════════════════

const FAMILIES = {
  0: ['127','136','145','190','235','370','280','460','389','479','569','578','118','226','244','299','334','488','668','677'],
  1: ['128','137','146','236','245','290','380','470','489','560','678','579','119','155','227','335','344','399','588','669'],
  2: ['129','138','147','156','237','246','345','390','480','570','679','589','110','228','255','336','499','660','688','778'],
  3: ['120','139','148','157','238','247','256','346','490','580','670','689','166','229','337','355','445','599','779','788'],
  4: ['130','149','158','167','239','248','257','347','356','590','680','789','112','220','266','338','446','455','699','770'],
  5: ['140','159','168','230','249','258','267','348','357','456','690','780','113','122','177','339','366','447','799','889'],
  6: ['123','150','169','178','240','259','268','349','358','457','367','790','114','277','330','448','466','556','880','899'],
  7: ['124','160','179','250','269','278','340','359','368','458','467','890','115','133','188','223','377','449','557','566'],
  8: ['125','134','170','189','260','279','350','369','378','459','567','468','116','224','233','288','440','477','558','990'],
  9: ['126','135','180','234','270','289','360','379','450','469','117','478','568','144','199','225','388','559','577','667']
};

const getAnk = p => p.split('').reduce((a, b) => a + Number(b), 0) % 10;
const canonicalPatti = p => p.split('').map(Number).sort((a, b) => a - b).join('');
const decay = (n, lam = 0.04) => Array.from({ length: n }, (_, i) => Math.exp(-lam * (n - 1 - i)));

// ════════════════════════════════════════════════════════════════════════
//  PATTERN LEARNER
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
    const predictions = Object.entries(pattern).map(([jodi, count]) => {
      const weight = this.patternWeights[key][jodi] || 0;
      return { jodi, confidence: (weight / totalWeight) * 100, occurrences: count };
    });
    return predictions.sort((a, b) => b.confidence - a.confidence);
  }
}

// ════════════════════════════════════════════════════════════════════════
//  SCORING
// ════════════════════════════════════════════════════════════════════════

// ── OPEN-ANK REPEAT BOOST ─────────────────────────────────────────────
// Validated on sridevi.html (2108 draws):
//   open  ank repeat rate = 13.72%  vs 10% baseline  → p < 0.0001
//   close ank repeat rate = 10.16%  vs 10% baseline  → p = 0.81 (no signal)
// Stable across all 7 rolling 300-draw windows (11.0% – 16.7%).
// Repeat rule beats mode rule (13.72% vs 10.54%).
// Only applied to role='open'. Set to 0 to disable the boost entirely.
const REPEAT_BOOST = 60;

const scoreAnks = (data, role = 'open') => {
  const cacheKey = `anks-${role}-${data.length}`;
  const cached = cache.get(cacheKey);
  if (cached) return cached;

  const n = data.length;
  const W = decay(n);
  const freqAll = Array(10).fill(0);
  const cnt = Array(10).fill(0);
  data.forEach((d, i) => {
    const a = getAnk(d[role]);
    freqAll[a] += W[i];
    cnt[a]++;
  });
  const maxFAll = Math.max(...freqAll, 1);
  const freqRec = Array(10).fill(0);
  data.slice(-10).forEach(d => freqRec[getAnk(d[role])]++);
  const maxFRec = Math.max(...freqRec, 1);
  const last = Array(10).fill(-1);
  data.forEach((d, i) => { last[getAnk(d[role])] = i; });
  const gapScore = Array(10).fill(0);
  for (let a = 0; a < 10; a++) {
    const avg = n / Math.max(cnt[a], 1);
    gapScore[a] = Math.min(Math.max(0, (n - 1 - last[a]) / avg - 0.5), 2) * 25;
  }
  const lastAnk = getAnk(data[n - 1][role]);
  const rec30 = data.slice(-30);
  const trans = {};
  for (let i = 1; i < rec30.length; i++) {
    const from = getAnk(rec30[i - 1][role]);
    const to = getAnk(rec30[i][role]);
    if (!trans[from]) trans[from] = Array(10).fill(0);
    trans[from][to]++;
  }
  const tRow = trans[lastAnk] || Array(10).fill(0);
  const tTot = tRow.reduce((a, b) => a + b, 0) || 1;
  const tScore = tRow.map(v => v / tTot * 100);
  let crossScore = Array(10).fill(0);
  if (role === 'close') {
    const lastOA = getAnk(data[n - 1].open);
    const cross = {};
    data.slice(-30).forEach(d => {
      const oa = getAnk(d.open);
      const ca = getAnk(d.close);
      if (!cross[oa]) cross[oa] = Array(10).fill(0);
      cross[oa][ca]++;
    });
    const row = cross[lastOA] || Array(10).fill(0);
    const tot = row.reduce((a, b) => a + b, 0) || 1;
    crossScore = row.map(v => v / tot * 100);
  }
  // ★ REPEAT_BOOST: lastAnk is already declared above (line ~228). Reuse it.
  const result = Array.from({ length: 10 }, (_, a) => ({
    ank: a,
    score: freqRec[a] / maxFRec * 35 + freqAll[a] / maxFAll * 15 +
           gapScore[a] * 0.20 + tScore[a] * 0.20 + crossScore[a] * 0.10 +
           (role === 'open' && a === lastAnk ? REPEAT_BOOST : 0)
  })).sort((a, b) => b.score - a.score);
  cache.set(cacheKey, result);
  return result;
};

const scoreJodis = (data, openRanks, closeRanks) => {
  const cacheKey = `jodis-${data.length}-${openRanks.length}-${closeRanks.length}`;
  const cached = cache.get(cacheKey);
  if (cached) return cached;

  const n = data.length;
  const W = decay(n);
  const coR = {};
  data.slice(-30).forEach(d => {
    const oa = getAnk(d.open);
    const ca = getAnk(d.close);
    if (!coR[oa]) coR[oa] = {};
    coR[oa][ca] = (coR[oa][ca] || 0) + 1;
  });
  for (const oa of Object.keys(coR)) {
    const tot = Object.values(coR[oa]).reduce((a, b) => a + b, 0);
    for (const ca of Object.keys(coR[oa])) coR[oa][ca] /= tot;
  }
  const coH = {};
  data.forEach(d => {
    const oa = getAnk(d.open);
    const ca = getAnk(d.close);
    if (!coH[oa]) coH[oa] = {};
    coH[oa][ca] = (coH[oa][ca] || 0) + 1;
  });
  for (const oa of Object.keys(coH)) {
    const tot = Object.values(coH[oa]).reduce((a, b) => a + b, 0);
    for (const ca of Object.keys(coH[oa])) coH[oa][ca] /= tot;
  }
  const jDecay = {}, jLast = {}, jCnt = {};
  data.forEach((d, i) => {
    jDecay[d.jodi] = (jDecay[d.jodi] || 0) + W[i];
    jLast[d.jodi] = i;
    jCnt[d.jodi] = (jCnt[d.jodi] || 0) + 1;
  });
  const maxJD = Math.max(...Object.values(jDecay), 1);
  const jodiGap = {};
  for (let oa = 0; oa < 10; oa++) {
    for (let ca = 0; ca < 10; ca++) {
      const j = `${oa}${ca}`;
      const cnt = jCnt[j] || 0;
      const gap = n - 1 - (jLast[j] ?? 0);
      jodiGap[j] = Math.min(Math.max(0, gap / (n / Math.max(cnt, 1)) - 0.5), 3) * 20;
    }
  }
  const lastJodi = data[n - 1].jodi;
  const lastFarak = getJodiFarak(lastJodi);
  const lastBerij = getJodiBerij(lastJodi);
  const ftrans = {};
  for (let i = 1; i < n; i++) {
    const fF = getJodiFarak(data[i - 1].jodi);
    const fT = getJodiFarak(data[i].jodi);
    if (!ftrans[fF]) ftrans[fF] = {};
    ftrans[fF][fT] = (ftrans[fF][fT] || 0) + 1;
  }
  const ftRow = ftrans[lastFarak] || {};
  const ftTot = Object.values(ftRow).reduce((a, b) => a + b, 0) || 1;
  const nxF = {};
  for (let f = 0; f <= 9; f++) nxF[f] = (ftRow[f] || 0) / ftTot * 100;
  const oRank = {}, cRank = {};
  openRanks.forEach((a, i) => { oRank[a.ank] = i; });
  closeRanks.forEach((a, i) => { cRank[a.ank] = i; });
  const results = [];
  for (let oa = 0; oa < 10; oa++) {
    for (let ca = 0; ca < 10; ca++) {
      const jodi = `${oa}${ca}`;
      const jF = Math.abs(oa - ca);
      const jB = (oa + ca) % 10;
      const r = coR[oa]?.[ca] || 0;
      const h = coH[oa]?.[ca] || 0;
      const dcy = (jDecay[jodi] || 0) / maxJD * 100;
      const fSig = nxF[jF] || 0;
      const bSig = jB === lastBerij ? 15 : 0;
      const oR = oRank[oa] !== undefined ? Math.max(0, 6 - oRank[oa]) * 5 : 0;
      const cR = cRank[ca] !== undefined ? Math.max(0, 6 - cRank[ca]) * 5 : 0;
      const raw = r * 100 * 0.35 + h * 100 * 0.15 + dcy * 0.10 +
                 (jodiGap[jodi] || 0) * 0.10 + fSig * 0.15 + bSig * 0.05 +
                 (oR + cR) * 0.10;
      results.push({ jodi, score: (r === 0 && h === 0) ? raw * 0.2 : raw, coR: r, coH: h });
    }
  }
  const result = results.sort((a, b) => b.score - a.score);
  cache.set(cacheKey, result);
  return result;
};

// Small family prior (down from 15 to 10) so cold panels don't dominate
const FAMILY_PRIOR = 10;

const scorePattis = (data, allowedAnks, role, boostSet = []) => {
  const boostSig = boostSet.slice().sort().join(',');
  const cacheKey = `pattis-${role}-${data.length}-${allowedAnks.join(',')}-${boostSig}-fp${FAMILY_PRIOR}`;
  const cached = cache.get(cacheKey);
  if (cached) return cached;

  const n = data.length;
  const W = decay(n);
  const allowed = new Set(allowedAnks);
  const boost = new Set(boostSet);
  const cands = new Set();
  allowedAnks.forEach(a => (FAMILIES[a] || []).forEach(p => cands.add(p)));
  data.forEach(d => {
    if (allowed.has(getAnk(d[role]))) cands.add(d[role]);
  });
  const freq = {}, dMap = {}, last = {};
  data.forEach((d, i) => {
    const p = d[role];
    if (!allowed.has(getAnk(p))) return;
    freq[p] = (freq[p] || 0) + 1;
    dMap[p] = (dMap[p] || 0) + W[i];
    last[p] = i;
  });
  const maxD = Math.max(...Object.values(dMap), 1);
  const result = [...cands]
    .filter(p => allowed.has(getAnk(p)))
    .map(p => {
      const d = (dMap[p] || 0) / maxD * 100;
      const f = freq[p] || 0;
      const g = f > 0 ? Math.min(Math.max(0, (n - 1 - last[p]) / (n / f) - 0.5), 2) * 30 : 0;
      const b = boost.has(p) ? 25 : 0;
      return { patti: p, score: d * 0.55 + g * 0.30 + b * 0.15 + FAMILY_PRIOR, ank: getAnk(p) };
    })
    .sort((a, b) => b.score - a.score);
  cache.set(cacheKey, result);
  return result;
};

// ════════════════════════════════════════════════════════════════════════
//  CP AND CYCLE ANALYSIS
// ════════════════════════════════════════════════════════════════════════

const getSourceCPs = p => {
  const [a, b, c] = p.split('').map(Number).sort((x, y) => x - y);
  return [`${a}${b}`, `${b}${c}`, `${a}${c}`];
};

const cpToPattis = cp => {
  const d1 = Number(cp[0]), d2 = Number(cp[1]);
  const results = [];
  const seen = new Set();
  for (let d3 = 0; d3 <= 9; d3++) {
    const sorted = [d1, d2, d3].sort((a, b) => a - b);
    let panel;
    if (sorted[0] === 0 && sorted[1] === 0 && sorted[2] === 0) {
      panel = '000';
    } else {
      const nonZero = sorted.filter(d => d !== 0);
      const zeros = sorted.filter(d => d === 0);
      panel = String(nonZero[0]) +
              [...nonZero.slice(1), ...zeros].sort((a, b) => a - b).join('');
    }
    if (seen.has(panel)) continue;
    seen.add(panel);
    const ank = (d1 + d2 + d3) % 10;
    results.push({ patti: panel, ank });
  }
  return results;
};

const findCPRepeats = (data, targetAnks, lookback = 20, role = 'open') => {
  const recent = data.slice(-lookback);
  const flat = recent.map(d => d[role]);
  const cpRepeats = {};
  const cpHistory = {};
  flat.forEach((patti, idx) => {
    getSourceCPs(patti).forEach(cp => {
      if (!cpHistory[cp]) cpHistory[cp] = [];
      cpHistory[cp].push(idx);
    });
  });
  Object.entries(cpHistory).forEach(([cp, positions]) => {
    if (positions.length >= 2) {
      const freq = positions.length;
      const lastGap = positions[positions.length - 1] - positions[positions.length - 2];
      const recency = positions[positions.length - 1] / flat.length;
      const score = (freq / lookback * 40) + (Math.max(0, 1 - lastGap / 20) * 30) + (recency * 30);
      cpRepeats[cp] = { cp, frequency: freq, lastGap, recency, score: Math.min(100, score) };
    }
  });
  const filtered = {};
  Object.entries(cpRepeats).forEach(([cp, d]) => {
    const pattis = cpToPattis(cp);
    if (pattis.some(p => targetAnks.includes(p.ank))) filtered[cp] = d;
  });
  return Object.values(filtered).sort((a, b) => b.score - a.score);
};

const findRepeatPanels = (data, targetAnks, lookback = 30, role = 'open') => {
  const recent = data.slice(-lookback);
  const flat = recent.map(d => d[role]);
  const history = {};
  flat.forEach((patti, idx) => {
    const key = canonicalPatti(patti);
    if (!history[key]) history[key] = { displayPatti: patti, positions: [] };
    history[key].positions.push(idx);
  });
  const repeats = [];
  Object.entries(history).forEach(([key, entry]) => {
    const positions = entry.positions;
    if (positions.length < 2) return;
    const freq = positions.length;
    const lastGap = positions[positions.length - 1] - positions[positions.length - 2];
    const recency = positions[positions.length - 1] / flat.length;
    const ank = getAnk(entry.displayPatti);
    if (targetAnks.length > 0 && !targetAnks.includes(ank)) return;
    const score = (freq / lookback * 40) + (Math.max(0, 1 - lastGap / lookback) * 30) + (recency * 30);
    repeats.push({
      patti: entry.displayPatti, ank, frequency: freq, lastGap, recency, score: Math.min(100, score)
    });
  });
  return repeats.sort((a, b) => b.score - a.score);
};

const buildCPPanel = (sourcePatti, data, targetAnks = [], role = 'open') => {
  const cps = getSourceCPs(sourcePatti);

  const hist = {};
  data.forEach(d => {
    hist[canonicalPatti(d.open)] = (hist[canonicalPatti(d.open)] || 0) + 1;
    hist[canonicalPatti(d.close)] = (hist[canonicalPatti(d.close)] || 0) + 1;
  });
  const maxH = Math.max(...Object.values(hist), 1);
  const cpPanels = cps.map(cp => {
    const all = cpToPattis(cp);
    const filtered = targetAnks.length > 0 ? all.filter(x => targetAnks.includes(x.ank)) : all;
    return {
      cp,
      pattis: filtered
        .map(x => ({ ...x, score: (hist[canonicalPatti(x.patti)] || 0) / maxH * 100 }))
        .sort((a, b) => b.score - a.score)
    };
  });

  const flat = data.map(d => d[role]);
  const chainHits = new Set();
  for (let i = 0; i < flat.length - 1; i++) {
    const cpsA = getSourceCPs(flat[i]);
    const cpsB = getSourceCPs(flat[i + 1]);
    if (cpsA.some(cp => cps.includes(cp)) && cpsA.some(cp => cpsB.includes(cp)))
      chainHits.add(canonicalPatti(flat[i + 1]));
  }

  const srcDigit = sourcePatti.includes('0') ? 0 : Number(sourcePatti[sourcePatti.length - 1]);
  const farak = (10 - srcDigit) % 10;
  const bridges = [];
  if (farak > 0) {
    const bFreq = {};
    data.forEach(d => {
      if (d.open.includes('0')) bFreq[d.open] = (bFreq[d.open] || 0) + 1;
      if (d.close.includes('0')) bFreq[d.close] = (bFreq[d.close] || 0) + 1;
    });
    Object.entries(bFreq).sort((a, b) => b[1] - a[1]).slice(0, 4).forEach(([br, freq]) => {
      const d = br.split('').map(Number);
      d[d.indexOf(0)] = farak;
      bridges.push({ bridge: br, cyclePatti: d.sort((a, b) => a - b).join(''), freq });
    });
  }

  return { sourcePatti, cps, cpPanels, farak, bridges, chainHits: [...chainHits] };
};

const backtestCyclePatti = (data, maxGapToBridge = 6, maxGapAfterBridge = 6, freqWindow = 90) => {
  const flat = [];
  data.forEach(d => { flat.push(d.open); flat.push(d.close); });
  let tested = 0, hits = 0;
  const examples = [];
  for (let i = 0; i < flat.length - 1; i++) {
    const src = flat[i];
    const srcDigit = src.includes('0') ? 0 : Number(src[src.length - 1]);
    const farak = (10 - srcDigit) % 10;
    if (farak === 0) continue;
    const windowStart = Math.max(0, i - freqWindow);
    const bFreq = {};
    for (let w = windowStart; w < i; w++) {
      if (flat[w].includes('0')) bFreq[flat[w]] = (bFreq[flat[w]] || 0) + 1;
    }
    const topBridges = Object.entries(bFreq).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([p]) => p);
    if (topBridges.length === 0) continue;
    topBridges.forEach(bridge => {
      let bridgeFoundAt = -1;
      for (let j = i + 1; j < Math.min(i + 1 + maxGapToBridge, flat.length); j++) {
        if (flat[j] === bridge) { bridgeFoundAt = j; break; }
      }
      if (bridgeFoundAt === -1) return;
      const d = bridge.split('').map(Number);
      d[d.indexOf(0)] = farak;
      const cp = d.sort((a, b) => a - b).join('');
      tested++;
      for (let k = bridgeFoundAt + 1; k < Math.min(bridgeFoundAt + 1 + maxGapAfterBridge, flat.length); k++) {
        if (flat[k] === cp) {
          hits++;
          if (examples.length < 5) {
            examples.push({ src, bridge, cp, srcPos: i, bridgePos: bridgeFoundAt, hitPos: k });
          }
          break;
        }
      }
    });
  }
  return { tested, hits, hitRate: tested > 0 ? (hits / tested * 100) : 0, examples };
};

// ════════════════════════════════════════════════════════════════════════
//  BIDIRECTIONAL (simple, no family expansion)
// ════════════════════════════════════════════════════════════════════════

const derivePanelsFromJodis = (jodis) => {
  const openAnkScores = {};
  const closeAnkScores = {};
  jodis.forEach(j => {
    const openAnk = Number(j.jodi[0]);
    const closeAnk = Number(j.jodi[1]);
    const score = j.score;
    openAnkScores[openAnk] = (openAnkScores[openAnk] || 0) + score * 1.5;
    closeAnkScores[closeAnk] = (closeAnkScores[closeAnk] || 0) + score * 1.5;
  });
  const openResults = Object.entries(openAnkScores).map(([ank, score]) => ({ ank: Number(ank), score })).sort((a, b) => b.score - a.score);
  const closeResults = Object.entries(closeAnkScores).map(([ank, score]) => ({ ank: Number(ank), score })).sort((a, b) => b.score - a.score);
  return { openAnks: openResults, closeAnks: closeResults };
};

const predictJodisFromPanels = (data, openPattis, closePattis, topOpenAnks, topCloseAnks) => {
  const n = data.length;
  const W = decay(n);
  const results = [];

  const openPanelInfo = openPattis.map(p => ({ patti: p.patti, score: p.score, ank: p.ank }));
  const closePanelInfo = closePattis.map(p => ({ patti: p.patti, score: p.score, ank: p.ank }));

  const panelJodiScores = {};
  for (const openP of openPanelInfo) {
    for (const closeP of closePanelInfo) {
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
    const fPrev = getJodiFarak(data[i - 1].jodi);
    const fCurr = getJodiFarak(data[i].jodi);
    const key = `${fPrev}->${fCurr}`;
    farakTrans[key] = (farakTrans[key] || 0) + 1;
  }
  const lastJodi = data[n - 1].jodi;
  const lastFarak = getJodiFarak(lastJodi);
  const lastBerij = getJodiBerij(lastJodi);
  const seen = new Set();
  for (let oa = 0; oa < 10; oa++) {
    for (let ca = 0; ca < 10; ca++) {
      const jodi = `${oa}${ca}`;
      if (seen.has(jodi)) continue;
      seen.add(jodi);
      const histScore = (jodiDecay[jodi] || 0) / maxJDecay * 100;
      const freqScore = (jodiCnt[jodi] || 0) / n * 100;
      const lastPos = jodiLast[jodi] ?? -1;
      const avgGap = n / Math.max(jodiCnt[jodi] || 1, 1);
      const gapScore = lastPos >= 0 ? Math.min(Math.max(0, (n - 1 - lastPos) / avgGap - 0.5), 3) * 15 : 0;
      const fKey = `${lastFarak}->${Math.abs(oa - ca)}`;
      const farakScore = (farakTrans[fKey] || 0) * 5;
      const panelScore = (panelJodiScores[jodi] || 0) * 20;
      const openMatch = topOpenAnks.some(a => a.ank === oa);
      const closeMatch = topCloseAnks.some(a => a.ank === ca);
      const validationScore = (openMatch && closeMatch) ? 15 : 0;
      const totalScore = histScore * 0.20 + freqScore * 0.10 + gapScore * 0.10 +
                        farakScore * 0.15 + panelScore * 0.30 + validationScore * 0.15;
      results.push({ jodi, openDigit: oa, closeDigit: ca, score: totalScore, farak: Math.abs(oa - ca), berij: (oa + ca) % 10, openMatch, closeMatch });
    }
  }
  results.sort((a, b) => b.score - a.score);

  // ★ FIXED DIVERSITY GUARD
  // Old code used Set + filter() and duplicated digit-like values incorrectly.
  // Now uses per-digit/farak counts and keeps strict, soft, and fallback passes separate.
  // ★ THREE-PASS SELECTION
  //   Pass 1: strict diversity (<2 per open digit, close digit, and farak).
  //           This is the primary signal — trust it.
  //   Pass 2: soft cap (<3 per digit), fill remaining slots by score. Prevents
  //           the 4th/5th copy of the same digit.
  //   Pass 3: no diversity (only fires if passes 1+2 can't fill 10 — rare).
  const selected = [];
  const usedOpen  = new Map();
  const usedClose = new Map();
  const usedFarak = new Map();

  const countsOf = r => ({
    oc: usedOpen.get(r.openDigit)   || 0,
    cc: usedClose.get(r.closeDigit) || 0,
    fc: usedFarak.get(r.farak)      || 0,
  });
  const bump = r => {
    usedOpen.set( r.openDigit,  (usedOpen.get(r.openDigit)  || 0) + 1);
    usedClose.set(r.closeDigit, (usedClose.get(r.closeDigit) || 0) + 1);
    usedFarak.set(r.farak,      (usedFarak.get(r.farak)      || 0) + 1);
  };

  // Pass 1 — strict
  for (const r of results) {
    if (selected.length >= 10) break;
    const { oc, cc, fc } = countsOf(r);
    const diverse = oc < 2 && cc < 2 && fc < 2;
    if (diverse) {
      selected.push(r);
      bump(r);
    }
  }

  // Pass 2 — soft cap, fills spread if pass 1 didn't reach 10
  if (selected.length < 10) {
    for (const r of results) {
      if (selected.length >= 10) break;
      if (selected.some(s => s.jodi === r.jodi)) continue;
      const { oc, cc, fc } = countsOf(r);
      if (oc >= 3 || cc >= 3 || fc >= 3) continue;
      selected.push(r);
      bump(r);
    }
  }

  // Pass 3 — absolute fallback (only if still short)
  if (selected.length < 10) {
    for (const r of results) {
      if (selected.length >= 10) break;
      if (!selected.some(s => s.jodi === r.jodi)) selected.push(r);
    }
  }

  return selected;
};

const rebuildPanelsFromJodis = (data, topJodis, originalOpenPattis, originalClosePattis, topOpenAnks, topCloseAnks) => {
  const jodiDerived = derivePanelsFromJodis(topJodis);
  const rawOriginalOpen = {};
  originalOpenPattis.forEach(p => { rawOriginalOpen[p.ank] = (rawOriginalOpen[p.ank] || 0) + p.score; });
  const rawOriginalClose = {};
  originalClosePattis.forEach(p => { rawOriginalClose[p.ank] = (rawOriginalClose[p.ank] || 0) + p.score; });
  const maxOriginalOpen = Math.max(...Object.values(rawOriginalOpen), 1);
  const maxOriginalClose = Math.max(...Object.values(rawOriginalClose), 1);
  const maxJodiOpen = Math.max(...jodiDerived.openAnks.map(a => a.score), 1);
  const maxJodiClose = Math.max(...jodiDerived.closeAnks.map(a => a.score), 1);
  const mergedOpenAnks = {}, mergedCloseAnks = {};
  Object.entries(rawOriginalOpen).forEach(([ank, score]) => {
    mergedOpenAnks[ank] = (mergedOpenAnks[ank] || 0) + (score / maxOriginalOpen * 100) * 0.6;
  });
  Object.entries(rawOriginalClose).forEach(([ank, score]) => {
    mergedCloseAnks[ank] = (mergedCloseAnks[ank] || 0) + (score / maxOriginalClose * 100) * 0.6;
  });
  jodiDerived.openAnks.forEach(a => {
    mergedOpenAnks[a.ank] = (mergedOpenAnks[a.ank] || 0) + (a.score / maxJodiOpen * 100) * 0.4;
  });
  jodiDerived.closeAnks.forEach(a => {
    mergedCloseAnks[a.ank] = (mergedCloseAnks[a.ank] || 0) + (a.score / maxJodiClose * 100) * 0.4;
  });
  const sortedOpen = Object.entries(mergedOpenAnks).map(([ank, score]) => ({ ank: Number(ank), score })).sort((a, b) => b.score - a.score);
  const sortedClose = Object.entries(mergedCloseAnks).map(([ank, score]) => ({ ank: Number(ank), score })).sort((a, b) => b.score - a.score);

  // ★ FORCE REPEAT ANK TO TOP (open only)
  // The scoreAnks boost gets diluted during merge; this guarantees the validated
  // 13.7% open-ank repeat signal always lands at rank 1 so downstream tiering,
  // Strong-Ank selection, and Sangam output all reflect it.
  if (REPEAT_BOOST > 0 && sortedOpen.length > 0) {
    const lastOpenAnk = getAnk(data[data.length - 1].open);
    const repeatIdx = sortedOpen.findIndex(a => a.ank === lastOpenAnk);
    if (repeatIdx > 0) {
      const [repeatEntry] = sortedOpen.splice(repeatIdx, 1);
      repeatEntry.score = sortedOpen[0].score + 0.1;   // just above original #1
      sortedOpen.unshift(repeatEntry);
    }
  }

  const mergedOpenPattis = scorePattis(data, sortedOpen.slice(0, 5).map(a => a.ank), 'open', []);
  const mergedClosePattis = scorePattis(data, sortedClose.slice(0, 5).map(a => a.ank), 'close', []);
  return {
    openAnks: sortedOpen, closeAnks: sortedClose,
    openPattis: mergedOpenPattis.slice(0, 8), closePattis: mergedClosePattis.slice(0, 8),
    jodiDerivedOpen: jodiDerived.openAnks, jodiDerivedClose: jodiDerived.closeAnks
  };
};

const buildCPAnkMatches = (cpRepeats, ankTier, allScoredCandidates) => {
  const topCPs = new Set(cpRepeats.slice(0, 3).map(c => c.cp));
  const seen = new Set();
  const matches = [];
  allScoredCandidates.forEach(p => {
    if (ankTier[p.ank] !== 'STRONG') return;
    const matchedCP = getSourceCPs(p.patti).find(cp => topCPs.has(cp));
    if (matchedCP && !seen.has(p.patti)) {
      seen.add(p.patti);
      matches.push({ patti: p.patti, ank: p.ank, matchedCP, score: p.score });
    }
  });
  return matches.sort((a, b) => b.score - a.score);
};

const generateStats = (data) => {
  const stats = {
    totalDraws: data.length,
    open: { mode: 0, distribution: Array(10).fill(0) },
    close: { mode: 0, distribution: Array(10).fill(0) },
    longestStreak: { open: {}, close: {} },
    recentTrend: {}
  };
  const openFreq = Array(10).fill(0);
  const closeFreq = Array(10).fill(0);
  data.forEach(d => { openFreq[getAnk(d.open)]++; closeFreq[getAnk(d.close)]++; });
  stats.open.distribution = openFreq;
  stats.close.distribution = closeFreq;
  stats.open.mode = openFreq.indexOf(Math.max(...openFreq));
  stats.close.mode = closeFreq.indexOf(Math.max(...closeFreq));
  let co = 1, cc = 1, mo = 1, mc = 1;
  let od = getAnk(data[0].open), cd = getAnk(data[0].close);
  for (let i = 1; i < data.length; i++) {
    const oD = getAnk(data[i].open), cD = getAnk(data[i].close);
    if (oD === getAnk(data[i-1].open)) { co++; if (co > mo) { mo = co; od = oD; } } else co = 1;
    if (cD === getAnk(data[i-1].close)) { cc++; if (cc > mc) { mc = cc; cd = cD; } } else cc = 1;
  }
  stats.longestStreak.open = { digit: od, length: mo };
  stats.longestStreak.close = { digit: cd, length: mc };
  const last30 = data.slice(-30);
  const ro = last30.map(d => getAnk(d.open));
  const rc = last30.map(d => getAnk(d.close));
  stats.recentTrend = {
    openAvg: ro.reduce((a, b) => a + b, 0) / ro.length,
    closeAvg: rc.reduce((a, b) => a + b, 0) / rc.length
  };
  return stats;
};

// ════════════════════════════════════════════════════════════════════════
//  PARSING
// ════════════════════════════════════════════════════════════════════════

const parse = (html) => {
  if (html.lastIndexOf('<tr') > html.lastIndexOf('</tr>')) {
    html = html.replace(/(<\/tbody>|<\/table>)/i, '</tr>$1');
  }
  const data = [];
  for (const row of (html.match(/<tr[^>]*>([\s\S]*?)<\/tr>/g) || [])) {
    const tds = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)]
      .map(m => m[1].replace(/<[^>]+>/g, '').replace(/\s+/g, '').trim());
    const start = tds.length % 3 === 1 ? 1 : 0;
    for (let i = start; i + 2 < tds.length; i += 3) {
      const [o, j, c] = [tds[i], tds[i + 1], tds[i + 2]];
      if (/^\d{3}$/.test(o) && /^\d{2}$/.test(j) && /^\d{3}$/.test(c))
        data.push({ open: o, jodi: j, close: c });
    }
  }
  return data;
};

const getLiveBannerResult = (html) => {
  const m = html.match(/<div class="chart-result">[\s\S]*?<span>(\d{3})-(\d{2})-(\d{3})<\/span>/);
  return m ? { open: m[1], jodi: m[2], close: m[3] } : null;
};

// ════════════════════════════════════════════════════════════════════════
//  MAIN FUNCTION
// ════════════════════════════════════════════════════════════════════════

const run = (filePath, daysLimit) => {
  logger.info(`Starting analysis for ${path.basename(filePath)}`);
  const startTime = Date.now();

  try {
    const html = fs.readFileSync(filePath, 'utf-8');
    let all = parse(html);
    all = validateData(all);

    const liveBanner = getLiveBannerResult(html);
    if (liveBanner && all.length > 0) {
      const lastRow = all[all.length - 1];
      const bannerMatchesTable = lastRow.open === liveBanner.open && lastRow.jodi === liveBanner.jodi && lastRow.close === liveBanner.close;
      if (!bannerMatchesTable) {
        console.log('\n  ⚠️  WARNING: Live banner does not match last table row.');
      }
    }

    const name = path.basename(filePath, path.extname(filePath)).toUpperCase();
    const today = new Date().toLocaleDateString('en-GB');
    const LINE = '═'.repeat(70);

    if (all.length < 20) {
      logger.error('Not enough data (need 20+ draws)');
      console.log('Not enough data (need 20+ draws)');
      return;
    }

    const data = (daysLimit && daysLimit > 0 && daysLimit < all.length) ? all.slice(-daysLimit) : all;
    logger.info(`Using ${data.length} of ${all.length} draws`);

    // ── FIRST PASS ──
    const openAnks = scoreAnks(data, 'open');
    const closeAnks = scoreAnks(data, 'close');
    const top5Open = openAnks.slice(0, 5);
    const top5Close = closeAnks.slice(0, 5);
    const jodis = scoreJodis(data, top5Open, top5Close);
    const lastOpen = data[data.length - 1].open;
    const lastClose = data[data.length - 1].close;
    const lastJodi = data[data.length - 1].jodi;

    const cpOpen  = buildCPPanel(lastOpen,  data, top5Open.map(a  => a.ank), 'open');
    const cpClose = buildCPPanel(lastClose, data, top5Close.map(a => a.ank), 'close');
    const openCPRepeats  = findCPRepeats(data, top5Open.map(a  => a.ank), 20, 'open');
    const closeCPRepeats = findCPRepeats(data, top5Close.map(a => a.ank), 20, 'close');
    const openRepeatPanels  = findRepeatPanels(data, top5Open.map(a  => a.ank), 30, 'open');
    const closeRepeatPanels = findRepeatPanels(data, top5Close.map(a => a.ank), 30, 'close');

    const openBoost  = cpOpen.cpPanels.flatMap(c  => c.pattis.slice(0, 3).map(x => x.patti));
    const closeBoost = cpClose.cpPanels.flatMap(c => c.pattis.slice(0, 3).map(x => x.patti));

    const openPattis  = scorePattis(data, top5Open.map(a  => a.ank), 'open',  openBoost).slice(0, 8);
    const closePattis = scorePattis(data, top5Close.map(a => a.ank), 'close', closeBoost).slice(0, 8);

    const panelJodis = predictJodisFromPanels(data, openPattis, closePattis, top5Open, top5Close);
    const traditionalJodis = jodis.slice(0, 15);
    const combinedJodis = [];
    const seenJodis = new Set();
    panelJodis.forEach(pj => {
      if (!seenJodis.has(pj.jodi)) {
        seenJodis.add(pj.jodi);
        const trad = traditionalJodis.find(t => t.jodi === pj.jodi);
        const tradScore = trad ? trad.score : 0;
        const combinedScore = (pj.score * 0.6) + (tradScore * 0.4);
        const bonus = (pj.openMatch && pj.closeMatch) ? 10 : 0;
        combinedJodis.push({
          jodi: pj.jodi, score: combinedScore + bonus,
          panelScore: pj.score, traditionalScore: tradScore,
          openDigit: pj.openDigit, closeDigit: pj.closeDigit,
          farak: pj.farak, berij: pj.berij,
          validated: pj.openMatch && pj.closeMatch
        });
      }
    });
    traditionalJodis.forEach(tj => {
      if (!seenJodis.has(tj.jodi) && combinedJodis.length < 15) {
        seenJodis.add(tj.jodi);
        combinedJodis.push({
          jodi: tj.jodi, score: tj.score * 0.7,
          panelScore: 0, traditionalScore: tj.score,
          openDigit: Number(tj.jodi[0]), closeDigit: Number(tj.jodi[1]),
          farak: getJodiFarak(tj.jodi), berij: getJodiBerij(tj.jodi),
          validated: false
        });
      }
    });
    combinedJodis.sort((a, b) => b.score - a.score);
    const top10Jodis = combinedJodis.slice(0, 10);

    const allAnks = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
    const openPattisFull  = scorePattis(data, allAnks, 'open',  openBoost);
    const closePattisFull = scorePattis(data, allAnks, 'close', closeBoost);

    const rebuiltPanels = rebuildPanelsFromJodis(data, top10Jodis, openPattisFull, closePattisFull, top5Open, top5Close);
    const finalPanelJodis = predictJodisFromPanels(data, rebuiltPanels.openPattis, rebuiltPanels.closePattis, rebuiltPanels.openAnks.slice(0, 5), rebuiltPanels.closeAnks.slice(0, 5));

    const finalCombined = [];
    const finalSeen = new Set();
    finalPanelJodis.forEach(pj => {
      if (!finalSeen.has(pj.jodi)) {
        finalSeen.add(pj.jodi);
        const trad = traditionalJodis.find(t => t.jodi === pj.jodi);
        const tradScore = trad ? trad.score : 0;
        const origScore = combinedJodis.find(c => c.jodi === pj.jodi)?.score || 0;
        const combinedScore = (pj.score * 0.4) + (origScore * 0.3) + (tradScore * 0.3);
        const bonus = (pj.openMatch && pj.closeMatch) ? 15 : 0;
        finalCombined.push({
          jodi: pj.jodi, score: combinedScore + bonus,
          panelScore: pj.score, traditionalScore: tradScore,
          openDigit: pj.openDigit, closeDigit: pj.closeDigit,
          farak: pj.farak, berij: pj.berij,
          validated: pj.openMatch && pj.closeMatch,
          fromRebuild: true
        });
      }
    });
    top10Jodis.forEach(j => {
      if (!finalSeen.has(j.jodi) && finalCombined.length < 10) {
        finalSeen.add(j.jodi);
        finalCombined.push({ ...j, fromRebuild: false });
      }
    });
    finalCombined.sort((a, b) => b.score - a.score);
    const finalTop10 = finalCombined.slice(0, 10);

    // ── PANEL MERGE ──
    const cpOpenSet = new Map(), cpCloseSet = new Map();
    cpOpen.cpPanels.forEach(function(item) {
      item.pattis.forEach(function(x) {
        const key = canonicalPatti(x.patti);
        cpOpenSet.set(key, (cpOpenSet.get(key) || 0) + x.score + 30);
      });
    });
    cpClose.cpPanels.forEach(function(item) {
      item.pattis.forEach(function(x) {
        const key = canonicalPatti(x.patti);
        cpCloseSet.set(key, (cpCloseSet.get(key) || 0) + x.score + 30);
      });
    });
    const cpRepeatOpenMap = new Map(), cpRepeatCloseMap = new Map();
    openCPRepeats.forEach(cpData => {
      const pattis = cpToPattis(cpData.cp);
      pattis.forEach(p => {
        if (top5Open.some(a => a.ank === p.ank)) {
          const key = canonicalPatti(p.patti);
          cpRepeatOpenMap.set(key, Math.max(cpRepeatOpenMap.get(key) || 0, cpData.score));
        }
      });
    });
    closeCPRepeats.forEach(cpData => {
      const pattis = cpToPattis(cpData.cp);
      pattis.forEach(p => {
        if (top5Close.some(a => a.ank === p.ank)) {
          const key = canonicalPatti(p.patti);
          cpRepeatCloseMap.set(key, Math.max(cpRepeatCloseMap.get(key) || 0, cpData.score));
        }
      });
    });
    const chainOpenSet = new Set(cpOpen.chainHits);
    const chainCloseSet = new Set(cpClose.chainHits);
    const cycleOpenSet = new Set(cpOpen.bridges.map(b => b.cyclePatti));
    const cycleCloseSet = new Set(cpClose.bridges.map(b => b.cyclePatti));

    const openCands = scorePattis(data, top5Open.map(a => a.ank), 'open', []);
    const openFinalAll = openCands.map(function(p) {
      const cp = canonicalPatti(p.patti);
      const cpScore = cpOpenSet.get(cp) || 0;
      const chainScore = chainOpenSet.has(cp) ? 20 : 0;
      const cycleScore = cycleOpenSet.has(cp) ? 10 : 0;
      const repeatScore = cpRepeatOpenMap.get(cp) || 0;
      return {
        patti: p.patti, ank: p.ank,
        score: p.score * 0.35 + cpScore * 0.25 + chainScore * 0.15 + cycleScore * 0.10 + repeatScore * 0.15,
        repeatScore
      };
    }).sort(function(a, b) { return b.score - a.score; });
    const openFinal = openFinalAll.slice(0, 8);

    const closeCands = scorePattis(data, top5Close.map(a => a.ank), 'close', []);
    const closeFinalAll = closeCands.map(function(p) {
      const cp = canonicalPatti(p.patti);
      const cpScore = cpCloseSet.get(cp) || 0;
      const chainScore = chainCloseSet.has(cp) ? 20 : 0;
      const cycleScore = cycleCloseSet.has(cp) ? 10 : 0;
      const repeatScore = cpRepeatCloseMap.get(cp) || 0;
      return {
        patti: p.patti, ank: p.ank,
        score: p.score * 0.35 + cpScore * 0.25 + chainScore * 0.15 + cycleScore * 0.10 + repeatScore * 0.15,
        repeatScore
      };
    }).sort(function(a, b) { return b.score - a.score; });
    const closeFinal = closeFinalAll.slice(0, 8);

    const cyclePattiTier = {};
    [cpOpen.bridges, cpClose.bridges].forEach(bridges => {
      bridges.slice(0, 3).forEach((b, i) => { cyclePattiTier[b.cyclePatti] = i === 0 ? 'STRONG' : 'NORMAL'; });
    });
    const cycleWatch = [
      ...cpOpen.bridges.slice(0, 3).map(b => b.bridge + '→' + b.cyclePatti + ' [' + (cyclePattiTier[b.cyclePatti] || 'NORMAL') + ']'),
      ...cpClose.bridges.slice(0, 3).map(b => b.bridge + '→' + b.cyclePatti + ' [' + (cyclePattiTier[b.cyclePatti] || 'NORMAL') + ']'),
    ].filter((v, i, a) => a.indexOf(v) === i).slice(0, 6);
    const bt = backtestCyclePatti(data, 6, 6, data.length);
    const stats = generateStats(data);

    // ── ANK TIERS ──
    const ANK_STRONG_THRESHOLD = 50;
    const openAnkTier = {};
    rebuiltPanels.openAnks.slice(0, 5).forEach((a, i) => {
      openAnkTier[a.ank] = (i < 2 && a.score > ANK_STRONG_THRESHOLD) ? 'STRONG' : 'NORMAL';
    });
    Object.entries(openAnkTier).forEach(([ank, tier]) => {
      if (tier === 'STRONG') {
        const cutAnk = Number(CUT_MAP[ank]);
        if (openAnkTier[cutAnk] !== 'STRONG') openAnkTier[cutAnk] = 'STRONG';
      }
    });

    const closeAnkTier = {};
    rebuiltPanels.closeAnks.slice(0, 5).forEach((a, i) => {
      closeAnkTier[a.ank] = (i < 2 && a.score > ANK_STRONG_THRESHOLD) ? 'STRONG' : 'NORMAL';
    });
    Object.entries(closeAnkTier).forEach(([ank, tier]) => {
      if (tier === 'STRONG') {
        const cutAnk = Number(CUT_MAP[ank]);
        if (closeAnkTier[cutAnk] !== 'STRONG') closeAnkTier[cutAnk] = 'STRONG';
      }
    });

    const jodiLookup = {};
    finalTop10.forEach(j => {
      jodiLookup[j.jodi] = {
        validated: j.validated,
        tier: (openAnkTier[Number(j.jodi[0])] === 'STRONG' && closeAnkTier[Number(j.jodi[1])] === 'STRONG') ? 'STRONG' : 'NORMAL'
      };
    });
    const annotateJodi = (oAnk, cAnk) => {
      const entry = jodiLookup[String(oAnk) + String(cAnk)];
      if (!entry) return '[Jodi: not in Top 10]';
      if (entry.validated) return '[Jodi: VALID ✅]';
      if (entry.tier === 'STRONG') return '[Jodi: STRONG]';
      return '[Jodi: PENDING]';
    };
    const openStrongPattis = openFinalAll.filter(p => openAnkTier[p.ank] === 'STRONG').sort((a, b) => b.score - a.score);
    const closeStrongPattis = closeFinalAll.filter(p => closeAnkTier[p.ank] === 'STRONG').sort((a, b) => b.score - a.score);
    const openStrongAnkList = rebuiltPanels.openAnks.filter(a => openAnkTier[a.ank] === 'STRONG').map(a => a.ank);
    const closeStrongAnkList = rebuiltPanels.closeAnks.filter(a => closeAnkTier[a.ank] === 'STRONG').map(a => a.ank);
    const openNormalPattis = openFinalAll.filter(p => openAnkTier[p.ank] === 'NORMAL').sort((a, b) => b.score - a.score);
    const closeNormalPattis = closeFinalAll.filter(p => closeAnkTier[p.ank] === 'NORMAL').sort((a, b) => b.score - a.score);
    const openNormalAnkList = rebuiltPanels.openAnks.filter(a => openAnkTier[a.ank] === 'NORMAL').map(a => a.ank);
    const closeNormalAnkList = rebuiltPanels.closeAnks.filter(a => closeAnkTier[a.ank] === 'NORMAL').map(a => a.ank);

    // ── OUTPUT ──
    const SYMBOLS = {
      strongRepeat: '\uD83D\uDD04',
      moderateRepeat: '\u26A1',
      bridgeArrow: '\u2192',
      confirmedHit: '\u2713',
      fromJodi: '\uD83D\uDD3D'
    };
    const getRepeatIndicator = score => score > 50 ? ' ' + SYMBOLS.strongRepeat : score > 30 ? ' ' + SYMBOLS.moderateRepeat : '';
    const cpTier = score => score > 50 ? 'STRONG' : 'NORMAL';
    const openRepeatLookup = new Map(), closeRepeatLookup = new Map();
    openRepeatPanels.forEach(r => openRepeatLookup.set(canonicalPatti(r.patti), r));
    closeRepeatPanels.forEach(r => closeRepeatLookup.set(canonicalPatti(r.patti), r));
    const repeatTag = (patti, lookup) => {
      const r = lookup.get(canonicalPatti(patti));
      return r ? ' repeat=' + r.frequency + 'x(' + r.score.toFixed(1) + ')' : ' repeat=0';
    };

    console.log('\n' + LINE);
    console.log('  ' + name + '  \u2014  ' + today + '  (using ' + data.length + ' of ' + all.length + ' draws)');
    console.log(LINE);
    console.log('  LEGEND  ' + SYMBOLS.strongRepeat + ' strong CP repeat (>50)   ' +
                              SYMBOLS.moderateRepeat + ' moderate CP repeat (>30)   ' +
                              SYMBOLS.bridgeArrow + ' bridge \u2192 cycle patti   ' +
                              SYMBOLS.confirmedHit + ' confirmed backtest hit   ' +
                              SYMBOLS.fromJodi + ' derived from Jodi feedback');
    console.log('  SIGNAL: cut-of-STRONG ank inherits STRONG tier');
    console.log('  SIGNAL: open-ank repeat boost = ' + REPEAT_BOOST + '  (13.7% vs 10% baseline on sridevi, n=2107)');
    console.log('  FIXES:  repeat-ank force-to-top in rebuild   +   diversity Map guard in jodi selection');

    displayCurrentState(lastOpen, lastJodi, lastClose);

    const repeatAnkDisplay = getAnk(lastOpen);
    console.log('\n  🎯 TOP ANK  (top-2 STRONG; cut of STRONG inherits STRONG; open-ank repeat at rank 1):');
    console.log('     Open:');
    rebuiltPanels.openAnks.slice(0, 5).forEach((a, i) => {
      const inherited = (openAnkTier[a.ank] === 'STRONG' && i >= 2) ? ' (inherited)' : '';
      const repeat = (a.ank === repeatAnkDisplay) ? ' ⬅ repeat' : '';
      console.log('       ' + (i + 1) + '. Ank ' + a.ank + '  score ' + a.score.toFixed(1) + '  [' + openAnkTier[a.ank] + ']' + inherited + repeat);
    });
    console.log('     Close:');
    rebuiltPanels.closeAnks.slice(0, 5).forEach((a, i) => {
      const inherited = (closeAnkTier[a.ank] === 'STRONG' && i >= 2) ? ' (inherited)' : '';
      console.log('       ' + (i + 1) + '. Ank ' + a.ank + '  score ' + a.score.toFixed(1) + '  [' + closeAnkTier[a.ank] + ']' + inherited);
    });

    const strongestOpenAnk = rebuiltPanels.openAnks[0]?.ank;
    const strongestCloseAnk = rebuiltPanels.closeAnks[0]?.ank;
    const strongestOpenPanel =
      openFinalAll.find(p => p.ank === strongestOpenAnk) ||
      openFinalAll[0] ||
      null;
    const strongestClosePanel =
      closeFinalAll.find(p => p.ank === strongestCloseAnk) ||
      closeFinalAll[0] ||
      null;

    console.log('\n  ⭐ STRONGEST GUESS:');
    console.log('     Open Ank   : ' + (strongestOpenAnk !== undefined ? strongestOpenAnk : '-'));
    console.log('     Open Panel : ' + (strongestOpenPanel ? strongestOpenPanel.patti : '-'));
    console.log('     Close Ank  : ' + (strongestCloseAnk !== undefined ? strongestCloseAnk : '-'));
    console.log('     Close Panel: ' + (strongestClosePanel ? strongestClosePanel.patti : '-'));
    if (strongestOpenPanel && strongestClosePanel) {
      console.log('     Strongest Combo: ' + strongestOpenPanel.patti + '-' + strongestClosePanel.patti);
    }

    console.log('\n  🎯 TOP 10 JODIS:');
    finalTop10.forEach((j, idx) => {
      const indicator = j.validated ? ' ✅' : '';
      const fromRebuild = j.fromRebuild ? ' ' + SYMBOLS.fromJodi : '';
      const status = j.validated ? 'VALID' : 'PENDING';
      const tier = (openAnkTier[Number(j.jodi[0])] === 'STRONG' && closeAnkTier[Number(j.jodi[1])] === 'STRONG') ? 'STRONG' : 'NORMAL';
      console.log('     ' + (idx + 1) + '. Jodi ' + j.jodi + '   score=' + j.score.toFixed(1) +
        ' (panel=' + (j.panelScore || 0).toFixed(1) + ', trad=' + (j.traditionalScore || 0).toFixed(1) + ')' +
        '   farak=' + j.farak + ' berij=' + j.berij +
        '   ' + status + indicator + fromRebuild + '  [' + tier + ']');
    });

    console.log('\n  📋 REBUILT PANELS (from Jodi feedback):');
    console.log('     Open (Jodi→Panel):');
    rebuiltPanels.openPattis.slice(0, 5).forEach((p, idx) => {
      const tier = openAnkTier[p.ank] || 'NORMAL';
      console.log('          ' + (idx + 1) + '. ' + p.patti + ' (ank=' + p.ank + ', score=' + p.score.toFixed(1) + ')' + repeatTag(p.patti, openRepeatLookup) + '  [' + tier + ']');
    });
    console.log('\n     Close (Jodi→Panel):');
    rebuiltPanels.closePattis.slice(0, 5).forEach((p, idx) => {
      const tier = closeAnkTier[p.ank] || 'NORMAL';
      console.log('          ' + (idx + 1) + '. ' + p.patti + ' (ank=' + p.ank + ', score=' + p.score.toFixed(1) + ')' + repeatTag(p.patti, closeRepeatLookup) + '  [' + tier + ']');
    });

    console.log('\n  PANEL   Open (original):');
    openFinal.forEach((p, idx) => {
      const tier = openAnkTier[p.ank] || 'NORMAL';
      console.log('          ' + (idx + 1) + '. ' + p.patti + ' (ank=' + p.ank + ', score=' + p.score.toFixed(1) + getRepeatIndicator(p.repeatScore) + ')' + repeatTag(p.patti, openRepeatLookup) + '  [' + tier + ']');
    });
    console.log('\n          Close (original):');
    closeFinal.forEach((p, idx) => {
      const tier = closeAnkTier[p.ank] || 'NORMAL';
      console.log('          ' + (idx + 1) + '. ' + p.patti + ' (ank=' + p.ank + ', score=' + p.score.toFixed(1) + getRepeatIndicator(p.repeatScore) + ')' + repeatTag(p.patti, closeRepeatLookup) + '  [' + tier + ']');
    });

    const displayTopPanelsTable = (label, anks, panels) => {
      console.log('\n     ' + label);
      console.log('     Ank | Panels');
      console.log('     ----|-------');
      anks.forEach(({ ank }) => {
        const topPanels = panels.filter(p => p.ank === ank).slice(0, 4).map(p => p.patti);
        console.log('     ' + String(ank).padEnd(3) + ' | ' + (topPanels.join(', ') || 'None'));
      });
    };

    console.log('\n  📋 TOP 4 PANELS FOR TOP ANKS:');
    displayTopPanelsTable('Open', rebuiltPanels.openAnks.slice(0, 5), openPattisFull);
    displayTopPanelsTable('Close', rebuiltPanels.closeAnks.slice(0, 5), closePattisFull);

    if (openCPRepeats.length > 0 || closeCPRepeats.length > 0) {
      console.log('\n  CP REPEATS:');
      if (openCPRepeats.length > 0) {
        console.log('    Open CPs:');
        openCPRepeats.slice(0, 3).forEach(cpData => {
          console.log('      CP ' + cpData.cp + ' (freq=' + cpData.frequency + ', score=' + cpData.score.toFixed(1) + ')  [' + cpTier(cpData.score) + ']');
        });
      }
      if (closeCPRepeats.length > 0) {
        console.log('    Close CPs:');
        closeCPRepeats.slice(0, 3).forEach(cpData => {
          console.log('      CP ' + cpData.cp + ' (freq=' + cpData.frequency + ', score=' + cpData.score.toFixed(1) + ')  [' + cpTier(cpData.score) + ']');
        });
      }
    }

    const openCPAnkMatches = buildCPAnkMatches(openCPRepeats, openAnkTier, openFinalAll);
    const closeCPAnkMatches = buildCPAnkMatches(closeCPRepeats, closeAnkTier, closeFinalAll);
    if (openCPAnkMatches.length > 0 || closeCPAnkMatches.length > 0) {
      console.log('\n  🎯 CP + STRONG ANK MATCHES:');
      if (openCPAnkMatches.length > 0) {
        console.log('    Open:');
        openCPAnkMatches.forEach(m => {
          console.log('      ' + m.patti + ' (ank=' + m.ank + ', matched CP=' + m.matchedCP + ', score=' + m.score.toFixed(2) + ')' + repeatTag(m.patti, openRepeatLookup));
        });
      }
      if (closeCPAnkMatches.length > 0) {
        console.log('    Close:');
        closeCPAnkMatches.forEach(m => {
          console.log('      ' + m.patti + ' (ank=' + m.ank + ', matched CP=' + m.matchedCP + ', score=' + m.score.toFixed(2) + ')' + repeatTag(m.patti, closeRepeatLookup));
        });
      }
    }

    console.log('\n  🎯 SANGAM RECOMMENDATIONS  (STRONG-tier only):');
    if (openStrongPattis.length === 0 || closeStrongPattis.length === 0) {
      console.log('     ⚠️  Not enough STRONG candidates this run');
      if (openNormalPattis.length > 0 && closeNormalPattis.length > 0) {
        console.log('\n  🔸 HALF SANGAM — NORMAL-TIER FALLBACK:');
        if (closeNormalAnkList.length > 0) {
          openNormalPattis.slice(0, 2).forEach((op, i) => {
            const ca = closeNormalAnkList[0];
            console.log('       ' + (i + 1) + '. ' + op.patti + '-' + ca + '   patti score=' + op.score.toFixed(1) + '   ' + annotateJodi(op.ank, ca));
          });
        }
        if (openNormalAnkList.length > 0) {
          closeNormalPattis.slice(0, 2).forEach((cp, i) => {
            const oa = openNormalAnkList[0];
            console.log('       ' + (i + 1) + '. ' + oa + '-' + cp.patti + '   patti score=' + cp.score.toFixed(1) + '   ' + annotateJodi(oa, cp.ank));
          });
        }
      }
    } else {
      const fullSangamCombos = [];
      openStrongPattis.forEach(op => {
        closeStrongPattis.forEach(cp => {
          fullSangamCombos.push({ combo: op.patti + '-' + cp.patti, score: op.score + cp.score, oAnk: op.ank, cAnk: cp.ank });
        });
      });
      fullSangamCombos.sort((a, b) => b.score - a.score);
      console.log('     Full Sangam (Open-Close):');
      fullSangamCombos.slice(0, 4).forEach((c, i) => {
        console.log('       ' + (i + 1) + '. ' + c.combo + '   combined score=' + c.score.toFixed(1) + '   ' + annotateJodi(c.oAnk, c.cAnk));
      });
      if (closeStrongAnkList.length > 0) {
        console.log('     Half Sangam (Open Patti + Close Ank):');
        openStrongPattis.slice(0, 2).forEach((op, i) => {
          const ca = closeStrongAnkList[0];
          console.log('       ' + (i + 1) + '. ' + op.patti + '-' + ca + '   patti score=' + op.score.toFixed(1) + '   ' + annotateJodi(op.ank, ca));
        });
      }
      if (openStrongAnkList.length > 0) {
        console.log('     Half Sangam (Open Ank + Close Patti):');
        closeStrongPattis.slice(0, 2).forEach((cp, i) => {
          const oa = openStrongAnkList[0];
          console.log('       ' + (i + 1) + '. ' + oa + '-' + cp.patti + '   patti score=' + cp.score.toFixed(1) + '   ' + annotateJodi(oa, cp.ank));
        });
      }
    }

    if (cycleWatch.length > 0)
      console.log('\n  CYCLE   ' + cycleWatch.join('   '));
    console.log('\n  CYCLE BACKTEST over ' + data.length + ' draws:');
    console.log('  Tested ' + bt.tested + ' bridge chains  →  ' + bt.hits + ' hits  (' + bt.hitRate.toFixed(1) + '% hit rate)');
    if (bt.examples.length > 0) {
      console.log('  Recent confirmed chains:');
      bt.examples.slice(0, 3).forEach(e => {
        const tier = cyclePattiTier[e.cp] || 'NORMAL';
        console.log('    ' + e.src + ' → bridge ' + e.bridge + ' → cycle ' + e.cp + ' ✅  [' + tier + ']');
      });
    }

    const cacheStats = cache.getStats();
    console.log('\n  💾 Cache Performance:');
    console.log('     Hits: ' + cacheStats.hits + ' | Misses: ' + cacheStats.misses + ' | Ratio: ' + cacheStats.ratio.toFixed(1) + '% | Size: ' + cacheStats.size);

    console.log('\n  📊 Statistics:');
    console.log('     Open Mode: ' + stats.open.mode + ' | Close Mode: ' + stats.close.mode);
    console.log('     Longest Open Streak: ' + stats.longestStreak.open.digit + ' (' + stats.longestStreak.open.length + 'x)');
    console.log('     Longest Close Streak: ' + stats.longestStreak.close.digit + ' (' + stats.longestStreak.close.length + 'x)');
    console.log('     Recent Open Avg: ' + stats.recentTrend.openAvg.toFixed(2) + ' | Close Avg: ' + stats.recentTrend.closeAvg.toFixed(2));

    console.log('\n' + LINE);
    console.log(`  ✅ Analysis complete in ${(Date.now() - startTime) / 1000}s`);
    console.log(LINE + '\n');

  } catch (error) {
    logger.error('Analysis failed: ' + error.message);
    console.error('Error:', error.message);
  }
};

// ════════════════════════════════════════════════════════════════════════
//  CLI
// ════════════════════════════════════════════════════════════════════════

const filePath = process.argv[2];
if (!filePath) {
  console.log('Usage: node script.js ./inputData/KL.html');
  process.exit(1);
}

const readline = require('readline');
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });

try {
  const allData = parse(fs.readFileSync(filePath, 'utf-8'));
  const validData = validateData(allData);
  console.log('\n📂 ' + path.basename(filePath) + '  —  ' + validData.length + ' total draws available');
  console.log('   1. Last 30 draws');
  console.log('   2. Last 60 draws');
  console.log('   3. Last 90 draws   (recommended)');
  console.log('   4. Last 180 draws');
  console.log('   5. All ' + validData.length + ' draws');
  console.log('   Or type any number');
  console.log('   Or "debug" for verbose logging\n');

  rl.question('How many draws to use? ', function(answer) {
    rl.close();
    if (answer.toLowerCase() === 'debug') {
      logger.level = 'DEBUG';
      console.log('🔍 Debug mode enabled');
      answer = '3';
    }
    const presets = { '1': 30, '2': 60, '3': 90, '4': 180, '5': 0 };
    let days = presets[answer.trim()] !== undefined ? presets[answer.trim()] : parseInt(answer.trim());
    if (isNaN(days)) days = 0;
    run(filePath, days);
  });
} catch (error) {
  console.error('Failed to read file:', error.message);
  process.exit(1);
}