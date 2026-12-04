/* SM-2 Spaced Repetition, Langzeit-Wissenspool-Pins, Tagesziel & verlustfreier Backup-Merge fuer IHK Lern-Hub v2.1 */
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
  const VALID_TOPIC_STATUSES = new Set(["open", "unsure", "mastered"]);
  const TOPIC_STATUS_RANK = { open: 1, unsure: 2, mastered: 3 };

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
      daily_goal: 20,
      daily_reviews: {},
      focus_subject: "",
      cards: {},
      completed_haeppchen: [],
      pinned_topics: [],
      unpinned_topics: [],
      pinned_questions: [],
      topic_status: {},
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
   * Liefert exakte naechste SM-2-Intervall-Vorschau fuer alle 4 Bewertungsstufen.
   */
  function previewIntervals(card, todayIso) {
    if (!isValidIsoDate(todayIso)) {
      throw new Error("Ungueltiges ISO-Datum fuer Vorschau: " + todayIso);
    }
    const formatDays = (days) => {
      const d = Math.max(0, Math.floor(Number(days) || 0));
      if (d <= 0) return "in 3 Karten";
      if (d === 1) return "1 Tag";
      if (d < 30) return d + " Tage";
      const months = Math.round(d / 30);
      return months <= 1 ? "1 Monat" : months + " Monate";
    };
    const out = {};
    for (const r of ["again", "hard", "good", "easy"]) {
      const next = rateCard(card, r, todayIso, "1970-01-01T00:00:00Z");
      out[r] = r === "again" ? "in 3 Karten" : formatDays(next.interval_days);
    }
    return out;
  }

  /**
   * Gibt den persistenten Lernstatus eines Themas zurueck ("open" | "unsure" | "mastered").
   */
  function getTopicStatus(state, topicId) {
    const tid = String(topicId || "").trim();
    if (!tid || FORBIDDEN_KEYS.has(tid)) return "open";
    const map = state && state.topic_status && typeof state.topic_status === "object" ? state.topic_status : null;
    if (map && Object.prototype.hasOwnProperty.call(map, tid) && VALID_TOPIC_STATUSES.has(map[tid])) {
      return map[tid];
    }
    const completed = Array.isArray(state && state.completed_haeppchen) ? state.completed_haeppchen : [];
    return completed.includes(tid) ? "mastered" : "open";
  }

  /**
   * Setzt den Lernstatus eines Themas ("open" | "unsure" | "mastered") konsistent mit completed_haeppchen.
   */
  function setTopicStatus(state, topicId, status) {
    const tid = String(topicId || "").trim();
    if (!tid || FORBIDDEN_KEYS.has(tid)) return state;
    if (!VALID_TOPIC_STATUSES.has(status)) {
      throw new Error("Ungueltiger Themen-Status: " + status);
    }
    const prevMap = (state && state.topic_status && typeof state.topic_status === "object") ? state.topic_status : {};
    const nextMap = {};
    for (const k of Object.keys(prevMap)) {
      if (!FORBIDDEN_KEYS.has(k) && VALID_TOPIC_STATUSES.has(prevMap[k])) {
        nextMap[k] = prevMap[k];
      }
    }
    nextMap[tid] = status;

    const doneSet = new Set(Array.isArray(state && state.completed_haeppchen) ? state.completed_haeppchen.map(String) : []);
    if (status === "mastered") doneSet.add(tid);
    else doneSet.delete(tid);

    return Object.assign({}, state, {
      topic_status: nextMap,
      completed_haeppchen: Array.from(doneSet).sort(),
    });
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
   * Zaehlt eine abgeschlossene Lerneinheit fuer das Tagesziel hoch (haelt max. 30 Tage).
   */
  function recordDailyReview(state, todayIso) {
    if (!isValidIsoDate(todayIso)) {
      throw new Error("Ungueltiges ISO-Datum fuer Tagesziel: " + todayIso);
    }
    const prevMap = (state && state.daily_reviews && typeof state.daily_reviews === "object")
      ? state.daily_reviews
      : {};
    const nextMap = Object.create(null);
    for (const k of Object.keys(prevMap)) {
      if (isValidIsoDate(k) && !FORBIDDEN_KEYS.has(k)) {
        const val = Math.max(0, Math.floor(Number(prevMap[k]) || 0));
        if (val > 0) nextMap[k] = val;
      }
    }
    nextMap[todayIso] = (nextMap[todayIso] || 0) + 1;
    const sortedDates = Object.keys(nextMap).sort().slice(-30);
    const trimmed = {};
    for (const d of sortedDates) {
      trimmed[d] = nextMap[d];
    }
    return Object.assign({}, state, { daily_reviews: trimmed });
  }

  /**
   * Prueft, ob ein Thema im persoenlichen IHK-Langzeit-Wissenspool enthalten ist.
   */
  function isTopicInLongtermPool(state, topicId, defaultIsLongterm) {
    const tid = String(topicId || "");
    if (!tid) return Boolean(defaultIsLongterm);
    const pinned = Array.isArray(state && state.pinned_topics) ? state.pinned_topics : [];
    const unpinned = Array.isArray(state && state.unpinned_topics) ? state.unpinned_topics : [];
    if (pinned.includes(tid)) return true;
    if (unpinned.includes(tid)) return false;
    return Boolean(defaultIsLongterm);
  }

  /**
   * Schaltet ein Thema manuell in den oder aus dem Langzeit-Wissenspool.
   */
  function toggleTopicInPool(state, topicId, defaultIsLongterm) {
    const tid = String(topicId || "");
    if (!tid) return state;
    const pinned = new Set(Array.isArray(state.pinned_topics) ? state.pinned_topics.map(String) : []);
    const unpinned = new Set(Array.isArray(state.unpinned_topics) ? state.unpinned_topics.map(String) : []);
    const currentlyIn = isTopicInLongtermPool(state, tid, defaultIsLongterm);

    if (currentlyIn) {
      pinned.delete(tid);
      if (defaultIsLongterm) unpinned.add(tid);
      else unpinned.delete(tid);
    } else {
      unpinned.delete(tid);
      if (!defaultIsLongterm) pinned.add(tid);
      else pinned.delete(tid);
    }

    return Object.assign({}, state, {
      pinned_topics: Array.from(pinned).sort(),
      unpinned_topics: Array.from(unpinned).sort(),
    });
  }

  /**
   * Schaltet eine einzelne Frage als persoenlichen Pruefungsschwerpunkt an/aus.
   */
  function togglePinnedQuestion(state, questionId) {
    const qid = String(questionId || "");
    if (!qid) return state;
    const pinned = new Set(Array.isArray(state.pinned_questions) ? state.pinned_questions.map(String) : []);
    if (pinned.has(qid)) pinned.delete(qid);
    else pinned.add(qid);
    return Object.assign({}, state, {
      pinned_questions: Array.from(pinned).sort(),
    });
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
    for (const arrField of ["completed_haeppchen", "pinned_topics", "unpinned_topics", "pinned_questions", "exam_history"]) {
      if (raw[arrField] !== undefined && !Array.isArray(raw[arrField])) {
        errors.push(arrField + " muss eine Liste sein.");
      }
    }
    if (raw.daily_reviews !== undefined) {
      if (typeof raw.daily_reviews !== "object" || raw.daily_reviews === null || Array.isArray(raw.daily_reviews)) {
        errors.push("daily_reviews muss ein Objekt sein.");
      } else {
        for (const k of Object.keys(raw.daily_reviews)) {
          if (FORBIDDEN_KEYS.has(k) || !isValidIsoDate(k)) {
            errors.push("Ungueltiger Datumsschluessel in daily_reviews: " + k);
          } else {
            const v = raw.daily_reviews[k];
            if (typeof v !== "number" || !Number.isFinite(v) || v < 0) {
              errors.push("Ungueltiger Wert in daily_reviews fuer " + k);
            }
          }
        }
      }
    }
    if (raw.last_study_date && !isValidIsoDate(raw.last_study_date)) {
      errors.push("last_study_date muss YYYY-MM-DD sein.");
    }
    if (raw.topic_status !== undefined) {
      if (typeof raw.topic_status !== "object" || raw.topic_status === null || Array.isArray(raw.topic_status)) {
        errors.push("topic_status muss ein Objekt sein.");
      } else {
        for (const tid of Object.keys(raw.topic_status)) {
          if (FORBIDDEN_KEYS.has(tid)) {
            errors.push("Unzulaessiger Schluessel in topic_status: " + tid);
          } else if (!VALID_TOPIC_STATUSES.has(raw.topic_status[tid])) {
            errors.push("Ungueltiger Statuswert in topic_status fuer " + tid);
          }
        }
      }
    }
    return { valid: errors.length === 0, errors: errors };
  }

  function _sanitizeCard(c) {
    const rev = Number(c.total_reviews);
    const corr = Number(c.correct_count);
    const inter = Number(c.interval_days);
    const reps = Number(c.repetitions);
    return {
      ease_factor: Number.isFinite(Number(c.ease_factor)) ? round2(Math.min(3.0, Math.max(1.3, Number(c.ease_factor)))) : 2.5,
      interval_days: Number.isFinite(inter) ? Math.max(0, Math.floor(inter)) : 0,
      repetitions: Number.isFinite(reps) ? Math.max(0, Math.floor(reps)) : 0,
      next_review_at: isValidIsoDate(c.next_review_at) ? c.next_review_at : "",
      last_result: VALID_RATINGS.has(c.last_result) ? c.last_result : "",
      total_reviews: Number.isFinite(rev) ? Math.max(0, Math.floor(rev)) : 0,
      correct_count: Number.isFinite(corr) ? Math.max(0, Math.floor(corr)) : 0,
      updated_at: typeof c.updated_at === "string" ? c.updated_at : "",
    };
  }

  function _cleanStringArray(arr) {
    if (!Array.isArray(arr)) return [];
    return Array.from(new Set(arr.map((x) => String(x || "").trim()).filter(Boolean))).sort();
  }

  /**
   * Bereinigt einen geladenen Progress-State (Defense-in-Depth auch fuer localStorage).
   */
  function sanitizeProgressState(raw) {
    const check = validateProgressPayload(raw);
    if (!check.valid) return createEmptyProgress();
    return mergeProgress(createEmptyProgress("1970-01-01T00:00:00Z"), raw);
  }

  /**
   * Deterministischer, verlustfreier Merge fuer alle State-Bereiche (inkl. Wissenspool-Pins & Tagesziel).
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

    // 2. Listen (Haeppchen & Wissenspool-Pins): sortierte Vereinigungsmengen
    const mergedHaeppchen = _cleanStringArray([...(loc.completed_haeppchen || []), ...(imp.completed_haeppchen || [])]);
    const mergedPinnedTopics = _cleanStringArray([...(loc.pinned_topics || []), ...(imp.pinned_topics || [])]);
    const mergedPinnedQuestions = _cleanStringArray([...(loc.pinned_questions || []), ...(imp.pinned_questions || [])]);
    // unpinned_topics: nur beibehalten, wenn nicht gleichzeitig gepinnt
    const pinnedSet = new Set(mergedPinnedTopics);
    const mergedUnpinnedTopics = _cleanStringArray([...(loc.unpinned_topics || []), ...(imp.unpinned_topics || [])])
      .filter((t) => !pinnedSet.has(t));

    // 3. exam_history: Union nach exam_id, absteigend nach finished_at, max 100
    const examMap = new Map();
    for (const item of [...(loc.exam_history || []), ...(imp.exam_history || [])]) {
      if (!item || typeof item !== "object" || !item.exam_id) continue;
      const eid = String(item.exam_id);
      const prev = examMap.get(eid);
      if (!prev || String(item.finished_at || "") >= String(prev.finished_at || "")) {
        const pct = Number(item.score_pct);
        const corr = Number(item.correct);
        const tot = Number(item.total);
        examMap.set(eid, {
          exam_id: eid,
          subject_code: String(item.subject_code || ""),
          score_pct: Number.isFinite(pct) ? pct : 0,
          grade: String(item.grade || ""),
          correct: Number.isFinite(corr) ? corr : 0,
          total: Number.isFinite(tot) ? tot : 0,
          finished_at: String(item.finished_at || ""),
        });
      }
    }
    const mergedExams = Array.from(examMap.values())
      .sort((a, b) => String(b.finished_at).localeCompare(String(a.finished_at)))
      .slice(0, 100);

    // 4. daily_reviews: pro Datum max(local, imported), max 30 Tage
    const dailyMap = Object.create(null);
    for (const src of [loc.daily_reviews || {}, imp.daily_reviews || {}]) {
      for (const d of Object.keys(src)) {
        if (!isValidIsoDate(d) || FORBIDDEN_KEYS.has(d)) continue;
        const n = Number(src[d]);
        if (!Number.isFinite(n) || n <= 0) continue;
        dailyMap[d] = Math.max(dailyMap[d] || 0, Math.floor(n));
      }
    }
    const mergedDaily = {};
    for (const d of Object.keys(dailyMap).sort().slice(-30)) {
      mergedDaily[d] = dailyMap[d];
    }

    // 5. streak_days / last_study_date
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

    // 6. topic_status: deterministischer Merge (hoeherer Beherrschungsgrad gewinnt) + Abgleich mit completed_haeppchen
    const mergedTopicStatus = {};
    for (const src of [loc.topic_status || {}, imp.topic_status || {}]) {
      for (const tid of Object.keys(src)) {
        if (FORBIDDEN_KEYS.has(tid)) continue;
        const val = src[tid];
        if (!VALID_TOPIC_STATUSES.has(val)) continue;
        const prev = mergedTopicStatus[tid];
        if (!prev || TOPIC_STATUS_RANK[val] >= TOPIC_STATUS_RANK[prev]) {
          mergedTopicStatus[tid] = val;
        }
      }
    }
    for (const tid of mergedHaeppchen) {
      if (!Object.prototype.hasOwnProperty.call(mergedTopicStatus, tid)) {
        mergedTopicStatus[tid] = "mastered";
      }
    }

    // 7. focus_subject, daily_goal & revision
    const uLoc = String(loc.updated_at || "");
    const uImp = String(imp.updated_at || "");
    const impNewer = uImp > uLoc;
    const mergedFocus = impNewer
      ? String(imp.focus_subject || loc.focus_subject || "")
      : String(loc.focus_subject || imp.focus_subject || "");
    const rawGoal = Number(impNewer ? (imp.daily_goal || loc.daily_goal || 20) : (loc.daily_goal || imp.daily_goal || 20));
    const mergedGoal = Number.isFinite(rawGoal) ? Math.min(100, Math.max(5, Math.floor(rawGoal))) : 20;
    const mergedRevision = Math.max(Number(loc.revision) || 1, Number(imp.revision) || 1) + 1;

    return {
      schema_version: PROGRESS_SCHEMA_VERSION,
      revision: mergedRevision,
      updated_at: new Date().toISOString(),
      last_study_date: mergedLastDate,
      streak_days: mergedStreak,
      daily_goal: mergedGoal,
      daily_reviews: mergedDaily,
      focus_subject: mergedFocus,
      cards: Object.assign({}, mergedCards),
      completed_haeppchen: mergedHaeppchen,
      pinned_topics: mergedPinnedTopics,
      unpinned_topics: mergedUnpinnedTopics,
      pinned_questions: mergedPinnedQuestions,
      topic_status: mergedTopicStatus,
      exam_history: mergedExams,
    };
  }

  return {
    PROGRESS_SCHEMA_VERSION,
    addDays,
    createEmptyProgress,
    rateCard,
    previewIntervals,
    getTopicStatus,
    setTopicStatus,
    updateStreak,
    recordDailyReview,
    isTopicInLongtermPool,
    toggleTopicInPool,
    togglePinnedQuestion,
    validateProgressPayload,
    sanitizeProgressState,
    mergeProgress,
  };
});
