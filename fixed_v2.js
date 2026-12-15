// matka_prediction_dual_enhanced.js
// Bidirectional: Jodis → Panels and Panels → Jodis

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

const getAnk = p => p.split('').reduce((a,b) => a + Number(b), 0) % 10;

// ── OUTPUT SYMBOLS ───────────────────────────────────────────────────────
const SYMBOLS = {
  strongRepeat:   '\uD83D\uDD04',
  moderateRepeat: '\u26A1',
  bridgeArrow:    '\u2192',
  confirmedHit:   '\u2713',
  fromJodi:       '\uD83D\uDD3D',
};

const getRepeatIndicator = score =>
  score > 50 ? ' ' + SYMBOLS.strongRepeat :
  score > 30 ? ' ' + SYMBOLS.moderateRepeat : '';

// ── PARSE (GENERIC, WITH DAY TRACKING) ────────────────────────────────────
const cleanCell = s =>
  (s || '').replace(/<[^>]+>/g, '').replace(/\s+/g, '').trim();

const isTriplet = (o, j, c) =>
  /^\d{3}$/.test(o) && /^\d{2}$/.test(j) && /^\d{3}$/.test(c);

const isDateCell = s => /^\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4}/.test(s);

// Extract the first date from a cell (handles "05-03-2018 To 11-03-2018" too,
// because the first match wins). Returns Date or null.
const parseDateCell = s => {
  const m = s.match(/(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})/);
  if (!m) return null;
  let y = Number(m[3]);
  if (y < 100) y += 2000;
  return new Date(y, Number(m[2]) - 1, Number(m[1]));
};

// JS Date.getDay(): Sun=0, Mon=1 … Sat=6. We want Mon=0 … Sun=6.
const getDayIndex = date => date ? (date.getDay() + 6) % 7 : null;

const detectGridColumns = html => {
  const theadMatch = html.match(/<thead[^>]*>([\s\S]*?)<\/thead>/i);
  if (!theadMatch) return 0;
  const ths = [...theadMatch[1].matchAll(/<th[^>]*>([\s\S]*?)<\/th>/gi)]
    .map(m => m[0]);
  let days = 0;
  for (const th of ths) {
    const cs = th.match(/colspan\s*=\s*["']?(\d+)/i);
    if (cs && Number(cs[1]) >= 1) days++;
  }
  return days;
};

const closeDanglingRows = html => {
  let out = html;
  for (let i = 0; i < 5; i++) {
    if (out.lastIndexOf('<tr') <= out.lastIndexOf('</tr>')) break;
    out = out.replace(/(<\/tbody>|<\/table>)/i, '</tr>$1');
  }
  return out;
};

const parse = html => {
  html = closeDanglingRows(html);

  const gridDays = detectGridColumns(html);
  const data = [];

  const rows = html.match(/<tr[^>]*>([\s\S]*?)<\/tr>/gi) || [];

  for (const row of rows) {
    const tds = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)]
      .map(m => m[1]);

    if (tds.length === 0) continue;

    const cells = tds.map(cleanCell);

    // ── STRATEGY A: weekly grid (date + N*3 day cells) ──────────────
    if (gridDays > 0 && isDateCell(cells[0])) {
      const startDate = parseDateCell(cells[0]);
      for (let d = 0; d < gridDays; d++) {
        const base = 1 + d * 3;
        if (base + 2 >= cells.length) break;
        const [o, j, c] = [cells[base], cells[base + 1], cells[base + 2]];
        if (isTriplet(o, j, c)) {
          const date = startDate ? new Date(startDate.getTime() + d * 86400000) : null;
          // In the grid, column index d == day-of-week (Mon=0 … Sun=6).
          data.push({ open: o, jodi: j, close: c, day: d, date });
        }
      }
      continue;
    }

    // ── STRATEGY B: flat format (date?, open, jodi, close, ...) ─────
    let start = isDateCell(cells[0]) ? 1 : 0;
    if (!/^\d{3}$/.test(cells[start] || '') && start === 0 && cells.length > 0) {
      if (/^\d{3}$/.test(cells[1] || '')) start = 1;
    }

    const date = isDateCell(cells[0]) ? parseDateCell(cells[0]) : null;
    const day  = getDayIndex(date);

    for (let i = start; i + 2 < cells.length; i += 3) {
      const [o, j, c] = [cells[i], cells[i + 1], cells[i + 2]];
      if (isTriplet(o, j, c)) data.push({ open: o, jodi: j, close: c, day, date });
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

// ── CP PANEL ──────────────────────────────────────────────────────────────
const canonicalPatti = p => p.split('').map(Number).sort((a,b)=>a-b).join('');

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

const getSourceCPs = p => [p[0]+p[1], p[1]+p[2], p[0]+p[2]];

const cpToPattis = cp => {
  const d1 = Number(cp[0]), d2 = Number(cp[1]);
  return Array.from({length:10}, (_,d3) => {
    const digits = [d1,d2,d3].sort((a,b)=>a-b);
    return { patti:digits.join(''), ank:digits.reduce((a,b)=>a+b,0)%10 };
  });
};

const buildCPPanel = (sourcePatti, data, targetAnks=[]) => {
  const cps = getSourceCPs(sourcePatti);

  const hist = {};
  data.forEach(d => {
    hist[canonicalPatti(d.open)]  = (hist[canonicalPatti(d.open)]||0)  + 1;
    hist[canonicalPatti(d.close)] = (hist[canonicalPatti(d.close)]||0) + 1;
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

  const flat = [];
  data.forEach(d => { flat.push(d.open); flat.push(d.close); });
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
      if (d.open.includes('0'))  bFreq[d.open]  = (bFreq[d.open]||0)  + 1;
      if (d.close.includes('0')) bFreq[d.close] = (bFreq[d.close]||0) + 1;
    });
    Object.entries(bFreq).sort((a,b)=>b[1]-a[1]).slice(0,4).forEach(([br, freq]) => {
      const d = br.split('').map(Number);
      d[d.indexOf(0)] = farak;
      bridges.push({ bridge:br, cyclePatti:d.sort((a,b)=>a-b).join(''), freq });
    });
  }

  return { sourcePatti, cps, cpPanels, farak, bridges, chainHits:[...chainHits] };
};

// ── CYCLE PATTI BACKTEST ───────────────────────────────────────────────────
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
        if (flat[k] === cp) {
          hits++;
          if (examples.length < 5) {
            examples.push({ src, bridge, cp, srcPos:i, bridgePos:j, hitPos:k });
          }
          break;
        }
      }
      break;
    }
  }

  return { tested, hits, hitRate: tested>0 ? (hits/tested*100) : 0, examples };
};

