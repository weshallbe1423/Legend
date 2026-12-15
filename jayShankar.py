"""
matka_final.py — complete Python port.

Builds on matka_step1.py (parsing, Ank scoring, Jodi scoring — both
validated bit-for-bit against the JS version) and adds everything else:
patti-level Panel scoring, CP repeats, CP+StrongAnk matches, cycle
bridges, and Sangam/Half Sangam recommendations. STRONG/NORMAL tiering
is threaded through every section from the start.

One documented simplification vs. the JS version: the JS "PANEL
(original)" score blends 5 components (base decay/gap 35%, CP-panel
score 25%, chain-hit bonus 15%, cycle-bridge bonus 10%, CP-repeat bonus
15%). This port keeps the two most-discussed, most-validated components
— base decay/gap and CP-repeat bonus — and keeps chain-hits and cycle
bridges as their own separate, fully-shown sections rather than folding
them into the panel score too. Panel score here = base*0.6 + repeat*0.4.
Worth revisiting if you want a closer 1:1 match later.
"""

import re
import sys
import pandas as pd
import numpy as np


# ── FAMILIES TABLE ───────────────────────────────────────────────────────
# Same table as the JS FAMILIES const — every valid 3-digit patti grouped
# by its Ank (digit-sum mod 10).
FAMILIES = {
    0: ['127','136','145','190','235','370','280','460','389','479','569','578','118','226','244','299','334','488','668','677'],
    1: ['128','137','146','236','245','290','380','470','489','560','678','579','119','155','227','335','344','399','588','669'],
    2: ['129','138','147','156','237','246','345','390','480','570','679','589','110','228','255','336','499','660','688','778'],
    3: ['120','139','148','157','238','247','256','346','490','580','670','689','166','229','337','355','445','599','779','788'],
    4: ['130','149','158','167','239','248','257','347','356','590','680','789','112','220','266','338','446','455','699','770'],
    5: ['140','159','168','230','249','258','267','348','357','456','690','780','113','122','177','339','366','447','799','889'],
    6: ['123','150','169','178','240','259','268','349','358','457','367','790','114','277','330','448','466','556','880','899'],
    7: ['124','160','179','250','269','278','340','359','368','458','467','890','115','133','188','223','377','449','557','566'],
    8: ['125','134','170','189','260','279','350','369','378','459','567','468','116','224','233','288','440','477','558','990'],
    9: ['126','135','180','234','270','289','360','379','450','469','117','478','568','144','199','225','388','559','577','667'],
}


# ── PARSING ──────────────────────────────────────────────────────────────
def parse_html(html: str) -> pd.DataFrame:
    if html.rfind("<tr") > html.rfind("</tr>"):
        html = re.sub(r"(</tbody>|</table>)", r"</tr>\1", html, count=1, flags=re.IGNORECASE)

    rows = re.findall(r"<tr[^>]*>([\s\S]*?)</tr>", html)
    records = []
    for row in rows:
        cells = [re.sub(r"<[^>]+>", "", td).strip()
                 for td in re.findall(r"<td[^>]*>([\s\S]*?)</td>", row)]
        start = 1 if cells and re.search(r"\d{2}/\d{2}/\d{4}", cells[0]) else 0
        for i in range(start, len(cells) - 2, 3):
            o, j, c = cells[i], cells[i + 1], cells[i + 2]
            if re.fullmatch(r"\d{3}", o) and re.fullmatch(r"\d{2}", j) and re.fullmatch(r"\d{3}", c):
                records.append({"open": o, "jodi": j, "close": c})

    return pd.DataFrame(records)


# ── ANK ──────────────────────────────────────────────────────────────────
def get_ank(patti_series: pd.Series) -> pd.Series:
    digits = patti_series.apply(lambda p: sum(int(c) for c in p))
    return digits % 10


def canonical_patti(p: str) -> str:
    """Digits sorted ascending. Needed because FAMILIES stores pattis in
    whatever order the source data uses (e.g. '670'), while CP-derived
    candidates are always built in ascending order (e.g. '067') — the
    exact mismatch that caused a real bug in the JS version. Every
    lookup that compares a FAMILIES-sourced patti against a CP-derived
    one goes through this first."""
    return "".join(sorted(p))


# ── DECAY-WEIGHTED ANK SCORE ─────────────────────────────────────────────
def score_anks(df: pd.DataFrame, role: str, lam: float = 0.04) -> pd.DataFrame:
    """
    Composite Ank score — this replaced an earlier, INCORRECT version
    that only implemented plain decay-weighted frequency. That earlier
    version was validated bit-for-bit against a hand-written decay-only
    JS snippet, which matched — but the ACTUAL BigHeadShot.js scoreAnks()
    is a 5-part composite, and that earlier validation never actually
    checked against it. Ported directly from the real function this time:

      freqRec (35%) - raw (non-decayed) count in just the last 10 draws
      freqAll (15%) - decay-weighted frequency over the full window
      gapScore (20%) - how overdue this Ank is, relative to its own avg gap
      transScore (20%) - 30-day Ank-to-Ank transition probability, given
                          the most recent Ank on this side
      crossScore (10%, close side only) - 30-day Open-Ank -> Close-Ank
                          probability, given today's/most recent Open Ank
    """
    n = len(df)
    data = df.reset_index(drop=True).copy()
    data["_ank"] = get_ank(data[role])

    days_ago = np.arange(n - 1, -1, -1)
    weight = np.exp(-lam * days_ago)
    freq_all = pd.Series(weight, index=data.index).groupby(data["_ank"]).sum().reindex(range(10), fill_value=0.0)
    max_f_all = max(freq_all.max(), 1)

    freq_rec = data["_ank"].tail(10).value_counts().reindex(range(10), fill_value=0)
    max_f_rec = max(freq_rec.max(), 1)

    last_idx = data.groupby("_ank").apply(lambda g: g.index.max(), include_groups=False).reindex(range(10))
    cnt = data["_ank"].value_counts().reindex(range(10), fill_value=0)
    gap_score = {}
    for a in range(10):
        avg = n / max(cnt[a], 1)
        last_a = last_idx[a]
        gap = (n - 1) - (-1 if pd.isna(last_a) else last_a)  # unseen Anks default to JS's last=-1
        gap_score[a] = min(max(0, gap / avg - 0.5), 2) * 25

    last_ank = int(data["_ank"].iloc[-1])
    rec30 = data["_ank"].tail(30).reset_index(drop=True)
    trans = {}
    for i in range(1, len(rec30)):
        frm, to = int(rec30.iloc[i - 1]), int(rec30.iloc[i])
        trans.setdefault(frm, [0] * 10)
        trans[frm][to] += 1
    t_row = trans.get(last_ank, [0] * 10)
    t_tot = max(sum(t_row), 1)
    t_score = [v / t_tot * 100 for v in t_row]

    cross_score = [0.0] * 10
    if role == "close":
        last_oa = int(get_ank(pd.Series([data["open"].iloc[-1]])).iloc[0])
        cross = {}
        for _, row in data.tail(30).iterrows():
            oa = int(get_ank(pd.Series([row["open"]])).iloc[0])
            ca = int(get_ank(pd.Series([row["close"]])).iloc[0])
            cross.setdefault(oa, [0] * 10)
            cross[oa][ca] += 1
        row = cross.get(last_oa, [0] * 10)
        tot = max(sum(row), 1)
        cross_score = [v / tot * 100 for v in row]

    rows = []
    for a in range(10):
        score = (freq_rec[a] / max_f_rec * 35 + freq_all[a] / max_f_all * 15 +
                 gap_score[a] * 0.20 + t_score[a] * 0.20 + cross_score[a] * 0.10)
        rows.append({"ank": a, "score": score})

    return pd.DataFrame(rows).sort_values("score", ascending=False).reset_index(drop=True)


