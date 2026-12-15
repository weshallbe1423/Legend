// fixed_v4.js
// matka_prediction_dual_enhanced.js
// Bidirectional: Jodis → Panels and Panels → Jodis
// Fixed: Sunday-market support, CP canonicalization, parse robustness, score normalization

const fs   = require('fs');
const path = require('path');

const FAMILIES = {
  0:['127','136','145','190','235','280','370','389','460','479','569','578','118','226','244','299','334','488','668','677'],
  1:['128','137','146','236','245','290','380','470','489','560','678','579','119','155','227','335','344','399','588','669'],
  2:['129','138','147','156','237','246','345','390','480','570','679','589','110','228','255','336','499','660','688','778'],
  3:['120','139','148','157','238','247','256','346','490','580','670','689','166','229','337','355','445','599','779','788'],
  4:['130','149','158','167','239','248','257','347','356','590','680','789','112','220','266','338','446','455','699','770'],
  5:['140','159','168','230','249','258','267','348','357','456','690','780','113','122','177','339','366','447','799','889'],
  6:['123','150','169','178','240','259','268','349','358','457','367','790','114','277','330','448','466','556','880','899'],
  7:['124','160','179','250','269','278','340','359','368','458','467','890','115','133','188','223','377','449','557','566'],
  8:['125','134','170','189','260','279','350','369','378','459','567','468','116','224','233','288','440','477','558','990'],
  9:['126','135','180','234','270','289','360','379','450','469','117','478','568','144','199','225','388','559','577','667']
};

const DAY_NAMES = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
const getAnk = p => p.split('').reduce((a,b) => a + Number(b), 0) % 10;

// ── OUTPUT SYMBOLS ───────────────────────────────────────────────────────
const SYMBOLS = {
  strongRepeat:   '\uD83D\uDD04',
  moderateRepeat: '\u26A1',
  bridgeArrow:    '\u2192',
  confirmedHit:   '\u2713',
  fromJodi:       '\uD83D\uDD3D',
};

// FIX #14: no leading space — callers add their own
const getRepeatIndicator = score =>
  score > 50 ? SYMBOLS.strongRepeat :
  score > 30 ? SYMBOLS.moderateRepeat : '';

// ── PARSE ────────────────────────────────────────────────────────────────
const cleanCell = s =>
  (s || '').replace(/<[^>]+>/g, '').replace(/\s+/g, '').trim();

const isTriplet = (o, j, c) =>
  /^\d{3}$/.test(o) && /^\d{2}$/.test(j) && /^\d{3}$/.test(c);

const isDateCell = s => /^\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4}/.test(s);

const parseDateCell = s => {
  const m = s.match(/(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})/);
  if (!m) return null;
  let y = Number(m[3]);
  if (y < 100) y += 2000;
  return new Date(y, Number(m[2]) - 1, Number(m[1]));
};

const getDayIndex = date => date ? (date.getDay() + 6) % 7 : null;

// FIX #1: robust grid detection — count actual day columns, divide by 3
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
  // Each day spans 3 columns (Open Panna, Jodi, Close Panna)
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

// FIX #5: locate first valid triplet anywhere in the row
const findTripletStart = (cells, preferredStart) => {
  if (preferredStart + 2 < cells.length &&
      isTriplet(cells[preferredStart], cells[preferredStart+1], cells[preferredStart+2])) {
    return preferredStart;
  }
  for (let i = 0; i + 2 < cells.length; i++) {
    if (isTriplet(cells[i], cells[i+1], cells[i+2])) return i;
  }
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
    // FIX #6: capture isRed flag (matka chart red-jodi marker)
    const isRedArr = tds.map(td => /class="[^"]*text-red/.test(td));

    // ── Grid path: week row with leading date cell ──
    if (gridDays > 0 && isDateCell(cells[0])) {
      const startDate = parseDateCell(cells[0]);
      for (let d = 0; d < gridDays; d++) {
        const base = 1 + d * 3;
        if (base + 2 >= cells.length) break;
        const [o, j, c] = [cells[base], cells[base + 1], cells[base + 2]];
        if (isTriplet(o, j, c)) {
          const date = startDate ? new Date(startDate.getTime() + d * 86400000) : null;
          // FIX #4: derive day from actual date when available (handles Sun-start markets)
          const day = date ? getDayIndex(date) : d;
          data.push({
            open: o, jodi: j, close: c, day, date,
            isRed: !!isRedArr[base + 1]
          });
        }
      }
      continue;
    }

    // ── Flat path: no grid header ──
    const preferredStart = isDateCell(cells[0]) ? 1 : 0;
    const start = findTripletStart(cells, preferredStart);
    if (start < 0) continue;
    const date = isDateCell(cells[0]) ? parseDateCell(cells[0]) : null;
    const day  = getDayIndex(date);

    for (let i = start; i + 2 < cells.length; i += 3) {
      const [o, j, c] = [cells[i], cells[i + 1], cells[i + 2]];
      if (isTriplet(o, j, c)) {
        data.push({
          open: o, jodi: j, close: c, day, date,
          isRed: !!isRedArr[i + 1]
        });
      }
    }
  }
  return data;
};

// ── DECAY ─────────────────────────────────────────────────────────────────
const decay = (n, lam=0.04) =>
  Array.from({length:n}, (_,i) => Math.exp(-lam*(n-1-i)));

// ── ANK SCORING ───────────────────────────────────────────────────────────
const scoreAnks = (data, role='open') => {
  const n  = data.length;
  const W  = decay(n);
  const freqAll = Array(10).fill(0);
  const cnt     = Array(10).fill(0);
  data.forEach((d,i) => { const a=getAnk(d[role]); freqAll[a]+=W[i]; cnt[a]++; });
  const maxFAll = Math.max(...freqAll, 1);

  const freqRec = Array(10).fill(0);
  data.slice(-10).forEach(d => freqRec[getAnk(d[role])]++);
  const maxFRec = Math.max(...freqRec, 1);

  const last = Array(10).fill(-1);
  data.forEach((d,i) => { last[getAnk(d[role])] = i; });
  const gapScore = Array(10).fill(0);
  for (let a=0; a<10; a++) {
    const avg = n / Math.max(cnt[a], 1);
    gapScore[a] = Math.min(Math.max(0, (n-1-last[a])/avg - 0.5), 2) * 25;
  }

  const lastAnk = getAnk(data[n-1][role]);
  const rec30   = data.slice(-30);
  const trans   = {};
  for (let i=1; i<rec30.length; i++) {
    const from = getAnk(rec30[i-1][role]), to = getAnk(rec30[i][role]);
    if (!trans[from]) trans[from] = Array(10).fill(0);
    trans[from][to]++;
  }
  const tRow  = trans[lastAnk] || Array(10).fill(0);
  const tTot  = tRow.reduce((a,b)=>a+b,0) || 1;
  const tScore = tRow.map(v => v/tTot*100);

  let crossScore = Array(10).fill(0);
  if (role === 'close') {
    const lastOA = getAnk(data[n-1].open);
    const cross  = {};
    data.slice(-30).forEach(d => {
      const oa=getAnk(d.open), ca=getAnk(d.close);
      if (!cross[oa]) cross[oa] = Array(10).fill(0);
      cross[oa][ca]++;
    });
    const row = cross[lastOA] || Array(10).fill(0);
    const tot = row.reduce((a,b)=>a+b,0) || 1;
    crossScore = row.map(v => v/tot*100);
  }

  return Array.from({length:10}, (_,a) => ({
    ank: a,
    score: freqRec[a]/maxFRec*35 + freqAll[a]/maxFAll*15
         + gapScore[a]*0.20 + tScore[a]*0.20 + crossScore[a]*0.10
  })).sort((a,b) => b.score - a.score);
};