// ── CP REPEAT DETECTION ──────────────────────────────────────────────────
const findCPRepeats = (data, targetAnks, lookback=25) => {
  const recent = data.slice(-lookback);
  const flat = [];
  recent.forEach(d => { flat.push(d.open); flat.push(d.close); });

  const cpRepeats = {};
  const cpHistory = {};

  flat.forEach((patti, idx) => {
    const cps = getSourceCPs(patti);
    cps.forEach(cp => {
      if (!cpHistory[cp]) cpHistory[cp] = [];
      cpHistory[cp].push(idx);
    });
  });

  Object.entries(cpHistory).forEach(([cp, positions]) => {
    if (positions.length >= 2) {
      const freq = positions.length;
      const lastGap = positions.length >= 2 ? positions[positions.length-1] - positions[positions.length-2] : 999;
      const recency = positions[positions.length-1] / flat.length;

      const score = (freq / lookback * 40) +
                    (Math.max(0, 1 - lastGap/20) * 30) +
                    (recency * 30);

      cpRepeats[cp] = {
        cp,
        frequency: freq,
        lastGap,
        recency: recency,
        score: Math.min(100, score),
        positions
      };
    }
  });

  const filtered = {};
  Object.entries(cpRepeats).forEach(([cp, data]) => {
    const pattis = cpToPattis(cp);
    const hasTarget = pattis.some(p => targetAnks.includes(p.ank));
    if (hasTarget) {
      filtered[cp] = data;
    }
  });

  return Object.values(filtered).sort((a,b) => b.score - a.score);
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

    openAnkScores[openAnk] = (openAnkScores[openAnk] || 0) + score * 1.5;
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
    patti: p.patti,
    score: p.score,
    digits: p.patti.split('').map(Number),
    ank: p.ank
  }));

  const closePanelInfo = closePattis.map(p => ({
    patti: p.patti,
    score: p.score,
    digits: p.patti.split('').map(Number),
    ank: p.ank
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

  const jodiDecay = {};
  const jodiLast = {};
  const jodiCnt = {};

  data.forEach((d, i) => {
    const j = d.jodi;
    jodiDecay[j] = (jodiDecay[j] || 0) + W[i];
    jodiLast[j] = i;
    jodiCnt[j] = (jodiCnt[j] || 0) + 1;
  });

  const maxJDecay = Math.max(...Object.values(jodiDecay), 1);

  const farakTrans = {};
  for (let i = 1; i < n; i++) {
    const prev = data[i-1].jodi;
    const curr = data[i].jodi;
    const fPrev = Math.abs(Number(prev[0]) - Number(prev[1]));
    const fCurr = Math.abs(Number(curr[0]) - Number(curr[1]));
    const key = `${fPrev}->${fCurr}`;
    farakTrans[key] = (farakTrans[key] || 0) + 1;
  }

  const lastJodi = data[n-1].jodi;
  const lastFarak = Math.abs(Number(lastJodi[0]) - Number(lastJodi[1]));
  const lastBerij = (Number(lastJodi[0]) + Number(lastJodi[1])) % 10;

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
      const gapScore = lastPos >= 0
        ? Math.min(Math.max(0, (n - 1 - lastPos) / avgGap - 0.5), 3) * 15
        : 0;

      const fKey = `${lastFarak}->${Math.abs(oa - ca)}`;
      const farakScore = (farakTrans[fKey] || 0) * 5;

      const panelScore = (panelJodiScores[jodi] || 0) * 20;

      const openMatch = topOpenAnks.some(a => a.ank === oa);
      const closeMatch = topCloseAnks.some(a => a.ank === ca);
      const validationScore = (openMatch && closeMatch) ? 15 : 0;

      const totalScore =
        histScore * 0.20 +
        freqScore * 0.10 +
        gapScore * 0.10 +
        farakScore * 0.15 +
        panelScore * 0.30 +
        validationScore * 0.15;

      results.push({
        jodi,
        openDigit: oa,
        closeDigit: ca,
        score: totalScore,
        histScore,
        panelScore: panelScore / 20,
        farak: Math.abs(oa - ca),
        berij: (oa + ca) % 10,
        openMatch,
        closeMatch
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

    const openCount = [...usedOpen].filter(d => d === r.openDigit).length;
    const closeCount = [...usedClose].filter(d => d === r.closeDigit).length;
    const farakCount = [...usedFarak].filter(f => f === r.farak).length;

    const highScore = r.score > 50;
    const bothMatch = r.openMatch && r.closeMatch;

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
      if (!selected.some(s => s.jodi === r.jodi)) {
        selected.push(r);
      }
    }
  }

  return selected;
};

const rebuildPanelsFromJodis = (data, topJodis, originalOpenPattis, originalClosePattis, topOpenAnks, topCloseAnks) => {
  const n = data.length;
  const W = decay(n);

  const jodiDerived = derivePanelsFromJodis(topJodis, topOpenAnks, topCloseAnks);
  const jodiOpenAnks = jodiDerived.openAnks.map(a => a.ank);
  const jodiCloseAnks = jodiDerived.closeAnks.map(a => a.ank);

  const rawOriginalOpen = {};
  originalOpenPattis.forEach(p => {
    rawOriginalOpen[p.ank] = (rawOriginalOpen[p.ank] || 0) + p.score;
  });
  const rawOriginalClose = {};
  originalClosePattis.forEach(p => {
    rawOriginalClose[p.ank] = (rawOriginalClose[p.ank] || 0) + p.score;
  });

  const maxOriginalOpen  = Math.max(...Object.values(rawOriginalOpen), 1);
  const maxOriginalClose = Math.max(...Object.values(rawOriginalClose), 1);
  const maxJodiOpen      = Math.max(...jodiDerived.openAnks.map(a => a.score), 1);
  const maxJodiClose     = Math.max(...jodiDerived.closeAnks.map(a => a.score), 1);

  const mergedOpenAnks = {};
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

  const sortedOpen = Object.entries(mergedOpenAnks)
    .map(([ank, score]) => ({ ank: Number(ank), score }))
    .sort((a, b) => b.score - a.score);

  const sortedClose = Object.entries(mergedCloseAnks)
    .map(([ank, score]) => ({ ank: Number(ank), score }))
    .sort((a, b) => b.score - a.score);

  const topMergedOpen = sortedOpen.slice(0, 5).map(a => a.ank);
  const topMergedClose = sortedClose.slice(0, 5).map(a => a.ank);

  const mergedOpenPattis = scorePattis(data, topMergedOpen, 'open', []);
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
// ║  BACKTEST: LIGHTWEIGHT PREDICT + DAY-BASED AGGREGATION             ║
// ════════════════════════════════════════════════════════════════════════

/**
 * Run the core prediction pipeline on `trainData` and return the final
 * predictions (anks, pattis, jodis) without printing anything.
 *
 * Skips CP panel construction and cycle backtest — those are separately
 * validated by the main report's CYCLE BACKTEST section. The result here
 * is the SAME final answer the main pipeline produces (bidirectional
 * Jodis → Panels → Jodis feedback is preserved), just faster.
 */
const lightweightPredict = (trainData) => {
  const openAnks  = scoreAnks(trainData, 'open');
  const closeAnks = scoreAnks(trainData, 'close');
  const top5Open  = openAnks.slice(0, 5);
  const top5Close = closeAnks.slice(0, 5);

  const origOpenPattis  = scorePattis(trainData, top5Open.map(a=>a.ank),  'open',  []).slice(0, 8);
  const origClosePattis = scorePattis(trainData, top5Close.map(a=>a.ank), 'close', []).slice(0, 8);

  const jodis = scoreJodis(trainData, top5Open, top5Close);

  // Predict jodis from original panels
  const panelJodis = predictJodisFromPanels(trainData, origOpenPattis, origClosePattis, top5Open, top5Close);

  // Combine with traditional jodis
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
      combinedJodis.push({ jodi: pj.jodi, score: combinedScore + bonus });
    }
  });
  traditionalJodis.forEach(tj => {
    if (!seenJodis.has(tj.jodi) && combinedJodis.length < 15) {
      seenJodis.add(tj.jodi);
      combinedJodis.push({ jodi: tj.jodi, score: tj.score * 0.7 });
    }
  });
  combinedJodis.sort((a, b) => b.score - a.score);
  const top10Jodis = combinedJodis.slice(0, 10);

  // Rebuild panels from jodis (bidirectional feedback)
  const allAnks = [0,1,2,3,4,5,6,7,8,9];
  const openPattisFull  = scorePattis(trainData, allAnks, 'open',  []);
  const closePattisFull = scorePattis(trainData, allAnks, 'close', []);
  const rebuilt = rebuildPanelsFromJodis(
    trainData, top10Jodis, openPattisFull, closePattisFull, top5Open, top5Close
  );

  // Final jodis from rebuilt panels
  const finalPanelJodis = predictJodisFromPanels(
    trainData,
    rebuilt.openPattis, rebuilt.closePattis,
    rebuilt.openAnks.slice(0, 5), rebuilt.closeAnks.slice(0, 5)
  );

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
      finalCombined.push({ jodi: pj.jodi, score: combinedScore + bonus });
    }
  });
  top10Jodis.forEach(j => {
    if (!finalSeen.has(j.jodi) && finalCombined.length < 10) {
      finalSeen.add(j.jodi);
      finalCombined.push({ ...j });
    }
  });
  finalCombined.sort((a, b) => b.score - a.score);

  return {
    openAnks:    rebuilt.openAnks.slice(0, 5),
    closeAnks:   rebuilt.closeAnks.slice(0, 5),
    openPattis:  rebuilt.openPattis,
    closePattis: rebuilt.closePattis,
    jodis:       finalCombined.slice(0, 10),
  };
};