# ── TIERING ───────────────────────────────────────────────────────────────
ANK_STRONG_THRESHOLD = 50
CP_STRONG_THRESHOLD = 50


def tier_anks(scores: pd.DataFrame, threshold: float = ANK_STRONG_THRESHOLD) -> pd.DataFrame:
    scores = scores.reset_index(drop=True).copy()
    is_top2 = scores.index < 2
    is_strong = is_top2 & (scores["score"] > threshold)
    scores["tier"] = np.where(is_strong, "STRONG", "NORMAL")
    return scores


def cp_tier(score: float) -> str:
    return "STRONG" if score > CP_STRONG_THRESHOLD else "NORMAL"


# ── JODI SCORING ──────────────────────────────────────────────────────────
def score_jodis(df: pd.DataFrame, open_ranks: pd.DataFrame, close_ranks: pd.DataFrame,
                 lam: float = 0.04) -> pd.DataFrame:
    n = len(df)
    data = df.reset_index(drop=True).copy()
    data["open_ank"] = get_ank(data["open"])
    data["close_ank"] = get_ank(data["close"])
    data["jodi_key"] = data["open_ank"].astype(str) + data["close_ank"].astype(str)

    recent = data.tail(30)
    co_recent = pd.crosstab(recent["open_ank"], recent["close_ank"]) \
                  .reindex(index=range(10), columns=range(10), fill_value=0)
    co_recent_norm = co_recent.div(co_recent.sum(axis=1).replace(0, 1), axis=0)

    co_hist = pd.crosstab(data["open_ank"], data["close_ank"]) \
                .reindex(index=range(10), columns=range(10), fill_value=0)
    co_hist_norm = co_hist.div(co_hist.sum(axis=1).replace(0, 1), axis=0)

    days_ago = np.arange(n - 1, -1, -1)
    data["weight"] = np.exp(-lam * days_ago)
    jodi_decay = data.groupby("jodi_key")["weight"].sum()
    max_decay = max(jodi_decay.max(), 1)

    jodi_last_idx = data.groupby("jodi_key").apply(lambda g: g.index.max(), include_groups=False)
    jodi_count = data.groupby("jodi_key").size()

    farak_seq = (data["open_ank"] - data["close_ank"]).abs()
    farak_trans = pd.crosstab(farak_seq.iloc[:-1].reset_index(drop=True),
                               farak_seq.iloc[1:].reset_index(drop=True)) \
                     .reindex(index=range(10), columns=range(10), fill_value=0)

    last_open_ank = int(data["open_ank"].iloc[-1])
    last_close_ank = int(data["close_ank"].iloc[-1])
    last_farak = abs(last_open_ank - last_close_ank)
    last_berij = (last_open_ank + last_close_ank) % 10

    farak_row = farak_trans.loc[last_farak] if last_farak in farak_trans.index else pd.Series(0, index=range(10))
    next_farak_signal = farak_row / max(farak_row.sum(), 1) * 100

    open_rank = dict(zip(open_ranks["ank"], open_ranks.index))
    close_rank = dict(zip(close_ranks["ank"], close_ranks.index))

    grid = pd.MultiIndex.from_product([range(10), range(10)], names=["oa", "ca"]).to_frame(index=False)
    grid["jodi"] = grid["oa"].astype(str) + grid["ca"].astype(str)
    grid["farak"] = (grid["oa"] - grid["ca"]).abs()
    grid["berij"] = (grid["oa"] + grid["ca"]) % 10

    grid["coR"] = co_recent_norm.values.flatten()
    grid["coH"] = co_hist_norm.values.flatten()

    grid["decay_score"] = grid["jodi"].map(jodi_decay).fillna(0) / max_decay * 100
    grid["farak_signal"] = grid["farak"].map(next_farak_signal).fillna(0)
    grid["berij_signal"] = np.where(grid["berij"] == last_berij, 15, 0)

    last_idx = grid["jodi"].map(jodi_last_idx).fillna(0)
    count = grid["jodi"].map(jodi_count).fillna(0)
    gap = n - 1 - last_idx
    avg_gap = n / count.clip(lower=1)
    grid["gap_score"] = ((gap / avg_gap - 0.5).clip(0, 3)) * 20

    grid["open_rank_bonus"] = grid["oa"].map(open_rank).apply(
        lambda r: max(0, 6 - r) * 5 if pd.notna(r) else 0)
    grid["close_rank_bonus"] = grid["ca"].map(close_rank).apply(
        lambda r: max(0, 6 - r) * 5 if pd.notna(r) else 0)

    raw = (grid["coR"] * 100 * 0.35 + grid["coH"] * 100 * 0.15 + grid["decay_score"] * 0.10 +
           grid["gap_score"] * 0.10 + grid["farak_signal"] * 0.15 + grid["berij_signal"] * 0.05 +
           (grid["open_rank_bonus"] + grid["close_rank_bonus"]) * 0.10)

    never_co_occurred = (grid["coR"] == 0) & (grid["coH"] == 0)
    grid["score"] = np.where(never_co_occurred, raw * 0.2, raw)

    return grid[["jodi", "score", "coR", "coH"]].sort_values("score", ascending=False).reset_index(drop=True)


