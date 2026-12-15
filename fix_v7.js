// fixed_v7.js
// matka_prediction_dual_enhanced.js — Tier 1 strong-ank improvements
//
// v7 changes vs v6:
//   • scoreAnks: entropy-based regime (DIVERSE / CONCENTRATED) — adaptive weights
//   • scoreAnks: markov window 30→100 with decay + Laplace smoothing
//   • scoreAnks: cross window 30→100 with decay + Laplace + conditional-by-lastOA
//   • scoreAnks: per-component breakdown on each ank result
//   • NEW: buildAnkTiersWithMargins — margin-aware STRONG classification
//   • derivePanelsFromJodis: remove inert ×1.5
//   • fullPredict: expose ank tiers, margins, confidence, regimes
//   • backtest: STRONG-only hits + confidence split (HIGH vs LOW)

const fs   = require('fs');
const path = require('path');

// ── CANONICAL MATKA SORT ──────────────────────────────────────────────────
const matkaSort = digits => {
  const nz    = digits.filter(x => x !== 0).sort((a, b) => a - b);
  const zeros = digits.filter(x => x === 0);
  return [...nz, ...zeros].join('');
};
const pattiCanonical = s => matkaSort(s.split('').map(Number));

// ── FAMILIES (220 pattis, 22 per family) ──────────────────────────────────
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

const DAY_NAMES = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
const getAnk = p => p.split('').reduce((a,b) => a + Number(b), 0) % 10;

const SYMBOLS = {
  strongRepeat:   '\uD83D\uDD04',
  moderateRepeat: '\u26A1',
  bridgeArrow:    '\u2192',
  confirmedHit:   '\u2713',
  fromJodi:       '\uD83D\uDD3D',
  strongStar:     '\u2605',
  doubleStar:     '\uD83C\uDF1F',
  up:             '\u2191',
  down:           '\u2193'
};
const getRepeatIndicator = score =>
  score > 50 ? SYMBOLS.strongRepeat :
  score > 30 ? SYMBOLS.moderateRepeat : '';

// ── PARSE ────────────────────────────────────────────────────────────────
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

// ── DECAY & ENTROPY ───────────────────────────────────────────────────────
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

// ── ANK SCORING (v7: regime + wider markov + Laplace + component breakdown) ─
const scoreAnks = (data, role='open') => {
  const n = data.length;
  const W = decay(n);

  // Momentum (last-10)
  const freqRec = Array(10).fill(0);
  data.slice(-10).forEach(d => freqRec[getAnk(d[role])]++);
  const maxFRec = Math.max(...freqRec, 1);

  // Entropy regime from last-10 distribution
  const H      = entropyOf(freqRec);
  const Hnorm  = H / Math.log2(10);
  const regime = Hnorm > 0.7 ? 'DIVERSE' : 'CONCENTRATED';

  // Adaptive weights per regime
  const momW    = regime === 'DIVERSE' ? 25 : 15;
  const gapMult = regime === 'DIVERSE' ? 0.40 : 0.60;

  // Long-frequency (decayed over full history)
  const freqAll = Array(10).fill(0);
  const cnt     = Array(10).fill(0);
  data.forEach((d,i) => { const a=getAnk(d[role]); freqAll[a]+=W[i]; cnt[a]++; });
  const maxFAll = Math.max(...freqAll, 1);

  // Due (gap vs avg-gap)
  const last = Array(10).fill(-1);
  data.forEach((d,i) => { last[getAnk(d[role])] = i; });
  const gapRaw = Array(10).fill(0);
  for (let a=0; a<10; a++) {
    const avg = n / Math.max(cnt[a], 1);
    gapRaw[a] = Math.min(Math.max(0, (n-1-last[a])/avg - 0.5), 2) * 25;
  }

  // Markov — 100-draw window, decayed, Laplace-smoothed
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

  // Cross (open→close for close prediction) — 100-draw, decayed, Laplace
  let crossScore = Array(10).fill(0);
  if (role === 'close') {
    const lastOA   = getAnk(data[n-1].open);
    const recCross = data.slice(-100);
    const crossCts = Array(10).fill(0);
    const nCross   = recCross.length;
    const lamCross = 0.02;
    recCross.forEach((d, i) => {
      if (getAnk(d.open) !== lastOA) return;
      const w = Math.exp(-lamCross * (nCross - 1 - i));
      crossCts[getAnk(d.close)] += w;
    });
    const smoothedCross = crossCts.map(v => v + 0.5);
    const cSum          = smoothedCross.reduce((a,b) => a+b, 0);
    crossScore = smoothedCross.map(v => v / cSum * 100);
  }

  const anks = Array.from({length:10}, (_,a) => {
    const momentum = freqRec[a] / maxFRec * momW;
    const longFreq = freqAll[a] / maxFAll * 15;
    const due      = gapRaw[a] * gapMult;
    const markov   = tScore[a] * 0.20;
    const cross    = crossScore[a] * 0.10;
    return {
      ank: a,
      score: momentum + longFreq + due + markov + cross,
      momentum, longFreq, due, markov, cross
    };
  }).sort((a,b) => b.score - a.score);

  return { anks, regime, entropy: Hnorm, momW, gapMult };
};