/**
 * Day-based backtest. For each of the most recent `maxTests` draws (with at
 * least `minHistory` draws before it), train on everything prior and check
 * the prediction against the actual result. Aggregate per day-of-week.
 */
const runBacktestByDay = (allData, options = {}) => {
  const {
    minHistory = 30,
    maxTests   = 100,
    progress   = true,
  } = options;

  const dayNames = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
  const stats = {};
  dayNames.forEach(d => {
    stats[d] = {
      total: 0,
      openPanelHit: 0,       // predicted open patti == actual open
      closePanelHit: 0,      // predicted close patti == actual close
      openAnkHit: 0,         // actual open ank in predicted top-5 anks
      closeAnkHit: 0,        // actual close ank in predicted top-5 anks
      bothAnkHit: 0,         // both anks correct
      jodiHit: 0,            // actual jodi in predicted top-10
      openAnkToCloseHit: 0,  // actual CLOSE ank in predicted OPEN anks (vice versa)
      closeAnkToOpenHit: 0,  // actual OPEN ank in predicted CLOSE anks (vice versa)
      openPattiToCloseHit: 0,// predicted open patti == actual close (vice versa)
      closePattiToOpenHit: 0,// predicted close patti == actual open (vice versa)
    };
  });

  const endIdx = allData.length;
  const totalPossible = endIdx - minHistory;

  if (totalPossible <= 0) {
    return { stats, tested: 0, skippedNoDay: 0, minHistory, requested: 0 };
  }

  const testCount = Math.min(maxTests, totalPossible);
  const firstTest = endIdx - testCount;

  let tested = 0;
  let skippedNoDay = 0;

  for (let i = firstTest; i < endIdx; i++) {
    const actual = allData[i];
    if (actual.day === null || actual.day === undefined) { skippedNoDay++; continue; }
    const dayName = dayNames[actual.day];
    if (!dayName) { skippedNoDay++; continue; }

    const trainData = allData.slice(0, i);
    const pred = lightweightPredict(trainData);

    const s = stats[dayName];
    s.total++;
    tested++;

    const actualOpenAnk  = getAnk(actual.open);
    const actualCloseAnk = getAnk(actual.close);

    const openAnkSet   = new Set(pred.openAnks.map(a => a.ank));
    const closeAnkSet  = new Set(pred.closeAnks.map(a => a.ank));
    const openPattiSet = new Set(pred.openPattis.map(p => p.patti));
    const closePattiSet= new Set(pred.closePattis.map(p => p.patti));
    const jodiSet      = new Set(pred.jodis.map(j => j.jodi));

    // Primary
    if (openPattiSet.has(actual.open))   s.openPanelHit++;
    if (closePattiSet.has(actual.close)) s.closePanelHit++;
    if (openAnkSet.has(actualOpenAnk))   s.openAnkHit++;
    if (closeAnkSet.has(actualCloseAnk)) s.closeAnkHit++;
    if (openAnkSet.has(actualOpenAnk) && closeAnkSet.has(actualCloseAnk)) s.bothAnkHit++;
    if (jodiSet.has(actual.jodi))        s.jodiHit++;

    // Vice versa
    if (openAnkSet.has(actualCloseAnk))   s.openAnkToCloseHit++;
    if (closeAnkSet.has(actualOpenAnk))   s.closeAnkToOpenHit++;
    if (openPattiSet.has(actual.close))   s.openPattiToCloseHit++;
    if (closePattiSet.has(actual.open))   s.closePattiToOpenHit++;

    if (progress && tested % 10 === 0) {
      process.stderr.write('\r  Backtest: ' + tested + '/' + testCount + ' done   ');
    }
  }
  if (progress) process.stderr.write('\r  Backtest: ' + tested + '/' + testCount + ' done   \n');

  return { stats, tested, skippedNoDay, minHistory, requested: testCount };
};