def tier_jodis(jodi_scores: pd.DataFrame, open_tiered: pd.DataFrame, close_tiered: pd.DataFrame) -> pd.DataFrame:
    jodi_scores = jodi_scores.copy()
    open_tier_map = dict(zip(open_tiered["ank"], open_tiered["tier"]))
    close_tier_map = dict(zip(close_tiered["ank"], close_tiered["tier"]))

    open_digit = jodi_scores["jodi"].str[0].astype(int)
    close_digit = jodi_scores["jodi"].str[1].astype(int)
    open_tier = open_digit.map(open_tier_map)
    close_tier = close_digit.map(close_tier_map)

    jodi_scores["tier"] = np.where((open_tier == "STRONG") & (close_tier == "STRONG"),
                                    "STRONG", "NORMAL")
    return jodi_scores


def annotate_jodi(open_ank: int, close_ank: int, jodi_tiered: pd.DataFrame) -> str:
    """Looks up a specific (open_ank, close_ank) pairing in the already-
    scored & tiered Jodi table — used to cross-check Sangam combos
    against what the Jodi layer independently concluded about the same
    digit pairing."""
    jodi_str = f"{open_ank}{close_ank}"
    match = jodi_tiered[jodi_tiered["jodi"] == jodi_str]
    if match.empty:
        return "not in Top 10"
    return match.iloc[0]["tier"]


# ── PATTI-LEVEL PANEL SCORING ─────────────────────────────────────────────
def score_pattis(df: pd.DataFrame, allowed_anks: list, role: str,
                  lam: float = 0.04, boost_set: set = None) -> pd.DataFrame:
    """
    Patti-level score for a given side (open/close), restricted to a set
    of allowed Anks. Two components: decay-weighted recency/frequency of
    each patti actually drawn, plus a gap ("how overdue") bonus.

    Candidate universe = every patti in FAMILIES[ank] for each allowed
    ank, UNIONED with any patti actually drawn with that ank (covers the
    rare case a drawn patti isn't in the hardcoded FAMILIES list).
    """
    boost_set = boost_set or set()
    n = len(df)
    allowed = set(allowed_anks)
    data = df.reset_index(drop=True).copy()
    data["ank"] = get_ank(data[role])

    candidates = set()
    for a in allowed_anks:
        candidates.update(FAMILIES.get(a, []))
    candidates.update(data.loc[data["ank"].isin(allowed), role])

    subset = data[data["ank"].isin(allowed)].copy()
    days_ago = n - 1 - subset.index
    subset["weight"] = np.exp(-lam * days_ago)

    decay_map = subset.groupby(role)["weight"].sum()
    freq_map = subset.groupby(role).size()
    last_idx_map = subset.groupby(role).apply(lambda g: g.index.max(), include_groups=False)
    max_decay = max(decay_map.max() if len(decay_map) else 0, 1)

    cand = pd.DataFrame({"patti": sorted(candidates)})
    cand["ank"] = get_ank(cand["patti"])
    cand = cand[cand["ank"].isin(allowed)].reset_index(drop=True)

    cand["decay_score"] = cand["patti"].map(decay_map).fillna(0) / max_decay * 100
    cand["freq"] = cand["patti"].map(freq_map).fillna(0)
    cand["last_idx"] = cand["patti"].map(last_idx_map)

    gap = n - 1 - cand["last_idx"].fillna(0)
    avg_gap = n / cand["freq"].clip(lower=1)
    has_freq = cand["freq"] > 0
    cand["gap_score"] = np.where(has_freq, ((gap / avg_gap - 0.5).clip(0, 2)) * 30, 0)

    cand["boost_score"] = np.where(cand["patti"].isin(boost_set), 25, 0)

    cand["score"] = cand["decay_score"] * 0.55 + cand["gap_score"] * 0.30 + cand["boost_score"] * 0.15

    return cand[["patti", "ank", "score"]].sort_values("score", ascending=False).reset_index(drop=True)


def tier_pattis(pattis: pd.DataFrame, ank_tier_map: dict) -> pd.DataFrame:
    pattis = pattis.copy()
    pattis["tier"] = pattis["ank"].map(ank_tier_map).fillna("NORMAL")
    return pattis


# ── BIDIRECTIONAL JODI <-> PANEL FEEDBACK LOOP ─────────────────────────────
# This is the piece that was missing from the first "final" version. The
# JS "TOP ANK" section does NOT display the plain decay score (that's
# only step 0, validated earlier) — it displays a MERGED score built by
# running Jodi predictions off the initial panels, deriving an Ank boost
# from those Jodis, then blending that back into the original decay
# score 60/40. Everything below ports that loop faithfully.

def build_cp_panel_boost(source_patti: str, df: pd.DataFrame, target_anks: list) -> set:
    """
    The 'boostSet' half of the JS buildCPPanel: the 3 CPs derivable from
    the most recent draw (source_patti), each expanded to candidate
    pattis (filtered to target_anks), scored by historical frequency,
    top-3-per-CP collected into a set that later boosts score_pattis().
    """
    cps = get_source_cps(source_patti)
    hist = {}
    for col in ("open", "close"):
        for p in df[col]:
            key = canonical_patti(p)
            hist[key] = hist.get(key, 0) + 1
    max_h = max(hist.values()) if hist else 1

    boost = set()
    for cp in cps:
        candidates = cp_to_pattis(cp)
        if target_anks:
            candidates = candidates[candidates["ank"].isin(target_anks)]
        candidates = candidates.copy()
        candidates["score"] = candidates["patti"].apply(lambda p: hist.get(canonical_patti(p), 0) / max_h * 100)
        top3 = candidates.sort_values("score", ascending=False).head(3)
        boost.update(top3["patti"])
    return boost