// ── JODI SCORING ──────────────────────────────────────────────────────────
const scoreJodis = (data, openRanks, closeRanks) => {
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
  const lastFarak = Math.abs(Number(lastJodi[0]) - Number(lastJodi[1]));
  const lastBerij = (Number(lastJodi[0]) + Number(lastJodi[1])) % 10;
  const ftrans = {};
  for (let i=1; i<n; i++) {
    const fF = Math.abs(Number(data[i-1].jodi[0])-Number(data[i-1].jodi[1]));
    const fT = Math.abs(Number(data[i].jodi[0])-Number(data[i].jodi[1]));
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
  return results.sort((a,b) => b.score - a.score);
};

// ── PATTI SCORING ─────────────────────────────────────────────────────────
const scorePattis = (data, allowedAnks, role, boostSet=[]) => {
  const n       = data.length;
  const W       = decay(n);
  const allowed = new Set(allowedAnks);
  const boost   = new Set(boostSet);

  const cands = new Set();
  allowedAnks.forEach(a => (FAMILIES[a]||[]).forEach(p => cands.add(p)));
  data.forEach(d => { if (allowed.has(getAnk(d[role]))) cands.add(d[role]); });

  const freq={}, dMap={}, last={};
  data.forEach((d,i) => {
    const p = d[role];
    if (!allowed.has(getAnk(p))) return;
    freq[p]  = (freq[p]||0) + 1;
    dMap[p]  = (dMap[p]||0) + W[i];
    last[p]  = i;
  });
  const maxD = Math.max(...Object.values(dMap), 1);

  return [...cands]
    .filter(p => allowed.has(getAnk(p)))
    .map(p => {
      const d = (dMap[p]||0)/maxD*100;
      const f = freq[p]||0;
      const g = f>0 ? Math.min(Math.max(0,(n-1-last[p])/(n/f)-0.5),2)*30 : 0;
      const b = boost.has(p) ? 25 : 0;
      return { patti:p, score:d*0.55+g*0.30+b*0.15, ank:getAnk(p) };
    })
    .sort((a,b) => b.score - a.score);
};

// ── CP LOGIC ──────────────────────────────────────────────────────────────
const canonicalPatti = p => p.split('').map(Number).sort((a,b)=>a-b).join('');

// FIX #2: canonicalize CP pair order (smaller digit first)
// so "12" and "21" are the same CP regardless of source position
const getSourceCPs = p => {
  const pairs = [[p[0], p[1]], [p[1], p[2]], [p[0], p[2]]];
  return pairs.map(([a, b]) => (a <= b ? a + b : b + a));
};

const cpToPattis = cp => {
  const d1 = Number(cp[0]), d2 = Number(cp[1]);
  return Array.from({length:10}, (_,d3) => {
    const digits = [d1,d2,d3].sort((a,b)=>a-b);
    return { patti:digits.join(''), ank:digits.reduce((a,b)=>a+b,0)%10 };
  });
};

const buildCPAnkMatches = (cpRepeats, ankTier, allScoredCandidates) => {
  const topCPs = new Set(cpRepeats.slice(0,3).map(c => c.cp));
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
  return matches.sort((a,b) => b.score - a.score);
};

const buildCPPanel = (sourcePatti, data, targetAnks=[], role='open') => {
  const cps = getSourceCPs(sourcePatti);

  const hist = {};
  data.forEach(d => {
    const p = canonicalPatti(d[role]);
    hist[p] = (hist[p]||0) + 1;
  });
  const maxH = Math.max(...Object.values(hist), 1);

  const cpPanels = cps.map(cp => {
    const all = cpToPattis(cp);
    const filtered = targetAnks.length > 0
      ? all.filter(x => targetAnks.includes(x.ank))
      : all;
    return {
      cp,
      pattis: filtered
        .map(x => ({ ...x, score:(hist[canonicalPatti(x.patti)]||0)/maxH*100 }))
        .sort((a,b) => b.score - a.score)
    };
  });

  const flat = data.map(d => d[role]);
  const chainHits = new Set();
  for (let i=0; i<flat.length-1; i++) {
    const cpsA = getSourceCPs(flat[i]);
    const cpsB = getSourceCPs(flat[i+1]);
    if (cpsA.some(cp => cps.includes(cp)) && cpsA.some(cp => cpsB.includes(cp)))
      chainHits.add(canonicalPatti(flat[i+1]));
  }

  const srcDigit = sourcePatti.includes('0') ? 0 : Number(sourcePatti[sourcePatti.length-1]);
  const farak    = (10 - srcDigit) % 10;
  const bridges  = [];
  if (farak > 0) {
    const bFreq = {};
    data.forEach(d => {
      if (d[role].includes('0')) bFreq[d[role]] = (bFreq[d[role]]||0) + 1;
    });
    Object.entries(bFreq).sort((a,b)=>b[1]-a[1]).slice(0,4).forEach(([br, freq]) => {
      const d = br.split('').map(Number);
      d[d.indexOf(0)] = farak;
      bridges.push({ bridge:br, cyclePatti:d.sort((a,b)=>a-b).join(''), freq });
    });
  }

  return { sourcePatti, cps, cpPanels, farak, bridges, chainHits:[...chainHits] };
};

const findCPRepeats = (data, targetAnks, lookback=20, role='open', overrides={}) => {
  const recent = data.slice(-lookback);
  const flat   = recent.map(d => d[role]);

  const minFreq  = overrides.minFreq  ?? Math.max(2,  Math.round(lookback/10));
  const gapScale = overrides.gapScale ?? Math.max(20, lookback/2);

  const cpRepeats = {};
  const cpHistory = {};

  flat.forEach((patti, idx) => {
    getSourceCPs(patti).forEach(cp => {
      if (!cpHistory[cp]) cpHistory[cp] = [];
      cpHistory[cp].push(idx);
    });
  });

  Object.entries(cpHistory).forEach(([cp, positions]) => {
    if (positions.length < minFreq) return;

    const freq    = positions.length;
    const lastGap = positions.length >= 2
      ? positions[positions.length-1] - positions[positions.length-2]
      : 999;
    const recency = positions[positions.length-1] / flat.length;

    const score = (freq / lookback * 40) +
                  (Math.max(0, 1 - lastGap/gapScale) * 30) +
                  (recency * 30);

    cpRepeats[cp] = {
      cp, frequency: freq, lastGap, recency,
      score: Math.min(100, score), positions
    };
  });

  const filtered = {};
  Object.entries(cpRepeats).forEach(([cp, info]) => {
    const pattis = cpToPattis(cp);
    if (pattis.some(p => targetAnks.includes(p.ank))) filtered[cp] = info;
  });

  return Object.values(filtered).sort((a,b) => b.score - a.score);
};

// ── CYCLE PATTI BACKTEST ───────────────────────────────────────────────────
// FIX #3: compare against canonicalPatti(flat[k]) so unsorted historical pattis match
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
      const cp = d.sort((a,b)=>a-b).join('');
      tested++;

      for (let k=j+1; k<Math.min(j+1+maxGapAfterBridge, flat.length); k++) {
        // Compare canonical form on both sides
        if (canonicalPatti(flat[k]) === cp) {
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
// ║  BIDIRECTIONAL: JODIS → PANELS and PANELS → JODIS                   ║
// ════════════════════════════════════════════════════════════════════════

const derivePanelsFromJodis = (jodis, topOpenAnks, topCloseAnks) => {
  const openAnkScores = {};
  const closeAnkScores = {};
  jodis.forEach(j => {
    const openAnk = Number(j.jodi[0]);
    const closeAnk = Number(j.jodi[1]);
    const score = j.score;
    openAnkScores[openAnk]   = (openAnkScores[openAnk]  || 0) + score * 1.5;
    closeAnkScores[closeAnk] = (closeAnkScores[closeAnk] || 0) + score * 1.5;
  });
  const openResults = Object.entries(openAnkScores)
    .map(([ank, score]) => ({ ank: Number(ank), score }))
    .sort((a, b) => b.score - a.score);
  const closeResults = Object.entries(closeAnkScores)
    .map(([ank, score]) => ({ ank: Number(ank), score }))
    .sort((a, b) => b.score - a.score);
  return { openAnks: openResults, closeAnks: closeResults };
};

const predictJodisFromPanels = (data, openPattis, closePattis, topOpenAnks, topCloseAnks) => {
  const n = data.length;
  const W = decay(n);
  const results = [];

  const openPanelInfo = openPattis.map(p => ({
    patti: p.patti, score: p.score,
    digits: p.patti.split('').map(Number), ank: p.ank
  }));
  const closePanelInfo = closePattis.map(p => ({
    patti: p.patti, score: p.score,
    digits: p.patti.split('').map(Number), ank: p.ank
  }));

  const panelJodiScores = {};
  for (const openP of openPanelInfo) {
    for (const closeP of closePanelInfo) {
      for (let oi = 0; oi < openP.digits.length; oi++) {
        for (let cj = 0; cj < closeP.digits.length; cj++) {
          const jodi = `${openP.digits[oi]}${closeP.digits[cj]}`;
          const weight = (openP.score / 100) * (closeP.score / 100) * 2;
          panelJodiScores[jodi] = (panelJodiScores[jodi] || 0) + weight;
        }
      }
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
    const prev = data[i-1].jodi, curr = data[i].jodi;
    const fPrev = Math.abs(Number(prev[0]) - Number(prev[1]));
    const fCurr = Math.abs(Number(curr[0]) - Number(curr[1]));
    const key = `${fPrev}->${fCurr}`;
    farakTrans[key] = (farakTrans[key] || 0) + 1;
  }

  const lastJodi = data[n-1].jodi;
  const lastFarak = Math.abs(Number(lastJodi[0]) - Number(lastJodi[1]));

  const seen = new Set();
  for (let oa = 0; oa < 10; oa++) {
    for (let ca = 0; ca < 10; ca++) {
      const jodi = `${oa}${ca}`;
      if (seen.has(jodi)) continue;
      seen.add(jodi);

      const histScore = (jodiDecay[jodi] || 0) / maxJDecay * 100;
      const freqScore = (jodiCnt[jodi] || 0) / n * 100;

      const lastPos = jodiLast[jodi] ?? -1;
      const avgGap  = n / Math.max(jodiCnt[jodi] || 1, 1);
      const gapScore = lastPos >= 0
        ? Math.min(Math.max(0, (n - 1 - lastPos) / avgGap - 0.5), 3) * 15 : 0;

      const fKey = `${lastFarak}->${Math.abs(oa - ca)}`;
      const farakScore = (farakTrans[fKey] || 0) * 5;
      const panelScore = (panelJodiScores[jodi] || 0) * 20;

      const openMatch  = topOpenAnks.some(a => a.ank === oa);
      const closeMatch = topCloseAnks.some(a => a.ank === ca);
      const validationScore = (openMatch && closeMatch) ? 15 : 0;

      const totalScore =
        histScore * 0.20 + freqScore * 0.10 + gapScore * 0.10 +
        farakScore * 0.15 + panelScore * 0.30 + validationScore * 0.15;

      results.push({
        jodi, openDigit: oa, closeDigit: ca, score: totalScore,
        histScore, panelScore: panelScore / 20,
        farak: Math.abs(oa - ca), berij: (oa + ca) % 10,
        openMatch, closeMatch
      });
    }
  }

  results.sort((a, b) => b.score - a.score);

  const selected = [];
  const usedOpen = new Set();
  const usedClose = new Set();
  const usedFarak = new Set();

  for (const r of results) {
    if (selected.length >= 10) break;
    const openCount  = [...usedOpen].filter(d => d === r.openDigit).length;
    const closeCount = [...usedClose].filter(d => d === r.closeDigit).length;
    const farakCount = [...usedFarak].filter(f => f === r.farak).length;
    const highScore  = r.score > 50;
    const bothMatch  = r.openMatch && r.closeMatch;
    if (openCount < 2 || closeCount < 2 || farakCount < 2 || highScore || bothMatch) {
      selected.push(r);
      usedOpen.add(r.openDigit);
      usedClose.add(r.closeDigit);
      usedFarak.add(r.farak);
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

const rebuildPanelsFromJodis = (data, topJodis, originalOpenPattis, originalClosePattis, topOpenAnks, topCloseAnks) => {
  const jodiDerived = derivePanelsFromJodis(topJodis, topOpenAnks, topCloseAnks);

  // FIX #9: average ank scores instead of summing (no longer biased toward anks with more candidates)
  const sumOpen = {}, cntOpen = {};
  originalOpenPattis.forEach(p => {
    sumOpen[p.ank] = (sumOpen[p.ank] || 0) + p.score;
    cntOpen[p.ank] = (cntOpen[p.ank] || 0) + 1;
  });
  const rawOriginalOpen = {};
  Object.keys(sumOpen).forEach(ank => {
    rawOriginalOpen[ank] = sumOpen[ank] / cntOpen[ank];
  });

  const sumClose = {}, cntClose = {};
  originalClosePattis.forEach(p => {
    sumClose[p.ank] = (sumClose[p.ank] || 0) + p.score;
    cntClose[p.ank] = (cntClose[p.ank] || 0) + 1;
  });
  const rawOriginalClose = {};
  Object.keys(sumClose).forEach(ank => {
    rawOriginalClose[ank] = sumClose[ank] / cntClose[ank];
  });

  const maxOriginalOpen  = Math.max(...Object.values(rawOriginalOpen), 1);
  const maxOriginalClose = Math.max(...Object.values(rawOriginalClose), 1);
  const maxJodiOpen      = Math.max(...jodiDerived.openAnks.map(a => a.score), 1);
  const maxJodiClose     = Math.max(...jodiDerived.closeAnks.map(a => a.score), 1);

  const mergedOpenAnks  = {};
  const mergedCloseAnks = {};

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

  const sortedOpen  = Object.entries(mergedOpenAnks)
    .map(([ank, score]) => ({ ank: Number(ank), score }))
    .sort((a, b) => b.score - a.score);
  const sortedClose = Object.entries(mergedCloseAnks)
    .map(([ank, score]) => ({ ank: Number(ank), score }))
    .sort((a, b) => b.score - a.score);

  const topMergedOpen  = sortedOpen.slice(0, 5).map(a => a.ank);
  const topMergedClose = sortedClose.slice(0, 5).map(a => a.ank);

  const mergedOpenPattis  = scorePattis(data, topMergedOpen,  'open',  []);
  const mergedClosePattis = scorePattis(data, topMergedClose, 'close', []);

  return {
    openAnks: sortedOpen,
    closeAnks: sortedClose,
    openPattis: mergedOpenPattis.slice(0, 8),
    closePattis: mergedClosePattis.slice(0, 8),
    jodiDerivedOpen: jodiDerived.openAnks,
    jodiDerivedClose: jodiDerived.closeAnks
  };
};

// ════════════════════════════════════════════════════════════════════════
// ║  FULL PREDICT (SHARED BY REPORT AND BACKTEST)                      ║
// ════════════════════════════════════════════════════════════════════════

const fullPredict = (data) => {
  const openAnks  = scoreAnks(data, 'open');
  const closeAnks = scoreAnks(data, 'close');
  const top5Open  = openAnks.slice(0, 5);
  const top5Close = closeAnks.slice(0, 5);

  const jodis = scoreJodis(data, top5Open, top5Close);

  const lastOpen  = data[data.length-1].open;
  const lastClose = data[data.length-1].close;

  const cpOpen  = buildCPPanel(lastOpen,  data, top5Open.map(a=>a.ank),  'open');
  const cpClose = buildCPPanel(lastClose, data, top5Close.map(a=>a.ank), 'close');

  const openCPRepeats  = findCPRepeats(data, top5Open.map(a=>a.ank),  20, 'open');
  const closeCPRepeats = findCPRepeats(data, top5Close.map(a=>a.ank), 20, 'close');

  const boostSet = [
    ...cpOpen.cpPanels.flatMap(c => c.pattis.slice(0,3).map(x=>x.patti)),
    ...cpClose.cpPanels.flatMap(c => c.pattis.slice(0,3).map(x=>x.patti)),
  ];

  const openPattis  = scorePattis(data, top5Open.map(a=>a.ank),  'open',  boostSet).slice(0,8);
  const closePattis = scorePattis(data, top5Close.map(a=>a.ank), 'close', boostSet).slice(0,8);

  const panelJodis = predictJodisFromPanels(data, openPattis, closePattis, top5Open, top5Close);

  const traditionalJodis = jodis.slice(0, 15);

  // FIX #7 & #8: normalize both score sets to 0-100 before blending
  // FIX #8: remove the `< 15` cap so traditional-only jodis can still enter top-10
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
    const combinedScore = (normPanel * 0.6) + (normTrad * 0.4);
    const bonus = (pj.openMatch && pj.closeMatch) ? 10 : 0;
    combinedJodis.push({
      jodi: pj.jodi, score: combinedScore + bonus,
      panelScore: normPanel, traditionalScore: normTrad,
      openDigit: pj.openDigit, closeDigit: pj.closeDigit,
      farak: pj.farak, berij: pj.berij,
      validated: pj.openMatch && pj.closeMatch
    });
  });
  traditionalJodis.forEach(tj => {
    if (seenJodis.has(tj.jodi)) return;
    seenJodis.add(tj.jodi);
    const normTrad = tj.score / maxTrad * 100;
    combinedJodis.push({
      jodi: tj.jodi, score: normTrad * 0.7,   // 30% penalty for no panel support
      panelScore: 0, traditionalScore: normTrad,
      openDigit: Number(tj.jodi[0]), closeDigit: Number(tj.jodi[1]),
      farak: Math.abs(Number(tj.jodi[0]) - Number(tj.jodi[1])),
      berij: (Number(tj.jodi[0]) + Number(tj.jodi[1])) % 10,
      validated: false
    });
  });
  combinedJodis.sort((a, b) => b.score - a.score);
  const top10Jodis = combinedJodis.slice(0, 10);

  const allAnks = [0,1,2,3,4,5,6,7,8,9];
  const openPattisFull  = scorePattis(data, allAnks, 'open',  boostSet);
  const closePattisFull = scorePattis(data, allAnks, 'close', boostSet);

  const rebuiltPanels = rebuildPanelsFromJodis(
    data, top10Jodis, openPattisFull, closePattisFull, top5Open, top5Close
  );

  const finalPanelJodis = predictJodisFromPanels(
    data,
    rebuiltPanels.openPattis, rebuiltPanels.closePattis,
    rebuiltPanels.openAnks.slice(0, 5), rebuiltPanels.closeAnks.slice(0, 5)
  );

  // FIX #7 & #8 continued: normalize again for final merge
  const maxFinalPanel = Math.max(...finalPanelJodis.map(p => p.score), 1);
  const maxCombined   = Math.max(...combinedJodis.map(c => c.score), 1);

  const finalCombined = [];
  const finalSeen = new Set();

  finalPanelJodis.forEach(pj => {
    if (finalSeen.has(pj.jodi)) return;
    finalSeen.add(pj.jodi);
    const trad = traditionalJodis.find(t => t.jodi === pj.jodi);
    const origScore = combinedJodis.find(c => c.jodi === pj.jodi)?.score || 0;
    const normPanel  = pj.score / maxFinalPanel * 100;
    const normOrig   = origScore / maxCombined * 100;
    const normTrad   = trad ? (trad.score / maxTrad * 100) : 0;
    const combinedScore = (normPanel * 0.4) + (normOrig * 0.3) + (normTrad * 0.3);
    const bonus = (pj.openMatch && pj.closeMatch) ? 15 : 0;
    finalCombined.push({
      jodi: pj.jodi, score: combinedScore + bonus,
      panelScore: normPanel, traditionalScore: normTrad,
      openDigit: pj.openDigit, closeDigit: pj.closeDigit,
      farak: pj.farak, berij: pj.berij,
      validated: pj.openMatch && pj.closeMatch,
      fromRebuild: true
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

  // Original panel merge
  const cpOpenSet  = new Map();
  const cpCloseSet = new Map();
  cpOpen.cpPanels.forEach(item => item.pattis.forEach(x => {
    cpOpenSet.set(x.patti, (cpOpenSet.get(x.patti)||0) + x.score + 30);
  }));
  cpClose.cpPanels.forEach(item => item.pattis.forEach(x => {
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

  const chainOpenSet  = new Set(cpOpen.chainHits);
  const chainCloseSet = new Set(cpClose.chainHits);
  const cycleOpenSet  = new Set(cpOpen.bridges.map(b => b.cyclePatti));
  const cycleCloseSet = new Set(cpClose.bridges.map(b => b.cyclePatti));

  const openCands = scorePattis(data, top5Open.map(a => a.ank), 'open', []);
  const openFinalAll = openCands.map(p => {
    const cp = canonicalPatti(p.patti);
    const cpScore     = cpOpenSet.get(cp) || 0;
    const chainScore  = chainOpenSet.has(cp) ? 20 : 0;
    const cycleScore  = cycleOpenSet.has(cp) ? 10 : 0;
    const repeatScore = cpRepeatOpenMap.get(cp) || 0;
    return {
      patti: p.patti, ank: p.ank,
      score: p.score*0.35 + cpScore*0.25 + chainScore*0.15 + cycleScore*0.10 + repeatScore*0.15,
      repeatScore
    };
  }).sort((a,b) => b.score - a.score);
  const openFinal = openFinalAll.slice(0, 8);

  const closeCands = scorePattis(data, top5Close.map(a => a.ank), 'close', []);
  const closeFinalAll = closeCands.map(p => {
    const cp = canonicalPatti(p.patti);
    const cpScore     = cpCloseSet.get(cp) || 0;
    const chainScore  = chainCloseSet.has(cp) ? 20 : 0;
    const cycleScore  = cycleCloseSet.has(cp) ? 10 : 0;
    const repeatScore = cpRepeatCloseMap.get(cp) || 0;
    return {
      patti: p.patti, ank: p.ank,
      score: p.score*0.35 + cpScore*0.25 + chainScore*0.15 + cycleScore*0.10 + repeatScore*0.15,
      repeatScore
    };
  }).sort((a,b) => b.score - a.score);
  const closeFinal = closeFinalAll.slice(0, 8);

  return {
    openAnks, closeAnks, top5Open, top5Close,
    jodis, top4Jodi: jodis.filter(j=>j.coR>0||j.coH>0).slice(0,4),
    cpOpen, cpClose, openCPRepeats, closeCPRepeats,
    openFinal, closeFinal, openFinalAll, closeFinalAll,
    rebuiltPanels, finalTop10, finalCombined,

    sections: {
      rebuilt: {
        openPattis: rebuiltPanels.openPattis,
        closePattis: rebuiltPanels.closePattis,
        openAnks: rebuiltPanels.openAnks.slice(0, 5),
        closeAnks: rebuiltPanels.closeAnks.slice(0, 5),
      },
      original: {
        openPattis: openFinal,
        closePattis: closeFinal,
        openAnks: top5Open,
        closeAnks: top5Close,
      },
      cp: {
        openPattis: cpOpen.cpPanels.flatMap(p => p.pattis),
        closePattis: cpClose.cpPanels.flatMap(p => p.pattis),
      },
      chain: {
        openHits: cpOpen.chainHits,
        closeHits: cpClose.chainHits,
      },
      cycle: {
        openPattis: cpOpen.bridges.map(b => b.cyclePatti),
        closePattis: cpClose.bridges.map(b => b.cyclePatti),
      },
      jodis: finalTop10,
    }
  };
};

// ════════════════════════════════════════════════════════════════════════
// ║  BACKTEST                                                          ║
// ════════════════════════════════════════════════════════════════════════

const runBacktestByDay = (allData, options = {}) => {
  // FIX #11: bump minHistory from 30 to 50 (30 is ~5 weeks — too thin)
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
    total: 0,
    openPanelStrict: 0, openPanelAny: 0,
    closePanelStrict: 0, closePanelAny: 0,
    openAnkStrict: 0, openAnkAny: 0,
    closeAnkStrict: 0, closeAnkAny: 0,
    bothAnkStrict: 0, bothAnkAny: 0,
    jodiHit: 0,
    openAnkToCloseStrict: 0, openAnkToCloseAny: 0,
    closeAnkToOpenStrict: 0, closeAnkToOpenAny: 0,
    openPattiToCloseStrict: 0, openPattiToCloseAny: 0,
    closePattiToOpenStrict: 0, closePattiToOpenAny: 0,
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

    const anyOpenPattiSet = new Set([
      ...s.rebuilt.openPattis.map(p => p.patti),
      ...s.original.openPattis.map(p => p.patti),
      ...s.cp.openPattis.map(p => p.patti),
      ...s.chain.openHits,
      ...s.cycle.openPattis,
    ]);
    const anyClosePattiSet = new Set([
      ...s.rebuilt.closePattis.map(p => p.patti),
      ...s.original.closePattis.map(p => p.patti),
      ...s.cp.closePattis.map(p => p.patti),
      ...s.chain.closeHits,
      ...s.cycle.closePattis,
    ]);
    const anyOpenAnkSet = new Set([
      ...s.rebuilt.openAnks.map(a => a.ank),
      ...s.original.openAnks.map(a => a.ank),
    ]);
    const anyCloseAnkSet = new Set([
      ...s.rebuilt.closeAnks.map(a => a.ank),
      ...s.original.closeAnks.map(a => a.ank),
    ]);
    const jodiSet = new Set(s.jodis.map(j => j.jodi));

    const st = stats[dayName];
    st.total++;

    if (rebuiltOpenPattiSet.has(actual.open))         st.openPanelStrict++;
    if (anyOpenPattiSet.has(actual.open))             st.openPanelAny++;
    if (rebuiltClosePattiSet.has(actual.close))       st.closePanelStrict++;
    if (anyClosePattiSet.has(actual.close))           st.closePanelAny++;
    if (rebuiltOpenAnkSet.has(actualOpenAnk))         st.openAnkStrict++;
    if (anyOpenAnkSet.has(actualOpenAnk))             st.openAnkAny++;
    if (rebuiltCloseAnkSet.has(actualCloseAnk))       st.closeAnkStrict++;
    if (anyCloseAnkSet.has(actualCloseAnk))           st.closeAnkAny++;
    if (rebuiltOpenAnkSet.has(actualOpenAnk) && rebuiltCloseAnkSet.has(actualCloseAnk)) st.bothAnkStrict++;
    if (anyOpenAnkSet.has(actualOpenAnk) && anyCloseAnkSet.has(actualCloseAnk))         st.bothAnkAny++;
    if (jodiSet.has(actual.jodi))                     st.jodiHit++;

    if (rebuiltOpenAnkSet.has(actualCloseAnk))        st.openAnkToCloseStrict++;
    if (anyOpenAnkSet.has(actualCloseAnk))            st.openAnkToCloseAny++;
    if (rebuiltCloseAnkSet.has(actualOpenAnk))        st.closeAnkToOpenStrict++;
    if (anyCloseAnkSet.has(actualOpenAnk))            st.closeAnkToOpenAny++;
    if (rebuiltOpenPattiSet.has(actual.close))        st.openPattiToCloseStrict++;
    if (anyOpenPattiSet.has(actual.close))            st.openPattiToCloseAny++;
    if (rebuiltClosePattiSet.has(actual.open))        st.closePattiToOpenStrict++;
    if (anyClosePattiSet.has(actual.open))            st.closePattiToOpenAny++;

    if (progress && (k + 1) % 10 === 0) {
      process.stderr.write('\r  Backtest: ' + (k + 1) + '/' + testIndices.length + ' done   ');
    }
  }
  if (progress) process.stderr.write('\r  Backtest: ' + testIndices.length + '/' + testIndices.length + ' done   \n');

  // FIX #12: compute actual tested count from accumulated stats
  const actualTested = DAY_NAMES.reduce((s, d) => s + stats[d].total, 0);

  return {
    stats,
    requested: testIndices.length,
    tested: actualTested,
    skippedNoDay, minHistory,
    days: allowedDays ? [...allowedDays] : null,
  };
};

const pct = (n, t) => t > 0 ? (n/t*100).toFixed(1) + '%' : '-';

const printBacktest = (result) => {
  const { stats, tested, requested, skippedNoDay, minHistory, days } = result;
  const LINE = '═'.repeat(84);

  console.log('\n' + LINE);
  console.log('  DAY-BASED BACKTEST');
  console.log('  min history: ' + minHistory +
              '   requested: ' + requested +
              '   tested: ' + tested +
              '   day filter: ' + (days ? days.join(',') : 'all') +
              (skippedNoDay > 0 ? '   skipped no-day: ' + skippedNoDay : ''));
  console.log(LINE);

  if (tested === 0) {
    console.log('\n  No testable draws.');
    console.log('  Backtest needs draws that carry day-of-week info.');
    console.log('  (Grid layouts like sridevi.html supply it; flat files need a date cell.)\n');
    return;
  }

  const fmtRatio = (n, t) => t > 0 ? n + '/' + t : '-';
  const fmtPair  = (strict, any, t) => t > 0 ? strict + '/' + any : '-';
  const pad      = (s, w) => String(s).padStart(w);

  const T = {
    total: 0,
    openPanelStrict: 0, openPanelAny: 0, closePanelStrict: 0, closePanelAny: 0,
    openAnkStrict: 0, openAnkAny: 0, closeAnkStrict: 0, closeAnkAny: 0,
    bothAnkStrict: 0, bothAnkAny: 0, jodiHit: 0,
    openAnkToCloseStrict: 0, openAnkToCloseAny: 0,
    closeAnkToOpenStrict: 0, closeAnkToOpenAny: 0,
    openPattiToCloseStrict: 0, openPattiToCloseAny: 0,
    closePattiToOpenStrict: 0, closePattiToOpenAny: 0,
  };
  DAY_NAMES.forEach(d => {
    const s = stats[d];
    if (s.total === 0) return;
    Object.keys(T).forEach(k => { T[k] += s[k]; });
  });

  console.log('\n  PRIMARY   (panel = exact patti, ank = family;  strict = rebuilt panel only, any = union of all sections)');
  console.log('  ┌──────┬───────┬─────────────┬─────────────┬─────────────┬─────────────┬─────────────┬─────────┐');
  console.log('  │ DAY  │ TESTS │ OPEN-PNL    │ CLOSE-PNL   │ OPEN-ANK    │ CLOSE-ANK   │ BOTH-ANK    │ JODI    │');
  console.log('  │      │       │ strict/any  │ strict/any  │ strict/any  │ strict/any  │ strict/any  │         │');
  console.log('  ├──────┼───────┼─────────────┼─────────────┼─────────────┼─────────────┼─────────────┼─────────┤');

  DAY_NAMES.forEach(d => {
    const s = stats[d];
    if (s.total === 0) return;
    console.log('  │ ' + d.padEnd(4) + ' │ ' + pad(s.total, 5) + ' │ ' +
      pad(fmtPair(s.openPanelStrict, s.openPanelAny, s.total), 11) + ' │ ' +
      pad(fmtPair(s.closePanelStrict, s.closePanelAny, s.total), 11) + ' │ ' +
      pad(fmtPair(s.openAnkStrict, s.openAnkAny, s.total), 11) + ' │ ' +
      pad(fmtPair(s.closeAnkStrict, s.closeAnkAny, s.total), 11) + ' │ ' +
      pad(fmtPair(s.bothAnkStrict, s.bothAnkAny, s.total), 11) + ' │ ' +
      pad(fmtRatio(s.jodiHit, s.total), 7) + ' │');
  });
  console.log('  ├──────┼───────┼─────────────┼─────────────┼─────────────┼─────────────┼─────────────┼─────────┤');
  console.log('  │ TOT  │ ' + pad(T.total, 5) + ' │ ' +
    pad(fmtPair(T.openPanelStrict, T.openPanelAny, T.total), 11) + ' │ ' +
    pad(fmtPair(T.closePanelStrict, T.closePanelAny, T.total), 11) + ' │ ' +
    pad(fmtPair(T.openAnkStrict, T.openAnkAny, T.total), 11) + ' │ ' +
    pad(fmtPair(T.closeAnkStrict, T.closeAnkAny, T.total), 11) + ' │ ' +
    pad(fmtPair(T.bothAnkStrict, T.bothAnkAny, T.total), 11) + ' │ ' +
    pad(fmtRatio(T.jodiHit, T.total), 7) + ' │');
  console.log('  └──────┴───────┴─────────────┴─────────────┴─────────────┴─────────────┴─────────────┴─────────┘');

  console.log('  Aggregate:  open-panel ' + pct(T.openPanelStrict, T.total) + '/' + pct(T.openPanelAny, T.total) +
              '   close-panel ' + pct(T.closePanelStrict, T.total) + '/' + pct(T.closePanelAny, T.total) +
              '   open-ank ' + pct(T.openAnkStrict, T.total) + '/' + pct(T.openAnkAny, T.total) +
              '   close-ank ' + pct(T.closeAnkStrict, T.total) + '/' + pct(T.closeAnkAny, T.total) +
              '   both-ank ' + pct(T.bothAnkStrict, T.total) + '/' + pct(T.bothAnkAny, T.total) +
              '   jodi ' + pct(T.jodiHit, T.total));

  console.log('\n  VICE VERSA   (open prediction checked against close actual, and reverse)');
  console.log('  ┌──────┬──────────────────┬──────────────────┬───────────────────┬───────────────────┐');
  console.log('  │ DAY  │ OPEN-ANK→CLOSE   │ CLOSE-ANK→OPEN   │ OPEN-PATTI→CLOSE  │ CLOSE-PATTI→OPEN  │');
  console.log('  │      │ strict/any       │ strict/any       │ strict/any        │ strict/any        │');
  console.log('  ├──────┼──────────────────┼──────────────────┼───────────────────┼───────────────────┤');

  DAY_NAMES.forEach(d => {
    const s = stats[d];
    if (s.total === 0) return;
    console.log('  │ ' + d.padEnd(4) + ' │ ' +
      pad(fmtPair(s.openAnkToCloseStrict, s.openAnkToCloseAny, s.total), 16) + ' │ ' +
      pad(fmtPair(s.closeAnkToOpenStrict, s.closeAnkToOpenAny, s.total), 16) + ' │ ' +
      pad(fmtPair(s.openPattiToCloseStrict, s.openPattiToCloseAny, s.total), 17) + ' │ ' +
      pad(fmtPair(s.closePattiToOpenStrict, s.closePattiToOpenAny, s.total), 17) + ' │');
  });
  console.log('  ├──────┼──────────────────┼──────────────────┼───────────────────┼───────────────────┤');
  console.log('  │ TOT  │ ' +
    pad(fmtPair(T.openAnkToCloseStrict, T.openAnkToCloseAny, T.total), 16) + ' │ ' +
    pad(fmtPair(T.closeAnkToOpenStrict, T.closeAnkToOpenAny, T.total), 16) + ' │ ' +
    pad(fmtPair(T.openPattiToCloseStrict, T.openPattiToCloseAny, T.total), 17) + ' │ ' +
    pad(fmtPair(T.closePattiToOpenStrict, T.closePattiToOpenAny, T.total), 17) + ' │');
  console.log('  └──────┴──────────────────┴──────────────────┴───────────────────┴───────────────────┘');

  console.log('  Aggregate:  open-ank→close ' + pct(T.openAnkToCloseStrict, T.total) + '/' + pct(T.openAnkToCloseAny, T.total) +
              '   close-ank→open ' + pct(T.closeAnkToOpenStrict, T.total) + '/' + pct(T.closeAnkToOpenAny, T.total) +
              '   open-patti→close ' + pct(T.openPattiToCloseStrict, T.total) + '/' + pct(T.openPattiToCloseAny, T.total) +
              '   close-patti→open ' + pct(T.closePattiToOpenStrict, T.total) + '/' + pct(T.closePattiToOpenAny, T.total));

  const thin = DAY_NAMES.filter(d => stats[d].total > 0 && stats[d].total < 20);
  if (thin.length > 0) {
    console.log('\n  ⚠ Small per-day sample: ' +
      thin.map(d => d + '=' + stats[d].total).join(', ') +
      ' — treat these as indicative, not conclusive. Run more tests for reliable stats.');
  }

  console.log('\n' + LINE + '\n');
};

// ════════════════════════════════════════════════════════════════════════
// ║  MAIN PREDICTION REPORT                                            ║
// ════════════════════════════════════════════════════════════════════════

const run = (filePath, daysLimit) => {
  const html  = fs.readFileSync(filePath,'utf-8');
  const all   = parse(html);
  const name  = path.basename(filePath, path.extname(filePath)).toUpperCase();
  const today = new Date().toLocaleDateString('en-GB');
  const LINE  = '═'.repeat(70);

  if (all.length < 20) { console.log('Not enough data (need 20+ draws)'); return; }

  const data = (daysLimit && daysLimit>0 && daysLimit<all.length) ? all.slice(-daysLimit) : all;

  const P = fullPredict(data);
  const { openAnks, closeAnks, top5Open, top5Close, cpOpen, cpClose,
          openCPRepeats, closeCPRepeats, openFinal, closeFinal,
          openFinalAll, closeFinalAll, rebuiltPanels, finalTop10 } = P;

  const cyclePattiTier = {};
  [cpOpen.bridges, cpClose.bridges].forEach(bridges => {
    bridges.slice(0,3).forEach((b,i) => {
      cyclePattiTier[b.cyclePatti] = i === 0 ? 'STRONG' : 'NORMAL';
    });
  });

  const cycleWatch = [
    ...cpOpen.bridges.slice(0,3).map(b => b.bridge + SYMBOLS.bridgeArrow + b.cyclePatti + ' [' + cyclePattiTier[b.cyclePatti] + ']'),
    ...cpClose.bridges.slice(0,3).map(b => b.bridge + SYMBOLS.bridgeArrow + b.cyclePatti + ' [' + cyclePattiTier[b.cyclePatti] + ']'),
  ].filter((v,i,a) => a.indexOf(v) === i).slice(0,6);

  const bt = backtestCyclePatti(data, 6, 6);

  console.log('\n' + LINE);
  console.log('  ' + name + '  \u2014  ' + today + '  (using ' + data.length + ' of ' + all.length + ' draws)');
  console.log(LINE);
  console.log('  LEGEND  ' + SYMBOLS.strongRepeat + ' strong CP repeat (>50)   ' +
                              SYMBOLS.moderateRepeat + ' moderate CP repeat (>30)   ' +
                              SYMBOLS.bridgeArrow + ' bridge \u2192 cycle patti   ' +
                              SYMBOLS.confirmedHit + ' confirmed backtest hit   ' +
                              SYMBOLS.fromJodi + ' derived from Jodi feedback');

  const openAnkTier = {};
  rebuiltPanels.openAnks.slice(0,5).forEach((a,i) => { openAnkTier[a.ank] = i < 2 ? 'STRONG' : 'NORMAL'; });
  const closeAnkTier = {};
  rebuiltPanels.closeAnks.slice(0,5).forEach((a,i) => { closeAnkTier[a.ank] = i < 2 ? 'STRONG' : 'NORMAL'; });

  console.log('\n  🎯 TOP ANK  (2 STRONG + 3 NORMAL per side):');
  console.log('     Open:');
  rebuiltPanels.openAnks.slice(0,5).forEach((a,i) => {
    console.log('       ' + (i+1) + '. Ank ' + a.ank + '  score ' + a.score.toFixed(1) + '  [' + openAnkTier[a.ank] + ']');
  });
  console.log('     Close:');
  rebuiltPanels.closeAnks.slice(0,5).forEach((a,i) => {
    console.log('       ' + (i+1) + '. Ank ' + a.ank + '  score ' + a.score.toFixed(1) + '  [' + closeAnkTier[a.ank] + ']');
  });

  const jodiTier = jodi => {
    const oTier = openAnkTier[Number(jodi[0])];
    const cTier = closeAnkTier[Number(jodi[1])];
    return (oTier === 'STRONG' && cTier === 'STRONG') ? 'STRONG' : 'NORMAL';
  };

  console.log('\n  🎯 TOP 10 JODIS (Bidirectional: Panels ↔ Jodis):');
  console.log('  ┌────┬──────┬─────────┬──────────┬──────────┬───────┬───────┬──────────┬─────────┬────────┐');
  console.log('  │ #  │ JODI │ SCORE   │ PANEL    │ TRAD     │ FARAK │ BERIJ │ JODI→    │ STATUS  │ TIER   │');
  console.log('  │    │      │         │ SCORE    │ SCORE    │       │       │ PANEL?   │         │        │');
  console.log('  ├────┼──────┼─────────┼──────────┼──────────┼───────┼───────┼──────────┼─────────┼────────┤');

  finalTop10.forEach((j, idx) => {
    const indicator = j.validated ? ' ✓' : '';
    const fromRebuild = j.fromRebuild ? ' ' + SYMBOLS.fromJodi : '   ';
    const status = j.validated ? 'VALID' : 'PENDING';
    const tier = jodiTier(j.jodi);
    console.log(`  │ ${(idx+1).toString().padStart(2)} │ ${j.jodi}   │ ${j.score.toFixed(1).padStart(7)} │ ${j.panelScore.toFixed(1).padStart(8)} │ ${j.traditionalScore.toFixed(1).padStart(8)} │   ${j.farak}    │   ${j.berij}   │  ${fromRebuild}    │ ${status.padStart(7)} │ ${tier.padStart(6)} │${indicator}`);
  });
  console.log('  └────┴──────┴─────────┴──────────┴──────────┴───────┴───────┴──────────┴─────────┴────────┘');
  console.log('  ✓ = Jodi matches both predicted Open and Close Anks');
  console.log('  ' + SYMBOLS.fromJodi + ' = Jodi-derived panel Anks were used in prediction');
  console.log('  TIER: STRONG = both open+close digit Anks are STRONG-tier, else NORMAL');

  console.log('\n  📋 REBUILT PANELS (from Jodi feedback):');
  console.log('     Open (Jodi→Panel):');
  rebuiltPanels.openPattis.slice(0,5).forEach((p, idx) => {
    const fromJodi = rebuiltPanels.jodiDerivedOpen.some(a => a.ank === p.ank) ? ' ' + SYMBOLS.fromJodi : '';
    const tier = openAnkTier[p.ank] || 'NORMAL';
    console.log('          ' + (idx+1) + '. ' + p.patti + ' (ank=' + p.ank + ', score=' + p.score.toFixed(1) + fromJodi + ')  [' + tier + ']');
  });
  console.log('\n     Close (Jodi→Panel):');
  rebuiltPanels.closePattis.slice(0,5).forEach((p, idx) => {
    const fromJodi = rebuiltPanels.jodiDerivedClose.some(a => a.ank === p.ank) ? ' ' + SYMBOLS.fromJodi : '';
    const tier = closeAnkTier[p.ank] || 'NORMAL';
    console.log('          ' + (idx+1) + '. ' + p.patti + ' (ank=' + p.ank + ', score=' + p.score.toFixed(1) + fromJodi + ')  [' + tier + ']');
  });

  console.log('\n  PANEL   Open (original):');
  openFinal.forEach((p, idx) => {
    const tier = openAnkTier[p.ank] || 'NORMAL';
    console.log('          ' + (idx+1) + '. ' + p.patti + ' (ank=' + p.ank + ', score=' + p.score.toFixed(1) + getRepeatIndicator(p.repeatScore) + ')  [' + tier + ']');
  });
  console.log('\n          Close (original):');
  closeFinal.forEach((p, idx) => {
    const tier = closeAnkTier[p.ank] || 'NORMAL';
    console.log('          ' + (idx+1) + '. ' + p.patti + ' (ank=' + p.ank + ', score=' + p.score.toFixed(1) + getRepeatIndicator(p.repeatScore) + ')  [' + tier + ']');
  });

  const cpTier = score => score > 50 ? 'STRONG' : 'NORMAL';

  if (openCPRepeats.length > 0 || closeCPRepeats.length > 0) {
    console.log('\n  CP REPEATS  (role-aware: open vs close computed independently):');
    if (openCPRepeats.length > 0) {
      console.log('    Open CPs:');
      openCPRepeats.slice(0,3).forEach(cpData => {
        console.log('      CP ' + cpData.cp + ' (freq=' + cpData.frequency + ', score=' + cpData.score.toFixed(1) + ')  [' + cpTier(cpData.score) + ']');
      });
    }
    if (closeCPRepeats.length > 0) {
      console.log('    Close CPs:');
      closeCPRepeats.slice(0,3).forEach(cpData => {
        console.log('      CP ' + cpData.cp + ' (freq=' + cpData.frequency + ', score=' + cpData.score.toFixed(1) + ')  [' + cpTier(cpData.score) + ']');
      });
    }
  }

  const openCPAnkMatches  = buildCPAnkMatches(openCPRepeats,  openAnkTier,  openFinalAll);
  const closeCPAnkMatches = buildCPAnkMatches(closeCPRepeats, closeAnkTier, closeFinalAll);

  if (openCPAnkMatches.length > 0 || closeCPAnkMatches.length > 0) {
    console.log('\n  🎯 CP + STRONG ANK MATCHES  (pattis matching a displayed CP AND a STRONG Ank):');
    if (openCPAnkMatches.length > 0) {
      console.log('    Open:');
      openCPAnkMatches.forEach(m => {
        console.log('      ' + m.patti + ' (ank=' + m.ank + ', matched CP=' + m.matchedCP + ', overall score=' + m.score.toFixed(2) + ')');
      });
    }
    if (closeCPAnkMatches.length > 0) {
      console.log('    Close:');
      closeCPAnkMatches.forEach(m => {
        console.log('      ' + m.patti + ' (ank=' + m.ank + ', matched CP=' + m.matchedCP + ', overall score=' + m.score.toFixed(2) + ')');
      });
    }
  }

  if (cycleWatch.length > 0)
    console.log('\n  CYCLE   ' + cycleWatch.join('   ') + '   (bridge patti \u2192 play cycle patti)');

  console.log('\n  CYCLE BACKTEST over ' + data.length + ' draws:');
  console.log('  Tested ' + bt.tested + ' bridge chains  \u2192  ' +
              bt.hits + ' hits  (' + bt.hitRate.toFixed(1) + '% hit rate)');
  if (bt.examples.length > 0) {
    console.log('  Recent confirmed chains:');
    bt.examples.slice(0,3).forEach(e => {
      const tier = cyclePattiTier[e.cp] || 'NORMAL';
      console.log('    ' + e.src + ' ' + SYMBOLS.bridgeArrow + ' bridge ' + e.bridge + ' ' + SYMBOLS.bridgeArrow + ' cycle ' + e.cp + ' ' + SYMBOLS.confirmedHit + '  [' + tier + ']');
    });
  }

  console.log('\n' + LINE + '\n');
};

// ── ENTRY ──────────────────────────────────────────────────────────────────
// FIX #15: corrected usage message (was "BugsSheet.js")
const filePath = process.argv[2];
if (!filePath) {
  console.log('Usage: node fixed_v4.js ./inputData/sridevi.html');
  process.exit(1);
}

const readline = require('readline');
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });

const allData = parse(fs.readFileSync(filePath, 'utf-8'));

console.log('\n📂 ' + path.basename(filePath) + '  \u2014  ' + allData.length + ' total draws available');

// FIX #10: derive active days from parsed data — Kalyan → Mon..Sat, Sunday markets → all 7
const presentDays = new Set(allData.map(d => d.day).filter(d => d !== null && d !== undefined));
const activeDays = DAY_NAMES.filter((_, i) => presentDays.has(i));

// Day coverage
const dayCoverage = [0,0,0,0,0,0,0];
let noDay = 0;
allData.forEach(d => {
  if (d.day === null || d.day === undefined) noDay++;
  else dayCoverage[d.day]++;
});
console.log('   Day coverage: ' +
  activeDays.map(n => n + ':' + dayCoverage[DAY_NAMES.indexOf(n)]).join('  ') +
  (noDay > 0 ? '   (no-day: ' + noDay + ')' : ''));
if (activeDays.length < 7) {
  const missing = DAY_NAMES.filter(d => !activeDays.includes(d));
  console.log('   (market does not run on: ' + missing.join(', ') + ')');
}

// Red-jodi coverage (informational)
const redCount = allData.filter(d => d.isRed).length;
if (redCount > 0) {
  console.log('   Red jodis in data: ' + redCount + ' (' + (redCount/allData.length*100).toFixed(1) + '%)');
}

// FAMILIES completeness warning
const knownFamilies = new Set(Object.values(FAMILIES).flat());
const missingFam = new Set();
allData.forEach(d => {
  if (!knownFamilies.has(d.open))  missingFam.add(d.open);
  if (!knownFamilies.has(d.close)) missingFam.add(d.close);
});
if (missingFam.size > 0) {
  const sample = [...missingFam].slice(0, 5).join(', ');
  console.log('   ⚠ ' + missingFam.size + ' historical pattis not in FAMILIES table (first 5: ' + sample + ')');
  console.log('     — these are still scored via historical frequency; FAMILIES is used only for canonical families.');
}

// Auto-suggest test count (uses new minHistory=50)
const suggestTestCount = (dataLength, minHistory = 50) => {
  const available = dataLength - minHistory;
  if (available < 20) return Math.max(0, available);
  return Math.min(500, Math.max(100, Math.floor(available / 7) * 7));
};
const suggested = suggestTestCount(allData.length);

console.log('\n   1. Last 30 draws   (recent form only)');
console.log('   2. Last 60 draws');
console.log('   3. Last 90 draws   (recommended)');
console.log('   4. Last 180 draws');
console.log('   5. All ' + allData.length + ' draws');
console.log('   Or type any number (e.g. 45)\n');

rl.question('How many draws to use? ', answer => {
  const presets = { '1':30, '2':60, '3':90, '4':180, '5':0 };
  let days = presets[answer.trim()] !== undefined ? presets[answer.trim()] : parseInt(answer.trim());
  if (isNaN(days)) days = 0;

  run(filePath, days);

  rl.question('Run day-based backtest?  (y = ' + suggested + ' tests / number = custom / Enter = skip): ', ans1 => {
    const t1 = (ans1 || '').trim().toLowerCase();
    const wantBacktest = t1 === 'y' || t1 === 'yes' || /^\d+$/.test(t1);
    if (!wantBacktest) { rl.close(); return; }

    const maxTests = /^\d+$/.test(t1) ? Math.max(1, parseInt(t1)) : suggested;

    rl.question('Day filter?  (Enter = all, or e.g. Mon, or Mon,Wed): ', ans2 => {
      rl.close();
      const dayStr = (ans2 || '').trim();
      let dayFilter = null;
      if (dayStr.length > 0 && dayStr.toLowerCase() !== 'all') {
        const tokens = dayStr.split(',').map(s => s.trim()).filter(Boolean);
        const valid = tokens.filter(t =>
          DAY_NAMES.some(dn => dn.toLowerCase() === t.toLowerCase())
        ).map(t =>
          DAY_NAMES.find(dn => dn.toLowerCase() === t.toLowerCase())
        );

        // FIX #10: warn if user names a day this market doesn't run
        const inactive = valid.filter(d => !activeDays.includes(d));
        if (inactive.length > 0) {
          console.log('\n  ⚠ ' + inactive.join(',') + ' is not a draw day for this market. Ignoring.');
        }
        const activeValid = valid.filter(d => activeDays.includes(d));

        if (activeValid.length === 0) {
          console.log('\n  ⚠ No valid active-day names in "' + dayStr + '". Using all days.');
        } else {
          dayFilter = activeValid;
        }
      }

      const result = runBacktestByDay(allData, {
        minHistory: 50,       // FIX #11
        maxTests,
        progress: true,
        days: dayFilter,
      });
      printBacktest(result);
    });
  });
});