const printBacktest = (result) => {
  const { stats, tested, skippedNoDay, minHistory, requested } = result;
  const dayNames = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
  const LINE = '═'.repeat(78);

  console.log('\n' + LINE);
  console.log('  DAY-BASED BACKTEST   (min history: ' + minHistory +
              '   tested: ' + tested + '/' + requested +
              (skippedNoDay > 0 ? '   skipped no-day: ' + skippedNoDay : '') + ')');
  console.log(LINE);

  if (tested === 0) {
    console.log('\n  No testable draws. Backtest needs draws that carry day-of-week info.');
    console.log('  (Grid layouts like sridevi.html supply it; flat files need a date cell.)\n');
    return;
  }

  const fmt = (n, t) => t > 0 ? n + '/' + t : '-';
  const pad = (s, w) => String(s).padStart(w);

  // ── PRIMARY ─────────────────────────────────────────────────────────
  console.log('\n  PRIMARY  (panel = exact patti,  ank = same family as actual)');
  console.log('  ┌──────┬───────┬──────────┬───────────┬──────────┬───────────┬──────────┬─────────┐');
  console.log('  │ DAY  │ TESTS │ OPEN-PNL │ CLOSE-PNL │ OPEN-ANK │ CLOSE-ANK │ BOTH-ANK │ JODI    │');
  console.log('  ├──────┼───────┼──────────┼───────────┼──────────┼───────────┼──────────┼─────────┤');

  const T = { total:0, openPanelHit:0, closePanelHit:0, openAnkHit:0, closeAnkHit:0, bothAnkHit:0, jodiHit:0 };
  dayNames.forEach(d => {
    const s = stats[d];
    if (s.total === 0) return;
    ['total','openPanelHit','closePanelHit','openAnkHit','closeAnkHit','bothAnkHit','jodiHit']
      .forEach(k => T[k] += s[k]);
    console.log('  │ ' + d.padEnd(4) + ' │ ' + pad(s.total, 5) + ' │ ' +
      pad(fmt(s.openPanelHit, s.total), 8) + ' │ ' +
      pad(fmt(s.closePanelHit, s.total), 9) + ' │ ' +
      pad(fmt(s.openAnkHit, s.total), 8) + ' │ ' +
      pad(fmt(s.closeAnkHit, s.total), 9) + ' │ ' +
      pad(fmt(s.bothAnkHit, s.total), 8) + ' │ ' +
      pad(fmt(s.jodiHit, s.total), 7) + ' │');
  });
  console.log('  ├──────┼───────┼──────────┼───────────┼──────────┼───────────┼──────────┼─────────┤');
  console.log('  │ TOT  │ ' + pad(T.total, 5) + ' │ ' +
    pad(fmt(T.openPanelHit, T.total), 8) + ' │ ' +
    pad(fmt(T.closePanelHit, T.total), 9) + ' │ ' +
    pad(fmt(T.openAnkHit, T.total), 8) + ' │ ' +
    pad(fmt(T.closeAnkHit, T.total), 9) + ' │ ' +
    pad(fmt(T.bothAnkHit, T.total), 8) + ' │ ' +
    pad(fmt(T.jodiHit, T.total), 7) + ' │');
  console.log('  └──────┴───────┴──────────┴───────────┴──────────┴───────────┴──────────┴─────────┘');
  console.log('  Aggregate:  open-panel ' + pct(T.openPanelHit, T.total) +
              '   close-panel ' + pct(T.closePanelHit, T.total) +
              '   open-ank ' + pct(T.openAnkHit, T.total) +
              '   close-ank ' + pct(T.closeAnkHit, T.total) +
              '   both-ank ' + pct(T.bothAnkHit, T.total) +
              '   jodi ' + pct(T.jodiHit, T.total));

  // ── VICE VERSA ──────────────────────────────────────────────────────
  console.log('\n  VICE VERSA  (open prediction checked against close actual, and reverse)');
  console.log('  ┌──────┬─────────────────┬─────────────────┬──────────────────┬──────────────────┐');
  console.log('  │ DAY  │ OPEN-ANK→CLOSE  │ CLOSE-ANK→OPEN  │ OPEN-PATTI→CLOSE │ CLOSE-PATTI→OPEN │');
  console.log('  ├──────┼─────────────────┼─────────────────┼──────────────────┼──────────────────┤');

  const V = { total:0, openAnkToCloseHit:0, closeAnkToOpenHit:0, openPattiToCloseHit:0, closePattiToOpenHit:0 };
  dayNames.forEach(d => {
    const s = stats[d];
    if (s.total === 0) return;
    ['total','openAnkToCloseHit','closeAnkToOpenHit','openPattiToCloseHit','closePattiToOpenHit']
      .forEach(k => V[k] += s[k]);
    console.log('  │ ' + d.padEnd(4) + ' │ ' +
      pad(fmt(s.openAnkToCloseHit, s.total), 15) + ' │ ' +
      pad(fmt(s.closeAnkToOpenHit, s.total), 15) + ' │ ' +
      pad(fmt(s.openPattiToCloseHit, s.total), 16) + ' │ ' +
      pad(fmt(s.closePattiToOpenHit, s.total), 16) + ' │');
  });
  console.log('  ├──────┼─────────────────┼─────────────────┼──────────────────┼──────────────────┤');
  console.log('  │ TOT  │ ' +
    pad(fmt(V.openAnkToCloseHit, V.total), 15) + ' │ ' +
    pad(fmt(V.closeAnkToOpenHit, V.total), 15) + ' │ ' +
    pad(fmt(V.openPattiToCloseHit, V.total), 16) + ' │ ' +
    pad(fmt(V.closePattiToOpenHit, V.total), 16) + ' │');
  console.log('  └──────┴─────────────────┴─────────────────┴──────────────────┴──────────────────┘');
  console.log('  Aggregate:  open-ank→close ' + pct(V.openAnkToCloseHit, V.total) +
              '   close-ank→open ' + pct(V.closeAnkToOpenHit, V.total) +
              '   open-patti→close ' + pct(V.openPattiToCloseHit, V.total) +
              '   close-patti→open ' + pct(V.closePattiToOpenHit, V.total));

  console.log('\n' + LINE + '\n');
};