def predict_jodis_from_panels(df: pd.DataFrame, open_pattis: pd.DataFrame, close_pattis: pd.DataFrame,
                               top_open_anks: pd.DataFrame, top_close_anks: pd.DataFrame,
                               lam: float = 0.04) -> pd.DataFrame:
    """
    Scores all 100 (openDigit, closeDigit) Jodis using: decay-weighted
    historical frequency of the exact Jodi, a gap ("how overdue") score,
    a farak-transition signal, a panel-cross-reference score (do the
    given Open/Close panel pattis' own digits combine into this Jodi?),
    and a validation bonus if both digits are in the given top Ank list.

    NOTE on the JS "diversity selection" step this replaces: the JS
    version tracks used digits in a `Set()` and checks
    `[...usedSet].filter(d => d === candidate).length < 2` — but a Set
    can only ever contain 0 or 1 of a given value, so that count is
    always 0 or 1, meaning `< 2` is always true. The diversity filter is
    inert in the actual JS behavior — it never excludes anything beyond
    "take the top 10 by score", which is what this ports faithfully.
    """
    n = len(df)
    data = df.reset_index(drop=True)
    days_ago = np.arange(n - 1, -1, -1)
    weight = np.exp(-lam * days_ago)

    panel_jodi_scores = {}
    for _, op in open_pattis.iterrows():
        for _, cp in close_pattis.iterrows():
            for od in op["patti"]:
                for cd in cp["patti"]:
                    jodi = od + cd
                    w = (op["score"] / 100) * (cp["score"] / 100) * 2
                    panel_jodi_scores[jodi] = panel_jodi_scores.get(jodi, 0) + w

    weighted = pd.Series(weight, index=data.index)
    jodi_decay = weighted.groupby(data["jodi"]).sum()
    jodi_last = data.groupby("jodi").apply(lambda g: g.index.max(), include_groups=False)
    jodi_count = data.groupby("jodi").size()
    max_decay = max(jodi_decay.max(), 1)

    jodi_farak_seq = data["jodi"].apply(lambda j: abs(int(j[0]) - int(j[1])))
    farak_trans = {}
    for i in range(1, n):
        key = f"{jodi_farak_seq.iloc[i-1]}->{jodi_farak_seq.iloc[i]}"
        farak_trans[key] = farak_trans.get(key, 0) + 1

    last_jodi = data["jodi"].iloc[-1]
    last_farak = abs(int(last_jodi[0]) - int(last_jodi[1]))

    open_match_set = set(top_open_anks["ank"])
    close_match_set = set(top_close_anks["ank"])

    rows = []
    for oa in range(10):
        for ca in range(10):
            jodi = f"{oa}{ca}"
            hist_score = jodi_decay.get(jodi, 0) / max_decay * 100
            freq_score = jodi_count.get(jodi, 0) / n * 100

            last_pos = jodi_last.get(jodi, np.nan)
            cnt = jodi_count.get(jodi, 0)
            avg_gap = n / max(cnt, 1)
            gap_score = 0 if pd.isna(last_pos) else min(max(0, (n - 1 - last_pos) / avg_gap - 0.5), 3) * 15

            farak = abs(oa - ca)
            farak_score = farak_trans.get(f"{last_farak}->{farak}", 0) * 5

            panel_score = panel_jodi_scores.get(jodi, 0) * 20

            open_match = oa in open_match_set
            close_match = ca in close_match_set
            validation_score = 15 if (open_match and close_match) else 0

            total = (hist_score * 0.20 + freq_score * 0.10 + gap_score * 0.10 +
                     farak_score * 0.15 + panel_score * 0.30 + validation_score * 0.15)

            rows.append({"jodi": jodi, "openDigit": oa, "closeDigit": ca, "score": total,
                         "panelScore": panel_score / 20, "farak": farak, "berij": (oa + ca) % 10,
                         "openMatch": open_match, "closeMatch": close_match})

    result = pd.DataFrame(rows).sort_values("score", ascending=False).reset_index(drop=True)
    return result.head(10)


def derive_panels_from_jodis(jodis_df: pd.DataFrame) -> tuple:
    """Weights each top-Jodi's own open/close digit by score*1.5, summed
    per digit — the Ank boost derived FROM the Jodi predictions."""
    open_scores, close_scores = {}, {}
    for _, j in jodis_df.iterrows():
        oa, ca = int(j["jodi"][0]), int(j["jodi"][1])
        open_scores[oa] = open_scores.get(oa, 0) + j["score"] * 1.5
        close_scores[ca] = close_scores.get(ca, 0) + j["score"] * 1.5

    open_df = pd.DataFrame([{"ank": k, "score": v} for k, v in open_scores.items()]) \
        .sort_values("score", ascending=False).reset_index(drop=True)
    close_df = pd.DataFrame([{"ank": k, "score": v} for k, v in close_scores.items()]) \
        .sort_values("score", ascending=False).reset_index(drop=True)
    return open_df, close_df


def rebuild_panels_from_jodis(df: pd.DataFrame, top_jodis: pd.DataFrame,
                               original_open_pattis: pd.DataFrame, original_close_pattis: pd.DataFrame) -> dict:
    """
    THE function that actually produces what JS calls 'TOP ANK'. Blends
    the original (decay/gap) per-Ank score with a Jodi-derived Ank boost,
    60/40, with each side normalized to its own max first (this
    normalization was itself a real bug fix earlier in this project —
    see the JS version's comment for the full story).
    """
    jodi_derived_open, jodi_derived_close = derive_panels_from_jodis(top_jodis)

    raw_original_open = original_open_pattis.groupby("ank")["score"].sum()
    raw_original_close = original_close_pattis.groupby("ank")["score"].sum()

    max_original_open = max(raw_original_open.max() if len(raw_original_open) else 0, 1)
    max_original_close = max(raw_original_close.max() if len(raw_original_close) else 0, 1)
    max_jodi_open = max(jodi_derived_open["score"].max() if len(jodi_derived_open) else 0, 1)
    max_jodi_close = max(jodi_derived_close["score"].max() if len(jodi_derived_close) else 0, 1)

    merged_open, merged_close = {}, {}
    for ank, score in raw_original_open.items():
        merged_open[ank] = merged_open.get(ank, 0) + (score / max_original_open * 100) * 0.6
    for _, row in jodi_derived_open.iterrows():
        merged_open[row["ank"]] = merged_open.get(row["ank"], 0) + (row["score"] / max_jodi_open * 100) * 0.4

    for ank, score in raw_original_close.items():
        merged_close[ank] = merged_close.get(ank, 0) + (score / max_original_close * 100) * 0.6
    for _, row in jodi_derived_close.iterrows():
        merged_close[row["ank"]] = merged_close.get(row["ank"], 0) + (row["score"] / max_jodi_close * 100) * 0.4

    sorted_open = pd.DataFrame([{"ank": k, "score": v} for k, v in merged_open.items()]) \
        .sort_values("score", ascending=False).reset_index(drop=True)
    sorted_close = pd.DataFrame([{"ank": k, "score": v} for k, v in merged_close.items()]) \
        .sort_values("score", ascending=False).reset_index(drop=True)

    top_merged_open = sorted_open.head(5)["ank"].tolist()
    top_merged_close = sorted_close.head(5)["ank"].tolist()

    merged_open_pattis = score_pattis(df, top_merged_open, "open")
    merged_close_pattis = score_pattis(df, top_merged_close, "close")

    return {
        "openAnks": sorted_open,
        "closeAnks": sorted_close,
        "openPattis": merged_open_pattis.head(8).reset_index(drop=True),
        "closePattis": merged_close_pattis.head(8).reset_index(drop=True),
    }