// ── JODI SCORING (unchanged from v6) ─────────────────────────────────────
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

// ── CP LOGIC (dedupe, matka-form, unchanged from v6) ─────────────────────
const getSourceCPs = p => {
  const raw = [p[0] + p[1], p[1] + p[2], p[0] + p[2]];
  return [...new Set(raw)];
};
const cpToPattis = cp => {
  const d1 = Number(cp[0]), d2 = Number(cp[1]);
  return Array.from({length:10}, (_,d3) => {
    const digits = [d1, d2, d3];
    return { patti: matkaSort(digits), ank: digits.reduce((a,b)=>a+b,0) % 10 };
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
    const p = pattiCanonical(d[role]);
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
        .map(x => ({ ...x, score:(hist[x.patti]||0)/maxH*100 }))
        .sort((a,b) => b.score - a.score)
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
      bridges.push({ bridge:br, cyclePatti: matkaSort(d), freq });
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

// ── NEW: MARGIN-AWARE ANK TIERS ───────────────────────────────────────────
const buildAnkTiersWithMargins = (sortedAnks, marginThreshold = 5) => {
  const top5 = sortedAnks.slice(0, 5);
  const margins = [];
  for (let i = 0; i < top5.length; i++) {
    const curr = top5[i];
    const next = i < top5.length - 1 ? top5[i+1] : { score: 0 };
    margins.push({
      ank: curr.ank,
      score: curr.score,
      rank: i + 1,
      marginToNext: curr.score - next.score,
      components: {
        momentum: curr.momentum,
        longFreq: curr.longFreq,
        due:      curr.due,
        markov:   curr.markov,
        cross:    curr.cross
      }
    });
  }
  const margin12 = margins.length > 1 ? margins[0].marginToNext : 0;
  const margin23 = margins.length > 2 ? margins[1].marginToNext : 0;

  const confidence =
    (margin12 >= 10 && margin23 >= 5) ? 'HIGH' :
    (margin12 < 3  || margin23 < 2)  ? 'LOW'  : 'MEDIUM';

  const tierMap = {};
  margins.forEach((m, i) => {
    if (i === 0) tierMap[m.ank] = 'STRONG';
    else if (i === 1) tierMap[m.ank] = (margin23 < marginThreshold) ? 'STRONG_BORDERLINE' : 'STRONG';
    else if (i === 2 && margin23 < marginThreshold) tierMap[m.ank] = 'BORDERLINE';
    else tierMap[m.ank] = 'NORMAL';
  });

  const strongList = margins.slice(0, 2).map(m => m.ank);
  const borderlineList = margins
    .filter(m => tierMap[m.ank] === 'BORDERLINE')
    .map(m => m.ank);

  return { tierMap, margins, margin12, margin23, confidence, strongList, borderlineList };
};

// ── CP → PANEL → STRONG ANK VALIDATION (v7: + borderline reporting) ───────
const buildCPPanelValidation = (cpRepeats, ownAnkTierMap, otherStrongAnkList, role) => {
  const topCPs = cpRepeats.slice(0, 3);
  const otherStrongSet = new Set(otherStrongAnkList);
  return topCPs.map(cpData => {
    const panels = cpToPattis(cpData.cp).map(p => {
      const ownTier = ownAnkTierMap[p.ank] || 'NORMAL';
      const ownStrong = ownTier === 'STRONG' || ownTier === 'STRONG_BORDERLINE';
      const ownBorderline = ownTier === 'BORDERLINE';
      const crossStrong = otherStrongSet.has(p.ank);
      return {
        patti: p.patti,
        ank: p.ank,
        ownTier,
        ownStrong,
        ownBorderline,
        crossStrong,
        confirmed: ownStrong && crossStrong,
        role
      };
    });
    return {
      cp: cpData.cp,
      score: cpData.score,
      frequency: cpData.frequency,
      panels,
      strongPanels:     panels.filter(p => p.ownStrong),
      borderlinePanels: panels.filter(p => p.ownBorderline),
      confirmedPanels:  panels.filter(p => p.confirmed)
    };
  });
};

// ── BIDIRECTIONAL ─────────────────────────────────────────────────────────
const derivePanelsFromJodis = (jodis) => {
  const openAnkScores = {}, closeAnkScores = {};
  jodis.forEach(j => {
    const openAnk = Number(j.jodi[0]), closeAnk = Number(j.jodi[1]);
    // v7: removed inert ×1.5 (was normalized out downstream)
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
  const openPanelInfo  = openPattis.map(p => ({ patti: p.patti, score: p.score, digits: p.patti.split('').map(Number), ank: p.ank }));
  const closePanelInfo = closePattis.map(p => ({ patti: p.patti, score: p.score, digits: p.patti.split('').map(Number), ank: p.ank }));
  const panelJodiScores = {};
  for (const openP of openPanelInfo) for (const closeP of closePanelInfo)
    for (let oi = 0; oi < openP.digits.length; oi++)
      for (let cj = 0; cj < closeP.digits.length; cj++) {
        const jodi = `${openP.digits[oi]}${closeP.digits[cj]}`;
        const weight = (openP.score / 100) * (closeP.score / 100) * 2;
        panelJodiScores[jodi] = (panelJodiScores[jodi] || 0) + weight;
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
    const fPrev = Math.abs(Number(data[i-1].jodi[0]) - Number(data[i-1].jodi[1]));
    const fCurr = Math.abs(Number(data[i].jodi[0])   - Number(data[i].jodi[1]));
    farakTrans[`${fPrev}->${fCurr}`] = (farakTrans[`${fPrev}->${fCurr}`] || 0) + 1;
  }
  const lastJodi  = data[n-1].jodi;
  const lastFarak = Math.abs(Number(lastJodi[0]) - Number(lastJodi[1]));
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
  const usedOpen = new Set(), usedClose = new Set(), usedFarak = new Set();
  for (const r of results) {
    if (selected.length >= 10) break;
    const openCount  = [...usedOpen].filter(d => d === r.openDigit).length;
    const closeCount = [...usedClose].filter(d => d === r.closeDigit).length;
    const farakCount = [...usedFarak].filter(f => f === r.farak).length;
    if (openCount < 2 || closeCount < 2 || farakCount < 2 || r.score > 50 || (r.openMatch && r.closeMatch)) {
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
  const topMergedOpen  = sortedOpen.slice(0, 5).map(a => a.ank);
  const topMergedClose = sortedClose.slice(0, 5).map(a => a.ank);
  return {
    openAnks:  sortedOpen,
    closeAnks: sortedClose,
    openPattis:  scorePattis(data, topMergedOpen,  'open',  []).slice(0, 8),
    closePattis: scorePattis(data, topMergedClose, 'close', []).slice(0, 8),
    jodiDerivedOpen: jodiDerived.openAnks,
    jodiDerivedClose: jodiDerived.closeAnks
  };
};

// ════════════════════════════════════════════════════════════════════════
// ║  FULL PREDICT                                                      ║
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
      farak: pj.farak, berij: pj.berij,
      validated: pj.openMatch && pj.closeMatch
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
  const rebuiltPanels = rebuildPanelsFromJodis(data, top10Jodis, openPattisFull, closePattisFull);

  // v7: margin-aware tier building
  const openTiers  = buildAnkTiersWithMargins(rebuiltPanels.openAnks);
  const closeTiers = buildAnkTiersWithMargins(rebuiltPanels.closeAnks);
  const openAnkTierMap  = openTiers.tierMap;
  const closeAnkTierMap = closeTiers.tierMap;
  const openStrongAnks  = openTiers.strongList;
  const closeStrongAnks = closeTiers.strongList;

  const openCPValidation  = buildCPPanelValidation(openCPRepeats,  openAnkTierMap,  closeStrongAnks, 'open');
  const closeCPValidation = buildCPPanelValidation(closeCPRepeats, closeAnkTierMap, openStrongAnks,  'close');

  const openConfirmedSet = new Set(openCPValidation.flatMap(v => v.confirmedPanels.map(p => p.patti)));
  const openStrongSet    = new Set(openCPValidation.flatMap(v => v.strongPanels.map(p => p.patti)));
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

  const cpOpenSet = new Map(), cpCloseSet = new Map();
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

  const openFinalAll = scorePattis(data, top5Open.map(a => a.ank), 'open', []).map(p => {
    const cp = pattiCanonical(p.patti);
    const ankCheckBoost = openConfirmedSet.has(p.patti) ? 8
                        : openStrongSet.has(p.patti)    ? 3 : 0;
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
  const openFinal = openFinalAll.slice(0, 8);

  const closeFinalAll = scorePattis(data, top5Close.map(a => a.ank), 'close', []).map(p => {
    const cp = pattiCanonical(p.patti);
    const ankCheckBoost = closeConfirmedSet.has(p.patti) ? 8
                        : closeStrongSet.has(p.patti)    ? 3 : 0;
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
  const closeFinal = closeFinalAll.slice(0, 8);

  return {
    openAnks, closeAnks, top5Open, top5Close,
    openAnkResult, closeAnkResult,
    jodis, top4Jodi: jodis.filter(j=>j.coR>0||j.coH>0).slice(0,4),
    cpOpen, cpClose, openCPRepeats, closeCPRepeats,
    openCPValidation, closeCPValidation, doubleConfirmed,
    openFinal, closeFinal, openFinalAll, closeFinalAll,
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
      original: {
        openPattis:  openFinal,
        closePattis: closeFinal,
        openAnks:    top5Open,
        closeAnks:   top5Close,
      },
      cp: {
        openPattis:  cpOpen.cpPanels.flatMap(p => p.pattis),
        closePattis: cpClose.cpPanels.flatMap(p => p.pattis),
      },
      chain: {
        openHits:  cpOpen.chainHits,
        closeHits: cpClose.chainHits,
      },
      cycle: {
        openPattis:  cpOpen.bridges.map(b => b.cyclePatti),
        closePattis: cpClose.bridges.map(b => b.cyclePatti),
      },
      jodis: finalTop10,
    }
  };
};

// ════════════════════════════════════════════════════════════════════════
// ║  BACKTEST (v7: STRONG-only hits + confidence split)                ║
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
    total: 0,
    openPanelStrict: 0, openPanelAny: 0, closePanelStrict: 0, closePanelAny: 0,
    openAnkStrict: 0, openAnkAny: 0, closeAnkStrict: 0, closeAnkAny: 0,
    openStrongHit: 0, closeStrongHit: 0,
    bothAnkStrict: 0, bothAnkAny: 0, jodiHit: 0,
    openAnkToCloseStrict: 0, openAnkToCloseAny: 0,
    closeAnkToOpenStrict: 0, closeAnkToOpenAny: 0,
    openPattiToCloseStrict: 0, openPattiToCloseAny: 0,
    closePattiToOpenStrict: 0, closePattiToOpenAny: 0,
    // v7: confidence split
    openStrongHighConfTot: 0, openStrongHighConfHit: 0,
    openStrongLowConfTot: 0,  openStrongLowConfHit: 0,
    closeStrongHighConfTot: 0, closeStrongHighConfHit: 0,
    closeStrongLowConfTot: 0,  closeStrongLowConfHit: 0,
    // v7: regime counts
    openRegimeDiverseTot: 0, openRegimeConcentratedTot: 0,
    closeRegimeDiverseTot: 0, closeRegimeConcentratedTot: 0,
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

    const anyOpenPattiSet = new Set([
      ...s.rebuilt.openPattis.map(p => p.patti), ...s.original.openPattis.map(p => p.patti),
      ...s.cp.openPattis.map(p => p.patti), ...s.chain.openHits, ...s.cycle.openPattis,
    ]);
    const anyClosePattiSet = new Set([
      ...s.rebuilt.closePattis.map(p => p.patti), ...s.original.closePattis.map(p => p.patti),
      ...s.cp.closePattis.map(p => p.patti), ...s.chain.closeHits, ...s.cycle.closePattis,
    ]);
    const anyOpenAnkSet  = new Set([...s.rebuilt.openAnks.map(a => a.ank),  ...s.original.openAnks.map(a => a.ank)]);
    const anyCloseAnkSet = new Set([...s.rebuilt.closeAnks.map(a => a.ank), ...s.original.closeAnks.map(a => a.ank)]);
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
    if (rebuiltOpenStrongSet.has(actualOpenAnk))      st.openStrongHit++;
    if (rebuiltCloseStrongSet.has(actualCloseAnk))    st.closeStrongHit++;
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

    // v7: confidence & regime tracking (open side)
    const openHighConf = s.rebuilt.openConfidence === 'HIGH';
    if (openHighConf) {
      st.openStrongHighConfTot++;
      if (rebuiltOpenStrongSet.has(actualOpenAnk)) st.openStrongHighConfHit++;
    } else {
      st.openStrongLowConfTot++;
      if (rebuiltOpenStrongSet.has(actualOpenAnk)) st.openStrongLowConfHit++;
    }
    if (s.rebuilt.openRegime === 'DIVERSE') st.openRegimeDiverseTot++;
    else st.openRegimeConcentratedTot++;

    const closeHighConf = s.rebuilt.closeConfidence === 'HIGH';
    if (closeHighConf) {
      st.closeStrongHighConfTot++;
      if (rebuiltCloseStrongSet.has(actualCloseAnk)) st.closeStrongHighConfHit++;
    } else {
      st.closeStrongLowConfTot++;
      if (rebuiltCloseStrongSet.has(actualCloseAnk)) st.closeStrongLowConfHit++;
    }
    if (s.rebuilt.closeRegime === 'DIVERSE') st.closeRegimeDiverseTot++;
    else st.closeRegimeConcentratedTot++;

    if (progress && (k + 1) % 10 === 0)
      process.stderr.write('\r  Backtest: ' + (k + 1) + '/' + testIndices.length + ' done   ');
  }
  if (progress) process.stderr.write('\r  Backtest: ' + testIndices.length + '/' + testIndices.length + ' done   \n');

  const actualTested = DAY_NAMES.reduce((s, d) => s + stats[d].total, 0);
  return { stats, requested: testIndices.length, tested: actualTested, skippedNoDay, minHistory,
           days: allowedDays ? [...allowedDays] : null };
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

  const fmtRatio = (n, t) => t > 0 ? n + '/' + t : '-';
  const fmtPair  = (strict, any, t) => t > 0 ? strict + '/' + any : '-';
  const pad      = (s, w) => String(s).padStart(w);

  const T = {
    total: 0, openPanelStrict: 0, openPanelAny: 0, closePanelStrict: 0, closePanelAny: 0,
    openAnkStrict: 0, openAnkAny: 0, closeAnkStrict: 0, closeAnkAny: 0,
    openStrongHit: 0, closeStrongHit: 0,
    bothAnkStrict: 0, bothAnkAny: 0, jodiHit: 0,
    openAnkToCloseStrict: 0, openAnkToCloseAny: 0,
    closeAnkToOpenStrict: 0, closeAnkToOpenAny: 0,
    openPattiToCloseStrict: 0, openPattiToCloseAny: 0,
    closePattiToOpenStrict: 0, closePattiToOpenAny: 0,
    openStrongHighConfTot: 0, openStrongHighConfHit: 0,
    openStrongLowConfTot: 0,  openStrongLowConfHit: 0,
    closeStrongHighConfTot: 0, closeStrongHighConfHit: 0,
    closeStrongLowConfTot: 0,  closeStrongLowConfHit: 0,
    openRegimeDiverseTot: 0, openRegimeConcentratedTot: 0,
    closeRegimeDiverseTot: 0, closeRegimeConcentratedTot: 0,
  };
  DAY_NAMES.forEach(d => {
    const s = stats[d];
    if (s.total === 0) return;
    Object.keys(T).forEach(k => { T[k] += s[k]; });
  });

  console.log('\n  PRIMARY');
  console.log('  ┌──────┬───────┬─────────────┬─────────────┬─────────────┬─────────────┬─────────────┬─────────┐');
  console.log('  │ DAY  │ TESTS │ OPEN-PNL    │ CLOSE-PNL   │ OPEN-ANK    │ CLOSE-ANK   │ BOTH-ANK    │ JODI    │');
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

  // v7: STRONG-only hit rate + confidence split
  console.log('\n  STRONG-ANK  (top-2 only):');
  console.log('  ' + '─'.repeat(66));
  console.log('  OPEN  STRONG hit rate (all draws):  ' + pct(T.openStrongHit, T.total) +
              '   (' + T.openStrongHit + '/' + T.total + ')');
  console.log('    HIGH confidence:  ' + pct(T.openStrongHighConfHit, T.openStrongHighConfTot) +
              '   (' + T.openStrongHighConfHit + '/' + T.openStrongHighConfTot + ' draws)');
  console.log('    LOW  confidence:  ' + pct(T.openStrongLowConfHit, T.openStrongLowConfTot) +
              '   (' + T.openStrongLowConfHit + '/' + T.openStrongLowConfTot + ' draws)');
  const openLift = T.openStrongHighConfTot > 0 && T.openStrongLowConfTot > 0
    ? ((T.openStrongHighConfHit / T.openStrongHighConfTot) - (T.openStrongLowConfHit / T.openStrongLowConfTot)) * 100
    : 0;
  console.log('    HIGH-vs-LOW lift: ' + (openLift >= 0 ? '+' : '') + openLift.toFixed(1) + 'pp' +
              '   (' + (openLift >= 0 ? SYMBOLS.up + ' confidence signal is predictive' : SYMBOLS.down + ' confidence signal is anti-predictive') + ')');

  console.log('  CLOSE STRONG hit rate (all draws):  ' + pct(T.closeStrongHit, T.total) +
              '   (' + T.closeStrongHit + '/' + T.total + ')');
  console.log('    HIGH confidence:  ' + pct(T.closeStrongHighConfHit, T.closeStrongHighConfTot) +
              '   (' + T.closeStrongHighConfHit + '/' + T.closeStrongHighConfTot + ' draws)');
  console.log('    LOW  confidence:  ' + pct(T.closeStrongLowConfHit, T.closeStrongLowConfTot) +
              '   (' + T.closeStrongLowConfHit + '/' + T.closeStrongLowConfTot + ' draws)');
  const closeLift = T.closeStrongHighConfTot > 0 && T.closeStrongLowConfTot > 0
    ? ((T.closeStrongHighConfHit / T.closeStrongHighConfTot) - (T.closeStrongLowConfHit / T.closeStrongLowConfTot)) * 100
    : 0;
  console.log('    HIGH-vs-LOW lift: ' + (closeLift >= 0 ? '+' : '') + closeLift.toFixed(1) + 'pp' +
              '   (' + (closeLift >= 0 ? SYMBOLS.up + ' confidence signal is predictive' : SYMBOLS.down + ' confidence signal is anti-predictive') + ')');

  // v7: regime split
  console.log('\n  REGIME SPLIT  (which regime the model was in when predicting):');
  console.log('  OPEN   DIVERSE:      ' + T.openRegimeDiverseTot + ' draws (' + pct(T.openRegimeDiverseTot, T.total) + ')');
  console.log('         CONCENTRATED: ' + T.openRegimeConcentratedTot + ' draws (' + pct(T.openRegimeConcentratedTot, T.total) + ')');
  console.log('  CLOSE  DIVERSE:      ' + T.closeRegimeDiverseTot + ' draws (' + pct(T.closeRegimeDiverseTot, T.total) + ')');
  console.log('         CONCENTRATED: ' + T.closeRegimeConcentratedTot + ' draws (' + pct(T.closeRegimeConcentratedTot, T.total) + ')');

  const thin = DAY_NAMES.filter(d => stats[d].total > 0 && stats[d].total < 20);
  if (thin.length > 0) console.log('\n  ⚠ Small per-day sample: ' + thin.map(d => d + '=' + stats[d].total).join(', '));
  console.log('\n' + LINE + '\n');
};

// ════════════════════════════════════════════════════════════════════════
// ║  MAIN REPORT                                                       ║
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
  const { cpOpen, cpClose, openCPRepeats, closeCPRepeats,
          openCPValidation, closeCPValidation, doubleConfirmed,
          openFinal, closeFinal, rebuiltPanels, finalTop10,
          openTiers, closeTiers, openAnkResult, closeAnkResult } = P;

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
  console.log('  LEGEND  ' + SYMBOLS.strongStar + ' strong ank   ' + SYMBOLS.doubleStar + ' confirmed both sides   ' +
              SYMBOLS.bridgeArrow + ' bridge   ' + SYMBOLS.fromJodi + ' from jodi feedback');

  // ── TOP ANK (v7: regime + entropy + margin display) ──
  const showAnkBlock = (title, tiers, ankResult) => {
    console.log('\n     ' + title + '  [regime=' + ankResult.regime +
                ', H=' + ankResult.entropy.toFixed(2) +
                ', conf=' + tiers.confidence + ']');
    tiers.margins.forEach(m => {
      const tier = tiers.tierMap[m.ank];
      let tag;
      if (tier === 'STRONG') tag = '[' + SYMBOLS.strongStar + ' STRONG]';
      else if (tier === 'STRONG_BORDERLINE') tag = '[STRONG*]';
      else if (tier === 'BORDERLINE') tag = '[BORDERLINE]';
      else tag = '[NORMAL]';
      const margin = m.marginToNext > 0 ? '  margin→' + m.marginToNext.toFixed(1) : '';
      console.log('       ' + m.rank + '. Ank ' + m.ank + '  score ' + m.score.toFixed(1) + '  ' + tag + margin);
    });
  };

  console.log('\n  🎯 TOP ANK  (margins & confidence):');
  showAnkBlock('Open:',  openTiers,  openAnkResult);
  showAnkBlock('Close:', closeTiers, closeAnkResult);

  console.log('\n     Margin analysis:');
  console.log('       Open  : rank1→2 = ' + openTiers.margin12.toFixed(1) +
              '   rank2→3 = ' + openTiers.margin23.toFixed(1));
  console.log('       Close : rank1→2 = ' + closeTiers.margin12.toFixed(1) +
              '   rank2→3 = ' + closeTiers.margin23.toFixed(1));
  if (openTiers.borderlineList.length > 0)
    console.log('       ⚠ Open borderline: ank ' + openTiers.borderlineList.join(',') + ' (near STRONG — watch)');
  if (closeTiers.borderlineList.length > 0)
    console.log('       ⚠ Close borderline: ank ' + closeTiers.borderlineList.join(',') + ' (near STRONG — watch)');

  // ── TOP 10 JODIS ──
  const jodiTier = jodi => {
    const oTier = openTiers.tierMap[Number(jodi[0])];
    const cTier = closeTiers.tierMap[Number(jodi[1])];
    const strong = (t) => t === 'STRONG' || t === 'STRONG_BORDERLINE';
    return (strong(oTier) && strong(cTier)) ? 'STRONG' : 'NORMAL';
  };
  console.log('\n  🎯 TOP 10 JODIS:');
  console.log('  ┌────┬──────┬─────────┬──────────┬──────────┬───────┬───────┬──────────┬─────────┬────────┐');
  console.log('  │ #  │ JODI │ SCORE   │ PANEL    │ TRAD     │ FARAK │ BERIJ │ JODI→    │ STATUS  │ TIER   │');
  console.log('  ├────┼──────┼─────────┼──────────┼──────────┼───────┼───────┼──────────┼─────────┼────────┤');
  finalTop10.forEach((j, idx) => {
    const indicator = j.validated ? ' ✓' : '';
    const fromRebuild = j.fromRebuild ? ' ' + SYMBOLS.fromJodi : '   ';
    const status = j.validated ? 'VALID' : 'PENDING';
    const tier = jodiTier(j.jodi);
    console.log(`  │ ${(idx+1).toString().padStart(2)} │ ${j.jodi}   │ ${j.score.toFixed(1).padStart(7)} │ ${j.panelScore.toFixed(1).padStart(8)} │ ${j.traditionalScore.toFixed(1).padStart(8)} │   ${j.farak}    │   ${j.berij}   │  ${fromRebuild}    │ ${status.padStart(7)} │ ${tier.padStart(6)} │${indicator}`);
  });
  console.log('  └────┴──────┴─────────┴──────────┴──────────┴───────┴───────┴──────────┴─────────┴────────┘');

  // ── CP → PANEL → STRONG ANK ──
  if (openCPValidation.length > 0 || closeCPValidation.length > 0) {
    console.log('\n  ' + SYMBOLS.doubleStar + '  CP → PANEL → STRONG ANK VALIDATION');
    console.log('  ' + '─'.repeat(66));
    const showCP = (title, validation) => {
      if (validation.length === 0) return;
      console.log('  ' + title);
      validation.forEach(v => {
        const strongStr = v.strongPanels.length > 0
          ? v.strongPanels.map(p => `${p.patti}(${p.ank})`).join(', ') : '(none)';
        const borderlineStr = v.borderlinePanels.length > 0
          ? v.borderlinePanels.map(p => `${p.patti}(${p.ank})`).join(', ') : '';
        const confStr = v.confirmedPanels.length > 0
          ? v.confirmedPanels.map(p => `${p.patti}(${p.ank})${SYMBOLS.strongStar}`).join(', ') : '(none)';
        console.log(`    CP ${v.cp}  [freq=${v.frequency} score=${v.score.toFixed(1)}]`);
        console.log(`      own strong: ${strongStr}`);
        if (borderlineStr) console.log(`      borderline: ${borderlineStr}  (near-strong)`);
        console.log(`      confirmed:  ${confStr}`);
      });
    };
    showCP('OPEN  (own strong = open anks; cross = close anks)', openCPValidation);
    showCP('CLOSE (own strong = close anks; cross = open anks)', closeCPValidation);

    if (doubleConfirmed.length > 0) {
      console.log('\n  ' + SYMBOLS.doubleStar + '  DOUBLE-CONFIRMED (strong on BOTH sides):');
      doubleConfirmed.forEach(dc => {
        console.log(`      ${dc.patti} (ank ${dc.ank})  open CP ${dc.cpOpen} + close CP ${dc.cpClose}`);
      });
    } else {
      console.log('\n  ' + SYMBOLS.doubleStar + '  DOUBLE-CONFIRMED: (none this draw)');
    }
  }

  console.log('\n  📋 REBUILT PANELS:');
  console.log('     Open:');
  rebuiltPanels.openPattis.slice(0,5).forEach((p, idx) => {
    const fromJodi = rebuiltPanels.jodiDerivedOpen.some(a => a.ank === p.ank) ? ' ' + SYMBOLS.fromJodi : '';
    const tier = openTiers.tierMap[p.ank] || 'NORMAL';
    console.log('          ' + (idx+1) + '. ' + p.patti + ' (ank=' + p.ank + ', score=' + p.score.toFixed(1) + fromJodi + ')  [' + tier + ']');
  });
  console.log('     Close:');
  rebuiltPanels.closePattis.slice(0,5).forEach((p, idx) => {
    const fromJodi = rebuiltPanels.jodiDerivedClose.some(a => a.ank === p.ank) ? ' ' + SYMBOLS.fromJodi : '';
    const tier = closeTiers.tierMap[p.ank] || 'NORMAL';
    console.log('          ' + (idx+1) + '. ' + p.patti + ' (ank=' + p.ank + ', score=' + p.score.toFixed(1) + fromJodi + ')  [' + tier + ']');
  });

  console.log('\n  PANEL   Open (after CP boost):');
  openFinal.forEach((p, idx) => {
    const boost = p.ankCheckBoost > 0 ? ' ' + SYMBOLS.strongStar + '+' + p.ankCheckBoost : '';
    console.log('          ' + (idx+1) + '. ' + p.patti + ' (ank=' + p.ank + ', score=' + p.score.toFixed(1) + getRepeatIndicator(p.repeatScore) + boost + ')');
  });
  console.log('\n          Close (after CP boost):');
  closeFinal.forEach((p, idx) => {
    const boost = p.ankCheckBoost > 0 ? ' ' + SYMBOLS.strongStar + '+' + p.ankCheckBoost : '';
    console.log('          ' + (idx+1) + '. ' + p.patti + ' (ank=' + p.ank + ', score=' + p.score.toFixed(1) + getRepeatIndicator(p.repeatScore) + boost + ')');
  });

  const cpTierFn = score => score > 50 ? 'STRONG' : 'NORMAL';
  if (openCPRepeats.length > 0 || closeCPRepeats.length > 0) {
    console.log('\n  CP REPEATS:');
    if (openCPRepeats.length > 0) {
      console.log('    Open CPs:');
      openCPRepeats.slice(0,3).forEach(cpData => {
        console.log('      CP ' + cpData.cp + ' (freq=' + cpData.frequency + ', score=' + cpData.score.toFixed(1) + ')  [' + cpTierFn(cpData.score) + ']');
      });
    }
    if (closeCPRepeats.length > 0) {
      console.log('    Close CPs:');
      closeCPRepeats.slice(0,3).forEach(cpData => {
        console.log('      CP ' + cpData.cp + ' (freq=' + cpData.frequency + ', score=' + cpData.score.toFixed(1) + ')  [' + cpTierFn(cpData.score) + ']');
      });
    }
  }

  if (cycleWatch.length > 0) console.log('\n  CYCLE   ' + cycleWatch.join('   '));

  console.log('\n  CYCLE BACKTEST over ' + data.length + ' draws:');
  console.log('  Tested ' + bt.tested + ' chains  →  ' + bt.hits + ' hits  (' + bt.hitRate.toFixed(1) + '% hit rate)');
  if (bt.examples.length > 0) {
    console.log('  Recent confirmed chains:');
    bt.examples.slice(0,3).forEach(e => {
      const tier = cyclePattiTier[e.cp] || 'NORMAL';
      console.log('    ' + e.src + ' ' + SYMBOLS.bridgeArrow + ' ' + e.bridge + ' ' + SYMBOLS.bridgeArrow + ' ' + e.cp + ' ' + SYMBOLS.confirmedHit + '  [' + tier + ']');
    });
  }
  console.log('\n' + LINE + '\n');
};

// ── ENTRY ──────────────────────────────────────────────────────────────────
const filePath = process.argv[2];
if (!filePath) { console.log('Usage: node fixed_v7.js ./inputData/kalyan.html'); process.exit(1); }

const readline = require('readline');
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const allData = parse(fs.readFileSync(filePath, 'utf-8'));

console.log('\n📂 ' + path.basename(filePath) + '  \u2014  ' + allData.length + ' total draws available');

const _famSizes = Object.values(FAMILIES).map(f => f.length);
const _famTotal = _famSizes.reduce((a,b) => a+b, 0);
const _famOk = _famTotal === 220 && new Set(Object.values(FAMILIES).flat()).size === 220 && _famSizes.every(s => s === 22);
console.log('   FAMILIES: ' + _famTotal + ' pattis, 22/family ' + (_famOk ? '✓' : '⚠ INVALID'));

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
console.log('   Or type any number (e.g. 45)\n');

rl.question('How many draws to use? ', answer => {
  const presets = { '1':30, '2':60, '3':90, '4':180, '5':0 };
  let days = presets[answer.trim()] !== undefined ? presets[answer.trim()] : parseInt(answer.trim());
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