const pct = (n, t) => t > 0 ? (n/t*100).toFixed(1) + '%' : '-';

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

  const data = (daysLimit && daysLimit>0 && daysLimit<all.length)
    ? all.slice(-daysLimit) : all;

  const openAnks  = scoreAnks(data, 'open');
  const closeAnks = scoreAnks(data, 'close');
  const top5Open  = openAnks.slice(0,5);
  const top5Close = closeAnks.slice(0,5);

  const jodis    = scoreJodis(data, top5Open, top5Close);
  const top4Jodi = jodis.filter(j=>j.coR>0||j.coH>0).slice(0,4);

  const lastOpen  = data[data.length-1].open;
  const lastClose = data[data.length-1].close;

  const cpOpen  = buildCPPanel(lastOpen,  data, top5Open.map(a=>a.ank));
  const cpClose = buildCPPanel(lastClose, data, top5Close.map(a=>a.ank));

  const openCPRepeats = findCPRepeats(data, top5Open.map(a=>a.ank), 20);
  const closeCPRepeats = findCPRepeats(data, top5Close.map(a=>a.ank), 20);

  const boostSet = [
    ...cpOpen.cpPanels.flatMap(c => c.pattis.slice(0,3).map(x=>x.patti)),
    ...cpClose.cpPanels.flatMap(c => c.pattis.slice(0,3).map(x=>x.patti)),
  ];

  const openPattis  = scorePattis(data, top5Open.map(a=>a.ank),  'open',  boostSet).slice(0,8);
  const closePattis = scorePattis(data, top5Close.map(a=>a.ank), 'close', boostSet).slice(0,8);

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
        farak: Math.abs(Number(tj.jodi[0]) - Number(tj.jodi[1])),
        berij: (Number(tj.jodi[0]) + Number(tj.jodi[1])) % 10,
        validated: false
      });
    }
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

  const cpOpenSet   = new Map();
  const cpCloseSet  = new Map();
  cpOpen.cpPanels.forEach(function(item) {
    item.pattis.forEach(function(x) {
      cpOpenSet.set(x.patti, (cpOpenSet.get(x.patti)||0) + x.score + 30);
    });
  });
  cpClose.cpPanels.forEach(function(item) {
    item.pattis.forEach(function(x) {
      cpCloseSet.set(x.patti, (cpCloseSet.get(x.patti)||0) + x.score + 30);
    });
  });

  const cpRepeatOpenMap = new Map();
  const cpRepeatCloseMap = new Map();

  openCPRepeats.forEach(cpData => {
    const pattis = cpToPattis(cpData.cp);
    pattis.forEach(p => {
      if (top5Open.some(a => a.ank === p.ank)) {
        cpRepeatOpenMap.set(p.patti, Math.max(cpRepeatOpenMap.get(p.patti)||0, cpData.score));
      }
    });
  });

  closeCPRepeats.forEach(cpData => {
    const pattis = cpToPattis(cpData.cp);
    pattis.forEach(p => {
      if (top5Close.some(a => a.ank === p.ank)) {
        cpRepeatCloseMap.set(p.patti, Math.max(cpRepeatCloseMap.get(p.patti)||0, cpData.score));
      }
    });
  });

  const chainOpenSet  = new Set(cpOpen.chainHits);
  const chainCloseSet = new Set(cpClose.chainHits);
  const cycleOpenSet  = new Set(cpOpen.bridges.map(function(b) { return b.cyclePatti; }));
  const cycleCloseSet = new Set(cpClose.bridges.map(function(b) { return b.cyclePatti; }));

  const openCands   = scorePattis(data, top5Open.map(function(a) { return a.ank; }), 'open', []);
  const openFinalAll = openCands.map(function(p) {
    const cp = canonicalPatti(p.patti);
    const cpScore    = cpOpenSet.get(cp)    || 0;
    const chainScore = chainOpenSet.has(cp)  ? 20 : 0;
    const cycleScore = cycleOpenSet.has(cp)  ? 10 : 0;
    const repeatScore = cpRepeatOpenMap.get(cp) || 0;
    return {
      patti: p.patti, ank: p.ank,
      score: p.score*0.35 + cpScore*0.25 + chainScore*0.15 + cycleScore*0.10 + repeatScore*0.15,
      repeatScore: repeatScore
    };
  }).sort(function(a,b) { return b.score - a.score; });
  const openFinal = openFinalAll.slice(0,8);

  const closeCands  = scorePattis(data, top5Close.map(function(a) { return a.ank; }), 'close', []);
  const closeFinalAll = closeCands.map(function(p) {
    const cp = canonicalPatti(p.patti);
    const cpScore    = cpCloseSet.get(cp)    || 0;
    const chainScore = chainCloseSet.has(cp)  ? 20 : 0;
    const cycleScore = cycleCloseSet.has(cp)  ? 10 : 0;
    const repeatScore = cpRepeatCloseMap.get(cp) || 0;
    return {
      patti: p.patti, ank: p.ank,
      score: p.score*0.35 + cpScore*0.25 + chainScore*0.15 + cycleScore*0.10 + repeatScore*0.15,
      repeatScore: repeatScore
    };
  }).sort(function(a,b) { return b.score - a.score; });
  const closeFinal = closeFinalAll.slice(0,8);

  const finalJodis = top4Jodi.slice(0,4);

  const cyclePattiTier = {};
  [cpOpen.bridges, cpClose.bridges].forEach(bridges => {
    bridges.slice(0,3).forEach((b,i) => {
      cyclePattiTier[b.cyclePatti] = i === 0 ? 'STRONG' : 'NORMAL';
    });
  });

  const cycleWatch = [
    ...cpOpen.bridges.slice(0,3).map(function(b) { return b.bridge + SYMBOLS.bridgeArrow + b.cyclePatti + ' [' + cyclePattiTier[b.cyclePatti] + ']'; }),
    ...cpClose.bridges.slice(0,3).map(function(b) { return b.bridge + SYMBOLS.bridgeArrow + b.cyclePatti + ' [' + cyclePattiTier[b.cyclePatti] + ']'; }),
  ].filter(function(v,i,a) { return a.indexOf(v) === i; }).slice(0,6);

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
  rebuiltPanels.openPattis.slice(0,5).forEach(function(p, idx) {
    const fromJodi = rebuiltPanels.jodiDerivedOpen.some(a => a.ank === p.ank) ? ' ' + SYMBOLS.fromJodi : '';
    const tier = openAnkTier[p.ank] || 'NORMAL';
    console.log('          ' + (idx+1) + '. ' + p.patti + ' (ank=' + p.ank + ', score=' + p.score.toFixed(1) + fromJodi + ')  [' + tier + ']');
  });

  console.log('\n     Close (Jodi→Panel):');
  rebuiltPanels.closePattis.slice(0,5).forEach(function(p, idx) {
    const fromJodi = rebuiltPanels.jodiDerivedClose.some(a => a.ank === p.ank) ? ' ' + SYMBOLS.fromJodi : '';
    const tier = closeAnkTier[p.ank] || 'NORMAL';
    console.log('          ' + (idx+1) + '. ' + p.patti + ' (ank=' + p.ank + ', score=' + p.score.toFixed(1) + fromJodi + ')  [' + tier + ']');
  });

  console.log('\n  PANEL   Open (original):');
  openFinal.forEach(function(p, idx) {
    const tier = openAnkTier[p.ank] || 'NORMAL';
    console.log('          ' + (idx+1) + '. ' + p.patti + ' (ank=' + p.ank + ', score=' + p.score.toFixed(1) + getRepeatIndicator(p.repeatScore) + ')  [' + tier + ']');
  });

  console.log('\n          Close (original):');
  closeFinal.forEach(function(p, idx) {
    const tier = closeAnkTier[p.ank] || 'NORMAL';
    console.log('          ' + (idx+1) + '. ' + p.patti + ' (ank=' + p.ank + ', score=' + p.score.toFixed(1) + getRepeatIndicator(p.repeatScore) + ')  [' + tier + ']');
  });

  const cpTier = score => score > 50 ? 'STRONG' : 'NORMAL';

  if (openCPRepeats.length > 0 || closeCPRepeats.length > 0) {
    console.log('\n  CP REPEATS  (highly repeated CPs in recent draws):');
    if (openCPRepeats.length > 0) {
      console.log('    Open CPs:');
      openCPRepeats.slice(0,3).forEach(function(cpData) {
        console.log('      CP ' + cpData.cp + ' (freq=' + cpData.frequency + ', score=' + cpData.score.toFixed(1) + ')  [' + cpTier(cpData.score) + ']');
      });
    }
    if (closeCPRepeats.length > 0) {
      console.log('    Close CPs:');
      closeCPRepeats.slice(0,3).forEach(function(cpData) {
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
      openCPAnkMatches.forEach(function(m) {
        console.log('      ' + m.patti + ' (ank=' + m.ank + ', matched CP=' + m.matchedCP + ', overall score=' + m.score.toFixed(2) + ')');
      });
    }
    if (closeCPAnkMatches.length > 0) {
      console.log('    Close:');
      closeCPAnkMatches.forEach(function(m) {
        console.log('      ' + m.patti + ' (ank=' + m.ank + ', matched CP=' + m.matchedCP + ', overall score=' + m.score.toFixed(2) + ')');
      });
    }
  }

  if (cycleWatch.length > 0)
    console.log('\n  CYCLE   ' + cycleWatch.join('   ') +
                '   (bridge patti \u2192 play cycle patti)');

  console.log('\n  CYCLE BACKTEST over ' + data.length + ' draws:');
  console.log('  Tested ' + bt.tested + ' bridge chains  \u2192  ' +
              bt.hits + ' hits  (' + bt.hitRate.toFixed(1) + '% hit rate)');
  if (bt.examples.length > 0) {
    console.log('  Recent confirmed chains:');
    bt.examples.slice(0,3).forEach(function(e) {
      const tier = cyclePattiTier[e.cp] || 'NORMAL';
      console.log('    ' + e.src + ' ' + SYMBOLS.bridgeArrow + ' bridge ' + e.bridge + ' ' + SYMBOLS.bridgeArrow + ' cycle ' + e.cp + ' ' + SYMBOLS.confirmedHit + '  [' + tier + ']');
    });
  }

  console.log('\n' + LINE + '\n');
};

// ── ENTRY ──────────────────────────────────────────────────────────────────
const filePath = process.argv[2];
if (!filePath) {
  console.log('Usage: node matka_prediction_dual_enhanced.js ./inputData/KL.html');
  process.exit(1);
}

const readline = require('readline');
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const allData = parse(fs.readFileSync(filePath,'utf-8'));

console.log('\n📂 ' + path.basename(filePath) + '  \u2014  ' + allData.length + ' total draws available');

// Day coverage summary — gives the user confidence that day-based backtest will work.
const dayCoverage = [0,0,0,0,0,0,0];
let noDay = 0;
allData.forEach(d => {
  if (d.day === null || d.day === undefined) noDay++;
  else dayCoverage[d.day]++;
});
const dayNames = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
const coverageStr = dayNames.map((n,i) => n + ':' + dayCoverage[i]).join('  ');
console.log('   Day coverage: ' + coverageStr + (noDay > 0 ? '   (no-day: ' + noDay + ')' : ''));

console.log('\n   1. Last 30 draws   (recent form only)');
console.log('   2. Last 60 draws');
console.log('   3. Last 90 draws   (recommended)');
console.log('   4. Last 180 draws');
console.log('   5. All ' + allData.length + ' draws');
console.log('   Or type any number (e.g. 45)\n');

rl.question('How many draws to use? ', function(answer) {
  const presets = { '1':30, '2':60, '3':90, '4':180, '5':0 };
  let days = presets[answer.trim()] !== undefined ? presets[answer.trim()] : parseInt(answer.trim());
  if (isNaN(days)) days = 0;

  run(filePath, days);

  rl.question('Run day-based backtest? (y = 100 tests, or type a number of tests): ', function(ans) {
    rl.close();
    const t = (ans || '').trim().toLowerCase();
    const runIt = t === 'y' || t === 'yes' || /^\d+$/.test(t);
    if (!runIt) return;

    const maxTests = /^\d+$/.test(t) ? Math.max(1, parseInt(t)) : 100;
    const result = runBacktestByDay(allData, { minHistory: 30, maxTests, progress: true });
    printBacktest(result);
  });
});