# ── CP (CUT PANEL) ANALYSIS ────────────────────────────────────────────────
def get_source_cps(patti: str) -> list:
    """The 3 digit-pairs (CPs) derivable from a patti: positions (0,1),
    (1,2), (0,2). E.g. '378' -> ['37', '78', '38']."""
    return [patti[0] + patti[1], patti[1] + patti[2], patti[0] + patti[2]]


def cp_to_pattis(cp: str) -> pd.DataFrame:
    """Expands a 2-digit CP back into all 10 possible 3-digit families
    containing those two digits (one row per possible 3rd digit)."""
    d1, d2 = int(cp[0]), int(cp[1])
    rows = []
    for d3 in range(10):
        digits = sorted([d1, d2, d3])
        rows.append({"patti": "".join(map(str, digits)), "ank": sum(digits) % 10})
    return pd.DataFrame(rows)


def find_cp_repeats(df: pd.DataFrame, target_anks: list, lookback: int = 20) -> pd.DataFrame:
    """
    Scans the last `lookback` draws for CPs (digit-pairs) that repeat
    across multiple pattis, scored by frequency + how tight the last
    repeat gap was + recency. Filtered to CPs that touch at least one
    of the target (STRONG-side) Anks.

    Note: the position-tracking here (which index each CP appeared at)
    doesn't vectorize as cleanly as the Ank/Jodi scoring above — building
    a dict of lists via a plain loop is genuinely the clearest way to do
    this for ~180 elements (90 draws x open+close). Not everything needs
    forcing into a vectorized shape.
    """
    recent = df.tail(lookback).reset_index(drop=True)
    flat = []
    for _, row in recent.iterrows():
        flat.append(row["open"])
        flat.append(row["close"])
    flat_len = len(flat)

    cp_positions = {}
    for idx, patti in enumerate(flat):
        for cp in get_source_cps(patti):
            cp_positions.setdefault(cp, []).append(idx)

    rows = []
    for cp, positions in cp_positions.items():
        if len(positions) >= 2:
            freq = len(positions)
            last_gap = positions[-1] - positions[-2]
            recency = positions[-1] / flat_len
            score = min(100, (freq / lookback * 40) + (max(0, 1 - last_gap / 20) * 30) + (recency * 30))
            rows.append({"cp": cp, "frequency": freq, "lastGap": last_gap, "recency": recency, "score": score})

    result = pd.DataFrame(rows)
    if result.empty:
        return pd.DataFrame(columns=["cp", "frequency", "lastGap", "recency", "score"])

    target_set = set(target_anks)

    def touches_target(cp):
        return not target_set.isdisjoint(cp_to_pattis(cp)["ank"])

    result = result[result["cp"].apply(touches_target)]
    return result.sort_values("score", ascending=False).reset_index(drop=True)


def build_cp_ank_matches(cp_repeats: pd.DataFrame, ank_tier_map: dict, all_scored: pd.DataFrame) -> pd.DataFrame:
    """Pattis whose Ank is STRONG AND which share a digit-pair with one
    of the top-3 DISPLAYED CP repeats — surfaced explicitly regardless
    of overall panel rank, same as the JS buildCPAnkMatches feature."""
    if cp_repeats.empty:
        return pd.DataFrame(columns=["patti", "ank", "matchedCP", "score"])

    top_cps = set(cp_repeats.head(3)["cp"])

    def find_match(patti):
        for cp in get_source_cps(patti):
            if cp in top_cps:
                return cp
        return None

    cand = all_scored.copy()
    cand["tier"] = cand["ank"].map(ank_tier_map)
    cand = cand[cand["tier"] == "STRONG"].copy()
    cand["matchedCP"] = cand["patti"].apply(find_match)
    matches = cand[cand["matchedCP"].notna()].drop_duplicates("patti")

    return matches[["patti", "ank", "matchedCP", "score"]] \
        .sort_values("score", ascending=False).reset_index(drop=True)


# ── CYCLE / BRIDGE ANALYSIS ────────────────────────────────────────────────
def build_bridges(source_patti: str, df: pd.DataFrame) -> pd.DataFrame:
    """
    'Farak' of the source patti's last digit (or 0 if it contains a 0)
    determines what digit replaces any 0 found in a candidate 'bridge'
    patti, producing a 'cycle patti' to watch for. Bridges are ranked by
    how often they've historically contained a 0 (the substitutable slot).
    """
    src_digit = 0 if "0" in source_patti else int(source_patti[-1])
    farak = (10 - src_digit) % 10
    if farak == 0:
        return pd.DataFrame(columns=["bridge", "cyclePatti", "freq"])

    zero_open = df[df["open"].str.contains("0")]["open"]
    zero_close = df[df["close"].str.contains("0")]["close"]
    freq_counts = pd.concat([zero_open, zero_close]).value_counts().head(4)

    rows = []
    for bridge, freq in freq_counts.items():
        digits = [int(c) for c in bridge]
        digits[digits.index(0)] = farak
        cycle_patti = "".join(map(str, sorted(digits)))
        rows.append({"bridge": bridge, "cyclePatti": cycle_patti, "freq": int(freq)})

    return pd.DataFrame(rows)


def tier_cycle(bridges_open: pd.DataFrame, bridges_close: pd.DataFrame) -> dict:
    """Rank-based per side: the single highest-frequency bridge per side
    is STRONG, the rest NORMAL — same convention as the JS version."""
    tier_map = {}
    for bridges in (bridges_open, bridges_close):
        for i, row in bridges.head(3).reset_index(drop=True).iterrows():
            tier_map[row["cyclePatti"]] = "STRONG" if i == 0 else "NORMAL"
    return tier_map


