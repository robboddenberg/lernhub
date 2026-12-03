/* SM-2 Spaced Repetition, Streak-Logik & verlustfreier Backup-Merge fuer IHK Lern-Hub v2 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.LernHubSM2 = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const PROGRESS_SCHEMA_VERSION = 2;
  const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);
  const VALID_RATINGS = new Set(["again", "hard", "good", "easy"]);

  function round2(val) {
    return Math.round(val * 100) / 100;
  }

  function isValidIsoDate(str) {
    return typeof str === "string" && /^\d{4}-\d{2}-\d{2}$/.test(str);
  }

  function addDays(isoDate, days) {
    const parts = isoDate.split("-").map(Number);
    const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
    dt.setUTCDate(dt.getUTCDate() + Number(days || 0));
    return dt.toISOString().slice(0, 10);
  }

  function diffDays(fromIso, toIso) {
    const a = fromIso.split("-").map(Number);
    const b = toIso.split("-").map(Number);
    const msA = Date.UTC(a[0], a[1] - 1, a[2]);
    const msB = Date.UTC(b[0], b[1] - 1, b[2]);
    return Math.round((msB - msA) / 86400000);
  }

  function createEmptyProgress(nowUtcIso) {
    const ts = nowUtcIso || new Date().toISOString();
    return {
      schema_version: PROGRESS_SCHEMA_VERSION,
      revision: 1,
      updated_at: ts,
      last_study_date: "",
      streak_days: 0,
      focus_subject: "",
      cards: {},
      completed_haeppchen: [],
      exam_history: [],
    };
  }

  function defaultCard(todayIso, nowUtcIso) {
    return {
      ease_factor: 2.5,
      interval_days: 0,
      repetitions: 0,
      next_review_at: todayIso,
      last_result: "",
      total_reviews: 0,
      correct_count: 0,
      updated_at: nowUtcIso || new Date().toISOString(),
    };
  }

  /**
   * Berechnet den neuen SM-2-Kartenzustand nach Bewertung.
   * rating: "again" | "hard" | "good" | "easy"
   */
  function rateCard(card, rating, todayIso, nowUtcIso) {
    if (!VALID_RATINGS.has(rating)) {
      throw new Error("Ungueltiges SM-2 Rating: " + rating);
    }
    if (!isValidIsoDate(todayIso)) {
      throw new Error("Ungueltiges ISO-Datum: " + todayIso);
    }
    const ts = nowUtcIso || new Date().toISOString();
    const prev = card ? Object.assign(defaultCard(todayIso, ts), card) : defaultCard(todayIso, ts);

    let ef = Number(prev.ease_factor);
    if (!Number.isFinite(ef) || ef < 1.3) ef = 2.5;
    let rep = Math.max(0, Math.floor(Number(prev.repetitions) || 0));
    let interval = Math.max(0, Math.floor(Number(prev.interval_days) || 0));
    const totalReviews = Math.max(0, Math.floor(Number(prev.total_reviews) || 0)) + 1;
    let correctCount = Math.max(0, Math.floor(Number(prev.correct_count) || 0));
    let requeueInSession = false;

    if (rating === "again") {
      rep = 0;
      interval = 0;
      ef = Math.max(1.3, round2(ef - 0.2));
      requeueInSession = true;
    } else if (rating === "hard") {
      interval = rep === 0 ? 1 : Math.max(1, Math.round(interval * 1.2));
      rep = Math.max(1, rep);
      ef = Math.max(1.3, round2(ef - 0.15));
    } else if (rating === "good") {
      if (rep === 0) {
        interval = 1;
      } else if (rep === 1) {
        interval = 6;
      } else {
        interval = Math.max(1, Math.round(interval * ef));
      }
      rep += 1;
      correctCount += 1;
    } else if (rating === "easy") {
      if (rep === 0) {
        interval = 4;
      } else if (rep === 1) {
        interval = 8;
      } else {
        interval = Math.max(1, Math.round(interval * ef * 1.3));
      }
      rep += 1;
      ef = Math.min(3.0, round2(ef + 0.15));
      correctCount += 1;
    }

    return {
      ease_factor: ef,
      interval_days: interval,
      repetitions: rep,
      next_review_at: addDays(todayIso, interval),
      last_result: rating,
      total_reviews: totalReviews,
      correct_count: correctCount,
      updated_at: ts,
      requeue_in_session: requeueInSession,
    };
  }

  /**
   * Aktualisiert den Lern-Streak fuer das heutige Datum (YYYY-MM-DD).
   */
  function updateStreak(state, todayIso) {
    if (!isValidIsoDate(todayIso)) {
      throw new Error("Ungueltiges ISO-Datum fuer Streak: " + todayIso);
    }
    const next = Object.assign({}, state);
    const last = next.last_study_date || "";
    const curStreak = Math.max(0, Math.floor(Number(next.streak_days) || 0));

    if (last === todayIso) {
      next.streak_days = Math.max(1, curStreak);
    } else if (isValidIsoDate(last) && diffDays(last, todayIso) === 1) {
      next.streak_days = curStreak + 1;
    } else {
      next.streak_days = 1;
    }
    next.last_study_date = todayIso;
    return next;
  }

  /**
   * Prueft ein importiertes Progress-JSON strikt auf Schema v2 und schuetzt vor Prototype Pollution.
   */
  function validateProgressPayload(raw) {
    const errors = [];
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      return { valid: false, errors: ["Backup muss ein JSON-Objekt sein."] };
    }
    if (raw.schema_version !== PROGRESS_SCHEMA_VERSION) {
      errors.push("schema_version muss 2 sein.");
    }
    if (raw.cards !== undefined && (typeof raw.cards !== "object" || raw.cards === null || Array.isArray(raw.cards))) {
      errors.push("cards muss ein Objekt sein.");
    } else if (raw.cards) {
      for (const key of Object.keys(raw.cards)) {
        if (FORBIDDEN_KEYS.has(key)) {
          errors.push("Unzulaessiger Schluessel in cards: " + key);
          continue;
        }
        const c = raw.cards[key];
        if (!c || typeof c !== "object" || Array.isArray(c)) {
          errors.push("Ungueltiger Karteneintrag fuer " + key);
          continue;
        }
        if (typeof c.total_reviews !== "number" || !Number.isFinite(c.total_reviews) || c.total_reviews < 0) {
          errors.push("total_reviews ungueltig fuer " + key);
        }
        if (c.next_review_at && !isValidIsoDate(c.next_review_at)) {
          errors.push("next_review_at ungueltig fuer " + key);
        }
      }
    }
    if (raw.completed_haeppchen !== undefined && !Array.isArray(raw.completed_haeppchen)) {
      errors.push("completed_haeppchen muss eine Liste sein.");
    }
    if (raw.exam_history !== undefined && !Array.isArray(raw.exam_history)) {
      errors.push("exam_history muss eine Liste sein.");
    }
    if (raw.last_study_date && !isValidIsoDate(raw.last_study_date)) {
      errors.push("last_study_date muss YYYY-MM-DD sein.");
    }
    return { valid: errors.length === 0, errors: errors };
  }

  function _sanitizeCard(c) {
    return {
      ease_factor: Number.isFinite(Number(c.ease_factor)) ? round2(Math.min(3.0, Math.max(1.3, Number(c.ease_factor)))) : 2.5,
      interval_days: Math.max(0, Math.floor(Number(c.interval_days) || 0)),
      repetitions: Math.max(0, Math.floor(Number(c.repetitions) || 0)),
      next_review_at: isValidIsoDate(c.next_review_at) ? c.next_review_at : "",
      last_result: VALID_RATINGS.has(c.last_result) ? c.last_result : "",
      total_reviews: Math.max(0, Math.floor(Number(c.total_reviews) || 0)),
      correct_count: Math.max(0, Math.floor(Number(c.correct_count) || 0)),
      updated_at: typeof c.updated_at === "string" ? c.updated_at : "",
    };
  }

  /**
   * Deterministischer, verlustfreier Merge fuer alle 5 State-Bereiche.
   */
  function mergeProgress(localState, importedState) {
    const validation = validateProgressPayload(importedState);
    if (!validation.valid) {
      throw new Error("Ungueltiges Backup-Format: " + validation.errors.join("; "));
    }
    const loc = localState && typeof localState === "object" ? localState : createEmptyProgress();
    const imp = importedState;

    // 1. cards: hoeheres total_reviews gewinnt, bei Gleichstand neueres updated_at
    const mergedCards = Object.create(null);
    const localCards = loc.cards || {};
    const impCards = imp.cards || {};
    const allCardIds = new Set([...Object.keys(localCards), ...Object.keys(impCards)]);
    for (const qid of allCardIds) {
      if (FORBIDDEN_KEYS.has(qid)) continue;
      const a = localCards[qid];
      const b = impCards[qid];
      if (a && !b) {
        mergedCards[qid] = _sanitizeCard(a);
      } else if (!a && b) {
        mergedCards[qid] = _sanitizeCard(b);
      } else {
        const revA = Number(a.total_reviews) || 0;
        const revB = Number(b.total_reviews) || 0;
        if (revB > revA) {
          mergedCards[qid] = _sanitizeCard(b);
        } else if (revA > revB) {
          mergedCards[qid] = _sanitizeCard(a);
        } else {
          const tsA = String(a.updated_at || "");
          const tsB = String(b.updated_at || "");
          mergedCards[qid] = tsB >= tsA ? _sanitizeCard(b) : _sanitizeCard(a);
        }
      }
    }

    // 2. completed_haeppchen: sortierte Vereinigungsmenge
    const haeppchenSet = new Set([
      ...(Array.isArray(loc.completed_haeppchen) ? loc.completed_haeppchen : []),
      ...(Array.isArray(imp.completed_haeppchen) ? imp.completed_haeppchen : []),
    ].map(String).filter(Boolean));
    const mergedHaeppchen = Array.from(haeppchenSet).sort();

    // 3. exam_history: Union nach exam_id, absteigend nach finished_at, max 100
    const examMap = new Map();
    for (const item of [...(loc.exam_history || []), ...(imp.exam_history || [])]) {
      if (!item || typeof item !== "object" || !item.exam_id) continue;
      const eid = String(item.exam_id);
      const prev = examMap.get(eid);
      if (!prev || String(item.finished_at || "") >= String(prev.finished_at || "")) {
        examMap.set(eid, {
          exam_id: eid,
          subject_code: String(item.subject_code || ""),
          score_pct: Number(item.score_pct) || 0,
          grade: String(item.grade || ""),
          correct: Number(item.correct) || 0,
          total: Number(item.total) || 0,
          finished_at: String(item.finished_at || ""),
        });
      }
    }
    const mergedExams = Array.from(examMap.values())
      .sort((a, b) => String(b.finished_at).localeCompare(String(a.finished_at)))
      .slice(0, 100);

    // 4. streak_days / last_study_date
    const dLoc = String(loc.last_study_date || "");
    const dImp = String(imp.last_study_date || "");
    let mergedLastDate = dLoc;
    let mergedStreak = Math.max(0, Math.floor(Number(loc.streak_days) || 0));
    if (dImp > dLoc) {
      mergedLastDate = dImp;
      mergedStreak = Math.max(0, Math.floor(Number(imp.streak_days) || 0));
    } else if (dImp === dLoc) {
      mergedStreak = Math.max(mergedStreak, Math.max(0, Math.floor(Number(imp.streak_days) || 0)));
    }

    // 5. focus_subject & revision
    const uLoc = String(loc.updated_at || "");
    const uImp = String(imp.updated_at || "");
    const mergedFocus = uImp > uLoc ? String(imp.focus_subject || loc.focus_subject || "") : String(loc.focus_subject || imp.focus_subject || "");
    const mergedRevision = Math.max(Number(loc.revision) || 1, Number(imp.revision) || 1) + 1;

    return {
      schema_version: PROGRESS_SCHEMA_VERSION,
      revision: mergedRevision,
      updated_at: new Date().toISOString(),
      last_study_date: mergedLastDate,
      streak_days: mergedStreak,
      focus_subject: mergedFocus,
      cards: Object.assign({}, mergedCards),
      completed_haeppchen: mergedHaeppchen,
      exam_history: mergedExams,
    };
  }

  return {
    PROGRESS_SCHEMA_VERSION,
    addDays,
    createEmptyProgress,
    rateCard,
    updateStreak,
    validateProgressPayload,
    mergeProgress,
  };
});