def backtest_cycle_patti(df: pd.DataFrame, max_gap_to_bridge: int = 6, max_gap_after_bridge: int = 6) -> dict:
    """Sequential scan, same as the JS version — the nested early-exit
    'break' structure here doesn't vectorize cleanly, so this stays a
    plain loop rather than being forced into pandas."""
    flat = []
    for _, row in df.iterrows():
        flat.append(row["open"])
        flat.append(row["close"])
    n = len(flat)

    tested, hits, examples = 0, 0, []
    for i in range(n - 1):
        src = flat[i]
        src_digit = 0 if "0" in src else int(src[-1])
        farak = (10 - src_digit) % 10
        if farak == 0:
            continue

        for j in range(i + 1, min(i + 1 + max_gap_to_bridge, n)):
            bridge = flat[j]
            if "0" not in bridge:
                continue
            digits = [int(c) for c in bridge]
            digits[digits.index(0)] = farak
            cp = "".join(map(str, sorted(digits)))
            tested += 1
            for k in range(j + 1, min(j + 1 + max_gap_after_bridge, n)):
                if flat[k] == cp:
                    hits += 1
                    if len(examples) < 3:
                        examples.append({"src": src, "bridge": bridge, "cp": cp})
                    break
            break

    hit_rate = hits / tested * 100 if tested > 0 else 0
    return {"tested": tested, "hits": hits, "hitRate": hit_rate, "examples": examples}


# ── SANGAM / HALF SANGAM ───────────────────────────────────────────────────
def build_sangam(open_final: pd.DataFrame, close_final: pd.DataFrame,
                  open_scores: pd.DataFrame, close_scores: pd.DataFrame,
                  jodi_tiered: pd.DataFrame) -> dict:
    """
    Full Sangam = Open patti + Close patti. Half Sangam = one side's
    patti + the other side's single Ank. Built ONLY from STRONG-tier
    material — if either side lacks it, returns a skip message rather
    than falling back to weaker picks. Every combo is annotated against
    the Jodi table via annotate_jodi().
    """
    open_strong = open_final[open_final["tier"] == "STRONG"].sort_values("score", ascending=False)
    close_strong = close_final[close_final["tier"] == "STRONG"].sort_values("score", ascending=False)

    if open_strong.empty or close_strong.empty:
        missing = []
        if open_strong.empty:
            missing.append("Open")
        if close_strong.empty:
            missing.append("Close")
        return {"skip_message": f"Not enough STRONG patti candidates on the {' and '.join(missing)} side "
                                 "this run — skipping Sangam recommendations rather than fall back to weaker picks."}

    open_strong_anks = open_scores[open_scores["tier"] == "STRONG"]["ank"].tolist()
    close_strong_anks = close_scores[close_scores["tier"] == "STRONG"]["ank"].tolist()

    full_rows = []
    for _, op in open_strong.iterrows():
        for _, cp in close_strong.iterrows():
            full_rows.append({
                "combo": f"{op['patti']}-{cp['patti']}",
                "score": op["score"] + cp["score"],
                "jodiStatus": annotate_jodi(int(op["ank"]), int(cp["ank"]), jodi_tiered),
            })
    full_sangam = pd.DataFrame(full_rows).sort_values("score", ascending=False).head(4).reset_index(drop=True)

    half_a = []  # Open Patti + Close Ank
    if close_strong_anks:
        ca = close_strong_anks[0]
        for _, op in open_strong.head(2).iterrows():
            half_a.append({
                "combo": f"{op['patti']}-{ca}",
                "score": op["score"],
                "jodiStatus": annotate_jodi(int(op["ank"]), int(ca), jodi_tiered),
            })

    half_b = []  # Open Ank + Close Patti
    if open_strong_anks:
        oa = open_strong_anks[0]
        for _, cp in close_strong.head(2).iterrows():
            half_b.append({
                "combo": f"{oa}-{cp['patti']}",
                "score": cp["score"],
                "jodiStatus": annotate_jodi(int(oa), int(cp["ank"]), jodi_tiered),
            })

    return {
        "full_sangam": full_sangam,
        "half_sangam_patti_ank": pd.DataFrame(half_a),
        "half_sangam_ank_patti": pd.DataFrame(half_b),
    }


# ── CLI ──────────────────────────────────────────────────────────────────
DRAW_PRESETS = {"1": 30, "2": 60, "3": 90, "4": 180, "5": 0}  # 0 = all draws


def prompt_for_draw_count(total_available: int) -> int:
    """Interactive menu, same shape as the JS CLI: presets 1-5 plus a
    free-typed custom number. A positional CLI arg (sys.argv[2]) still
    skips this prompt entirely — handy for scripting/testing without an
    interactive terminal."""
    print(f"\n{total_available} total draws available")
    print("  1. Last 30 draws   (recent form only)")
    print("  2. Last 60 draws")
    print("  3. Last 90 draws   (recommended)")
    print("  4. Last 180 draws")
    print(f"  5. All {total_available} draws")
    print("  Or type any number (e.g. 45)")

    answer = input("How many draws to use? ").strip()
    if answer in DRAW_PRESETS:
        days = DRAW_PRESETS[answer]
    else:
        try:
            days = int(answer)
        except ValueError:
            days = 0  # fall back to "all" on unrecognized input, same as JS's isNaN(days) -> 0
    return days


def main():
    if len(sys.argv) < 2:
        print("Usage: python3 matka_final.py <file.html> [num_draws]")
        sys.exit(1)

    path = sys.argv[1]

    with open(path, "r", encoding="utf-8") as f:
        html = f.read()

    all_df = parse_html(html)

    if len(sys.argv) > 2:
        n_draws = int(sys.argv[2])          # explicit arg -> skip the prompt
    else:
        n_draws = prompt_for_draw_count(len(all_df))

    if n_draws <= 0 or n_draws > len(all_df):
        n_draws = len(all_df)               # 0 (or an out-of-range number) means "all"

    print(f"\nParsed {len(all_df)} total draws from {path}")
    data = all_df.tail(n_draws).reset_index(drop=True)
    print(f"Using last {len(data)} draws\n")

    # ── FIRST PASS: plain decay-only Anks. NOT what gets displayed as
    # "TOP ANK" — this is only the seed input to the Jodi/CP/panel
    # machinery below. The real "TOP ANK" comes from rebuild_panels_from_jodis().
    fp_open_anks = score_anks(data, "open").head(5)
    fp_close_anks = score_anks(data, "close").head(5)
    fp_open_ank_list = fp_open_anks["ank"].tolist()
    fp_close_ank_list = fp_close_anks["ank"].tolist()

    traditional_jodis = score_jodis(data, fp_open_anks, fp_close_anks)

    last_open = data["open"].iloc[-1]
    last_close = data["close"].iloc[-1]

    boost_set = build_cp_panel_boost(last_open, data, fp_open_ank_list) | \
                build_cp_panel_boost(last_close, data, fp_close_ank_list)

    # Boosted panels feed the Jodi cross-reference; a SEPARATE unboosted
    # version feeds the "PANEL (original)" display further down — same
    # split JS makes (scorePattis(..., boostSet) vs scorePattis(..., [])).
    open_pattis_boosted = score_pattis(data, fp_open_ank_list, "open", boost_set=boost_set).head(8)
    close_pattis_boosted = score_pattis(data, fp_close_ank_list, "close", boost_set=boost_set).head(8)

    panel_jodis = predict_jodis_from_panels(data, open_pattis_boosted, close_pattis_boosted,
                                             fp_open_anks, fp_close_anks)

    # ── Combine panel-derived Jodis with traditional Jodis (first pass) ──
    combined_rows = []
    seen = set()
    trad_lookup = dict(zip(traditional_jodis["jodi"], traditional_jodis["score"]))
    for _, pj in panel_jodis.iterrows():
        if pj["jodi"] in seen:
            continue
        seen.add(pj["jodi"])
        trad_score = trad_lookup.get(pj["jodi"], 0)
        combined_score = pj["score"] * 0.6 + trad_score * 0.4
        bonus = 10 if (pj["openMatch"] and pj["closeMatch"]) else 0
        combined_rows.append({"jodi": pj["jodi"], "score": combined_score + bonus,
                               "panelScore": pj["score"], "traditionalScore": trad_score,
                               "farak": pj["farak"], "berij": pj["berij"],
                               "validated": pj["openMatch"] and pj["closeMatch"]})
    for _, tj in traditional_jodis.head(15).iterrows():
        if tj["jodi"] in seen or len(combined_rows) >= 15:
            continue
        seen.add(tj["jodi"])
        oa, ca = int(tj["jodi"][0]), int(tj["jodi"][1])
        combined_rows.append({"jodi": tj["jodi"], "score": tj["score"] * 0.7,
                               "panelScore": 0, "traditionalScore": tj["score"],
                               "farak": abs(oa - ca), "berij": (oa + ca) % 10, "validated": False})

    combined_jodis = pd.DataFrame(combined_rows).sort_values("score", ascending=False).reset_index(drop=True)
    top10_jodis_fp = combined_jodis.head(10)

    # ── Full-coverage (all 10 Anks) original scoring feeds the REBUILD,
    # so every Ank gets a genuine Original component in the merge, not
    # an implicit zero (this normalization was itself a real bug fix
    # earlier in this project).
    all_anks = list(range(10))
    open_pattis_full = score_pattis(data, all_anks, "open", boost_set=boost_set)
    close_pattis_full = score_pattis(data, all_anks, "close", boost_set=boost_set)

    rebuilt = rebuild_panels_from_jodis(data, top10_jodis_fp, open_pattis_full, close_pattis_full)

    # THIS is what JS actually calls "TOP ANK".
    open_scores = rebuilt["openAnks"]
    close_scores = rebuilt["closeAnks"]
    open_scores = tier_anks(open_scores)
    close_scores = tier_anks(close_scores)
    open_tier_map = dict(zip(open_scores["ank"], open_scores["tier"]))
    close_tier_map = dict(zip(close_scores["ank"], close_scores["tier"]))

    print(f"TOP ANK  (top-2 per side are STRONG only if score > {ANK_STRONG_THRESHOLD}, else NORMAL)")
    print("Open:")
    for _, row in open_scores.head(5).iterrows():
        print(f"  Ank {int(row['ank'])}  score {row['score']:.1f}  [{row['tier']}]")
    print("Close:")
    for _, row in close_scores.head(5).iterrows():
        print(f"  Ank {int(row['ank'])}  score {row['score']:.1f}  [{row['tier']}]")

    # ── STEP 4/5: final Jodis from the REBUILT panels (second feedback pass) ──
    final_panel_jodis = predict_jodis_from_panels(data, rebuilt["openPattis"], rebuilt["closePattis"],
                                                   open_scores.head(5), close_scores.head(5))

    combined_lookup = dict(zip(combined_jodis["jodi"], combined_jodis["score"]))
    final_rows = []
    final_seen = set()
    for _, pj in final_panel_jodis.iterrows():
        if pj["jodi"] in final_seen:
            continue
        final_seen.add(pj["jodi"])
        trad_score = trad_lookup.get(pj["jodi"], 0)
        orig_score = combined_lookup.get(pj["jodi"], 0)
        combined_score = pj["score"] * 0.4 + orig_score * 0.3 + trad_score * 0.3
        bonus = 15 if (pj["openMatch"] and pj["closeMatch"]) else 0
        final_rows.append({"jodi": pj["jodi"], "score": combined_score + bonus,
                            "panelScore": pj["score"], "traditionalScore": trad_score,
                            "farak": pj["farak"], "berij": pj["berij"],
                            "validated": pj["openMatch"] and pj["closeMatch"]})
    for _, j in top10_jodis_fp.iterrows():
        if j["jodi"] in final_seen or len(final_rows) >= 10:
            continue
        final_seen.add(j["jodi"])
        row = j.to_dict()
        final_rows.append(row)

    jodi_scores = pd.DataFrame(final_rows).sort_values("score", ascending=False).head(10).reset_index(drop=True)
    jodi_scores = tier_jodis(jodi_scores, open_scores, close_scores)

    print("\nTOP 10 JODIS:")
    for _, row in jodi_scores.iterrows():
        status = "VALID" if row["validated"] else "PENDING"
        print(f"  Jodi {row['jodi']}  score={row['score']:.1f} "
              f"(panel={row['panelScore']:.1f}, trad={row['traditionalScore']:.1f})  "
              f"farak={row['farak']} berij={row['berij']}  {status}  [{row['tier']}]")

    # ── REBUILT PANELS (from Jodi feedback) ──────────────────────────────
    rebuilt_open_tiered = tier_pattis(rebuilt["openPattis"], open_tier_map)
    rebuilt_close_tiered = tier_pattis(rebuilt["closePattis"], close_tier_map)
    print("\nREBUILT PANELS (from Jodi feedback):")
    print("  Open:")
    for _, row in rebuilt_open_tiered.iterrows():
        print(f"    {row['patti']} (ank={int(row['ank'])}, score={row['score']:.1f})  [{row['tier']}]")
    print("  Close:")
    for _, row in rebuilt_close_tiered.iterrows():
        print(f"    {row['patti']} (ank={int(row['ank'])}, score={row['score']:.1f})  [{row['tier']}]")

    # ── PANEL (original) — UNBOOSTED, scoped to the FIRST-PASS top-5 Anks,
    # tiered against the REBUILT (real) Ank tiers ─────────────────────────
    open_pattis_plain = score_pattis(data, fp_open_ank_list, "open")
    close_pattis_plain = score_pattis(data, fp_close_ank_list, "close")

    # ── CP REPEATS (scoped to the FIRST-PASS top-5 Anks, same as JS) ────
    open_cp_repeats = find_cp_repeats(data, fp_open_ank_list, lookback=20)
    close_cp_repeats = find_cp_repeats(data, fp_close_ank_list, lookback=20)

    print("\nCP REPEATS  (highly repeated CPs in recent draws):")
    if not open_cp_repeats.empty:
        print("  Open CPs:")
        for _, row in open_cp_repeats.head(3).iterrows():
            print(f"    CP {row['cp']}  (freq={int(row['frequency'])}, score={row['score']:.1f})  [{cp_tier(row['score'])}]")
    if not close_cp_repeats.empty:
        print("  Close CPs:")
        for _, row in close_cp_repeats.head(3).iterrows():
            print(f"    CP {row['cp']}  (freq={int(row['frequency'])}, score={row['score']:.1f})  [{cp_tier(row['score'])}]")

    # Fold a CP-repeat bonus into the panel score (see module docstring
    # for the documented simplification vs. the fuller JS formula).
    def repeat_bonus_map(cp_repeats, target_anks):
        bonus = {}
        for _, row in cp_repeats.iterrows():
            for _, p in cp_to_pattis(row["cp"]).iterrows():
                if p["ank"] in target_anks:
                    key = canonical_patti(p["patti"])
                    bonus[key] = max(bonus.get(key, 0), row["score"])
        return bonus

    open_repeat_bonus = repeat_bonus_map(open_cp_repeats, set(fp_open_ank_list))
    close_repeat_bonus = repeat_bonus_map(close_cp_repeats, set(fp_close_ank_list))

    open_final = open_pattis_plain.copy()
    open_final["repeatScore"] = open_final["patti"].apply(lambda p: open_repeat_bonus.get(canonical_patti(p), 0))
    open_final["score"] = open_pattis_plain["score"] * 0.6 + open_final["repeatScore"] * 0.4
    open_final = tier_pattis(open_final.sort_values("score", ascending=False).reset_index(drop=True), open_tier_map)

    close_final = close_pattis_plain.copy()
    close_final["repeatScore"] = close_final["patti"].apply(lambda p: close_repeat_bonus.get(canonical_patti(p), 0))
    close_final["score"] = close_pattis_plain["score"] * 0.6 + close_final["repeatScore"] * 0.4
    close_final = tier_pattis(close_final.sort_values("score", ascending=False).reset_index(drop=True), close_tier_map)

    print("\nPANEL  Open (original):")
    for _, row in open_final.head(8).iterrows():
        print(f"  {row['patti']}  (ank={int(row['ank'])}, score={row['score']:.1f})  [{row['tier']}]")
    print("PANEL  Close (original):")
    for _, row in close_final.head(8).iterrows():
        print(f"  {row['patti']}  (ank={int(row['ank'])}, score={row['score']:.1f})  [{row['tier']}]")

    # ── CP + STRONG ANK MATCHES ──────────────────────────────────────────
    open_cp_matches = build_cp_ank_matches(open_cp_repeats, open_tier_map, open_final)
    close_cp_matches = build_cp_ank_matches(close_cp_repeats, close_tier_map, close_final)

    if not open_cp_matches.empty or not close_cp_matches.empty:
        print("\nCP + STRONG ANK MATCHES:")
        if not open_cp_matches.empty:
            print("  Open:")
            for _, row in open_cp_matches.iterrows():
                print(f"    {row['patti']} (ank={int(row['ank'])}, matched CP={row['matchedCP']}, score={row['score']:.2f})")
        if not close_cp_matches.empty:
            print("  Close:")
            for _, row in close_cp_matches.iterrows():
                print(f"    {row['patti']} (ank={int(row['ank'])}, matched CP={row['matchedCP']}, score={row['score']:.2f})")

    # ── CYCLE / BRIDGE ────────────────────────────────────────────────────
    bridges_open = build_bridges(last_open, data)
    bridges_close = build_bridges(last_close, data)
    cycle_tier_map = tier_cycle(bridges_open, bridges_close)

    if not bridges_open.empty or not bridges_close.empty:
        print("\nCYCLE  (bridge patti -> play cycle patti):")
        for _, row in pd.concat([bridges_open.head(3), bridges_close.head(3)]).iterrows():
            tier = cycle_tier_map.get(row["cyclePatti"], "NORMAL")
            print(f"  {row['bridge']} -> {row['cyclePatti']}  [{tier}]")

    bt = backtest_cycle_patti(data)
    print(f"\nCYCLE BACKTEST over {len(data)} draws:")
    print(f"  Tested {bt['tested']} bridge chains -> {bt['hits']} hits ({bt['hitRate']:.1f}% hit rate)")
    if bt["examples"]:
        print("  Recent confirmed chains:")
        for e in bt["examples"]:
            tier = cycle_tier_map.get(e["cp"], "NORMAL")
            print(f"    {e['src']} -> bridge {e['bridge']} -> cycle {e['cp']}  [{tier}]")

    # ── SANGAM / HALF SANGAM ──────────────────────────────────────────────
    sangam = build_sangam(open_final, close_final, open_scores, close_scores, jodi_scores)
    print("\nSANGAM RECOMMENDATIONS  (STRONG-tier only):")
    if "skip_message" in sangam:
        print(f"  {sangam['skip_message']}")
    else:
        print("  Full Sangam (Open-Close):")
        for i, row in sangam["full_sangam"].iterrows():
            print(f"    {i+1}. {row['combo']}  combined score={row['score']:.1f}  [Jodi: {row['jodiStatus']}]")

        if not sangam["half_sangam_patti_ank"].empty:
            print("  Half Sangam (Open Patti + Close Ank):")
            for i, row in sangam["half_sangam_patti_ank"].iterrows():
                print(f"    {i+1}. {row['combo']}  score={row['score']:.1f}  [Jodi: {row['jodiStatus']}]")

        if not sangam["half_sangam_ank_patti"].empty:
            print("  Half Sangam (Open Ank + Close Patti):")
            for i, row in sangam["half_sangam_ank_patti"].iterrows():
                print(f"    {i+1}. {row['combo']}  score={row['score']:.1f}  [Jodi: {row['jodiStatus']}]")


if __name__ == "__main__":
    main()