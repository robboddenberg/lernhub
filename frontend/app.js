/* IHK Lern-Hub v2.1: Offline-First PWA Controller (Langzeit-Wissenspool, SM-2, Quiz, Haeppchen, Formeln, Pruefung & Audio) */
(function () {
  "use strict";

  const STORAGE_KEY = "lernhub_v2_progress";
  const PREFS_KEY = "lernhub_v2_prefs";
  const SM2 = window.LernHubSM2;

  const BOOKMARK_SVG =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M5 4.5A1.5 1.5 0 0 1 6.5 3h11A1.5 1.5 0 0 1 19 4.5V21l-7-4-7 4V4.5Z"/>' +
    "</svg>";

  const state = {
    bundle: null,
    progress: null,
    prefs: { theme: "light", focusMode: false },
    activeTab: "heute",
    selectedSubjectCode: "",
    // Lernbereich: "block" (aktueller Block im Fach) | "subject" (alle Bloecke im Fach) | "longterm" (IHK-Pruefungspool AP1/AP2 + Gepinnt)
    studyScope: "block",
    // Herkunfts-Filter fuer Faecher & Gesamt-Pools: "all" | "schule" | "betrieb"
    originFilter: "all",
    // Karten-Session
    cardStatusFilter: "all", // "all" | "open" | "unsure" | "mastered"
    isSprintActive: false,
    cardQueue: [],
    cardIndex: 0,
    cardFlipped: false,
    recallDraft: "",
    recallCheckResult: null,
    // Quiz-Session
    quizMode: "scope", // "scope" | "longterm" | "weak" | "ap1"
    quizQueue: [],
    quizIndex: 0,
    quizShuffled: null,
    quizSelected: new Set(),
    quizSubmitted: false,
    quizScore: { correct: 0, total: 0 },
    // Wissenspool & Haeppchen
    poolView: "haeppchen", // "haeppchen" | "formulas"
    poolAllSubjects: false,
    poolStatusFilter: "all", // "all" | "open" | "unsure" | "mastered"
    poolFilterLongtermOnly: false,
    poolSearch: "",
    haeppchenIndex: 0,
    haeppchenRevealed: false,
    // Pruefung, Praxis-Trainer & Audio
    pruefungView: "exam", // "exam" | "trainer" | "audio"
    trainerDomain: "et", // "et" | "it" | "resistor"
    trainerTask: null,
    trainerUserAnswer: "",
    trainerSubmitted: false,
    trainerIsCorrect: false,
    trainerFeedback: "",
    trainerStats: { streak: 0, solved: 0, correct: 0 },
    examSource: "subject", // "subject" | "longterm" | "all"
    examCount: 10,
    exam: null,
    examTimerId: null,
    audioPlaying: false,
    audioIndex: 0,
  };

  const VALID_TABS = new Set(["heute", "karten", "quiz", "haeppchen", "pruefung"]);

  function todayIso() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function shuffleArray(arr) {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = copy[i];
      copy[i] = copy[j];
      copy[j] = tmp;
    }
    return copy;
  }

  function showToast(msg) {
    const el = document.getElementById("toast");
    if (!el) return;
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(showToast._tid);
    showToast._tid = setTimeout(() => {
      el.hidden = true;
    }, 2600);
  }

  function loadPrefs() {
    try {
      const raw = JSON.parse(localStorage.getItem(PREFS_KEY) || "{}");
      state.prefs.theme = raw.theme === "dark" ? "dark" : "light";
      state.prefs.focusMode = Boolean(raw.focusMode);
    } catch (_) {
      state.prefs = { theme: "light", focusMode: false };
    }
    applyPrefs();
  }

  function savePrefs() {
    localStorage.setItem(PREFS_KEY, JSON.stringify(state.prefs));
    applyPrefs();
  }

  function applyPrefs() {
    document.documentElement.setAttribute("data-theme", state.prefs.theme);
    document.body.classList.toggle("focus-mode", state.prefs.focusMode);
    const focusBtn = document.getElementById("focusToggleBtn");
    if (focusBtn) {
      focusBtn.setAttribute("aria-pressed", String(state.prefs.focusMode));
    }
  }

  function loadProgress() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
      if (raw && SM2.validateProgressPayload(raw).valid) {
        state.progress = SM2.sanitizeProgressState(raw);
        return;
      }
    } catch (_) {
      // fallback below
    }
    state.progress = SM2.createEmptyProgress();
  }

  function saveProgress() {
    state.progress.updated_at = new Date().toISOString();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state.progress));
  }

  function getSubjects() {
    return (state.bundle && state.bundle.subjects) || [];
  }

  function getActiveSubject() {
    const subs = getSubjects();
    if (!subs.length) return null;
    const code = state.selectedSubjectCode || state.progress.focus_subject || subs[0].subject_code;
    return subs.find((s) => s.subject_code === code) || subs[0];
  }

  function getOrigin(item) {
    if (!item) return "schule";
    if (item.origin === "gemini") return "gemini";
    return item.origin === "betrieb" ? "betrieb" : "schule";
  }

  function renderOriginBadge(item) {
    const o = getOrigin(item);
    if (o === "gemini") return '<span class="badge badge-gemini">Gemini</span>';
    if (o === "betrieb") return '<span class="badge badge-betrieb">Betrieb</span>';
    return '<span class="badge badge-schule">Schule</span>';
  }

  function matchesOriginFilter(item) {
    if (state.originFilter === "all") return true;
    if (state.originFilter === "gemini" && item && Array.isArray(item.questions)) {
      return Number(item.gemini_questions_count) > 0 || Number(item.gemini_topics_count) > 0;
    }
    return getOrigin(item) === state.originFilter;
  }

  function setOriginFilter(origin) {
    state.originFilter = origin || "all";
    initCardSession();
    initQuizSession();
    state.haeppchenIndex = 0;
    state.haeppchenRevealed = false;
    renderAll();
  }

  function getTopicStatus(topicId) {
    return SM2.getTopicStatus(state.progress, topicId);
  }

  function handleSetTopicStatus(topicId, status) {
    if (!topicId) return;
    state.progress = SM2.setTopicStatus(state.progress, topicId, status);
    if (status === "mastered") {
      state.progress = SM2.updateStreak(state.progress, todayIso());
      state.progress = SM2.recordDailyReview(state.progress, todayIso());
    }
    saveProgress();
    const labelMap = { open: "Noch offen", unsure: "Unsicher", mastered: "Sitzt" };
    showToast(`Status gesetzt: ${labelMap[status] || status}`);
    renderAll();
  }

  function renderStatusFilterBar(activeValue, dataAttr) {
    const items = [
      ["all", "Alle Status"],
      ["open", "Noch offen"],
      ["unsure", "Unsicher"],
      ["mastered", "Sitzt"],
    ];
    return `
      <div class="origin-filter-bar" role="group" aria-label="Lernstatus filtern">
        ${items
          .map(
            ([val, lbl]) =>
              `<button type="button" class="chip ${activeValue === val ? "is-active" : ""}" ${dataAttr}="${val}">${lbl}</button>`
          )
          .join("")}
      </div>
    `;
  }

  function formatStatusLabel(status) {
    if (status === "mastered") return "Sitzt";
    if (status === "unsure") return "Unsicher";
    return "Noch offen";
  }

  function matchesTopicStatusFilter(topicId, filterVal) {
    if (!filterVal || filterVal === "all") return true;
    return getTopicStatus(topicId) === filterVal;
  }

  function evaluateActiveRecall(draft, question) {
    const raw = String(draft || "").trim();
    if (!raw) return null;
    const finalAns = String(question.final_answer || "").trim();
    const reference = `${question.flashcard_back || ""} ${finalAns}`.trim();
    const norm = (s) =>
      String(s || "")
        .toLowerCase()
        .replace(/(\d),(\d)/g, "$1.$2")
        .replace(/[^a-z0-9.\s]/g, " ")
        .replace(/\s+/g, " ")
        .trim();

    const userNorm = norm(raw);
    const finalNorm = norm(finalAns || reference);
    const refNorm = norm(reference);

    const finalNums = Array.from(new Set(finalNorm.match(/\b\d+(?:\.\d+)?\b/g) || []));
    const refNums = finalNums.length ? finalNums : Array.from(new Set(refNorm.match(/\b\d+(?:\.\d+)?\b/g) || []));

    if (question.question_type === "calculation" && refNums.length) {
      const matchedNums = refNums.filter((n) => userNorm.includes(n));
      const scorePct = Math.round((matchedNums.length / refNums.length) * 100);
      return {
        scorePct: scorePct,
        matched: matchedNums,
        total: refNums.length,
        mode: "numbers",
      };
    }

    const stopWords = new Set([
      "oder", "und", "eine", "einen", "einem", "einer", "fuer", "nach", "sind", "wird",
      "werden", "nicht", "keine", "durch", "beim", "ueber", "unter", "zwischen", "immer",
      "nur", "auch", "dass", "weil", "wenn", "mehr", "weniger", "alle", "jeder", "beide",
    ]);
    const refWords = Array.from(
      new Set(
        refNorm
          .split(" ")
          .filter((w) => w.length >= 4 && !/^\d/.test(w) && !stopWords.has(w))
      )
    );
    const keyTokens = refNums.length ? [...refNums.slice(0, 4), ...refWords.slice(0, 5)] : refWords.slice(0, 8);
    if (!keyTokens.length) {
      const ok = userNorm.length >= 3 && refNorm.includes(userNorm);
      return { scorePct: ok ? 100 : 0, matched: [], total: 1, mode: "terms" };
    }
    const matched = keyTokens.filter((tok) => userNorm.includes(tok));
    const scorePct = Math.round((matched.length / keyTokens.length) * 100);
    return {
      scorePct: scorePct,
      matched: matched,
      total: keyTokens.length,
      mode: "terms",
    };
  }

  function parseHashRoute() {
    const raw = String(window.location.hash || "").replace(/^#\/?/, "").trim();
    if (!raw) return { tab: "heute", subject: "" };
    const parts = raw.split("/").filter(Boolean);
    const tab = VALID_TABS.has(parts[0]) ? parts[0] : "heute";
    const subject = parts[1] ? decodeURIComponent(parts[1]) : "";
    return { tab, subject };
  }

  function syncUrlHash(tabName, subjectCode) {
    if (!VALID_TABS.has(tabName)) return;
    const nextHash = subjectCode
      ? `#${tabName}/${encodeURIComponent(subjectCode)}`
      : `#${tabName}`;
    if (window.location.hash !== nextHash) {
      history.replaceState(null, "", nextHash);
    }
  }

  function renderOriginFilterBar(counts) {
    const allLbl = counts && typeof counts.all === "number" ? `Alle (${counts.all})` : "Alle";
    const schuleLbl = counts && typeof counts.schule === "number" ? `Schule (${counts.schule})` : "Schule";
    const betriebLbl = counts && typeof counts.betrieb === "number" ? `Betrieb (${counts.betrieb})` : "Betrieb";
    const geminiLbl = counts && typeof counts.gemini === "number" ? `Gemini (${counts.gemini})` : "Gemini";
    return `
      <div class="origin-filter-bar" role="group" aria-label="Herkunft filtern (Schule, Betrieb oder Gemini)">
        <button type="button" class="chip ${state.originFilter === "all" ? "is-active" : ""}" data-origin-filter="all">${escapeHtml(allLbl)}</button>
        <button type="button" class="chip ${state.originFilter === "schule" ? "is-active" : ""}" data-origin-filter="schule">${escapeHtml(schuleLbl)}</button>
        <button type="button" class="chip chip-betrieb ${state.originFilter === "betrieb" ? "is-active" : ""}" data-origin-filter="betrieb">${escapeHtml(betriebLbl)}</button>
        <button type="button" class="chip chip-gemini ${state.originFilter === "gemini" ? "is-active" : ""}" data-origin-filter="gemini">${escapeHtml(geminiLbl)}</button>
      </div>
    `;
  }

  function bindOriginFilterBar(container) {
    container.querySelectorAll("[data-origin-filter]").forEach((btn) => {
      btn.addEventListener("click", () => setOriginFilter(btn.getAttribute("data-origin-filter")));
    });
  }

  function getAllQuestions() {
    const out = [];
    for (const subj of getSubjects()) {
      for (const q of subj.questions || []) {
        out.push(
          Object.assign(
            {
              _subject_code: subj.subject_code,
              _subject_short: subj.short_title,
              _active_cycle: subj.active_cycle || "KA01",
              origin: q.origin || subj.origin || "schule",
              origin_label: q.origin_label || subj.origin_label || "Schule",
            },
            q
          )
        );
      }
    }
    return out;
  }

  function getAllHaeppchen() {
    const out = [];
    for (const subj of getSubjects()) {
      for (const h of subj.haeppchen || []) {
        out.push(
          Object.assign(
            {
              _subject_code: subj.subject_code,
              _subject_short: subj.short_title,
              _active_cycle: subj.active_cycle || "KA01",
              origin: h.origin || subj.origin || "schule",
              origin_label: h.origin_label || subj.origin_label || "Schule",
            },
            h
          )
        );
      }
    }
    return out;
  }

  function isQuestionInLongtermPool(q) {
    if (!q) return false;
    const pinnedQs = state.progress.pinned_questions || [];
    if (pinnedQs.includes(q.question_id)) return true;
    return SM2.isTopicInLongtermPool(state.progress, q.topic_id, Boolean(q.is_longterm_pool));
  }

  function isHaeppchenInLongtermPool(h) {
    if (!h) return false;
    return SM2.isTopicInLongtermPool(state.progress, h.haeppchen_id, Boolean(h.is_longterm_pool));
  }

  function getQuestionsForCurrentScope() {
    const active = getActiveSubject();
    if (!active) return [];
    if (state.studyScope === "longterm") {
      return getAllQuestions().filter((q) => isQuestionInLongtermPool(q) && matchesOriginFilter(q));
    }
    const subjQs = (active.questions || []).map((q) =>
      Object.assign(
        {
          _subject_code: active.subject_code,
          _subject_short: active.short_title,
          origin: q.origin || active.origin || "schule",
          origin_label: q.origin_label || active.origin_label || "Schule",
        },
        q
      )
    );
    const base = state.studyScope === "block"
      ? (() => {
          const curCycle = active.active_cycle || "KA01";
          const inBlock = subjQs.filter((q) => (q.cycle || "KA01") === curCycle);
          return inBlock.length ? inBlock : subjQs;
        })()
      : subjQs;
    return base.filter((q) => matchesOriginFilter(q));
  }

  function isCardDue(qid) {
    const c = state.progress.cards[qid];
    if (!c || !c.next_review_at) return true;
    return c.next_review_at <= todayIso();
  }

  function isCardWeak(qid) {
    const c = state.progress.cards[qid];
    if (!c) return false;
    return c.last_result === "again" || c.last_result === "hard" || (c.total_reviews > 0 && c.correct_count / c.total_reviews < 0.7);
  }

  function getDueQuestions(list) {
    return (list || []).filter((q) => isCardDue(q.question_id));
  }

  function selectSubject(subjectCode) {
    state.selectedSubjectCode = subjectCode;
    state.progress.focus_subject = subjectCode;
    saveProgress();
    syncUrlHash(state.activeTab, subjectCode);
    initCardSession();
    initQuizSession();
    state.haeppchenIndex = 0;
    state.haeppchenRevealed = false;
    renderAll();
  }

  function stripStepPrefixHtml(stepHtml) {
    return String(stepHtml || "").replace(/^\s*\d+\.\s+/, "");
  }

  function setStudyScope(scope) {
    state.studyScope = scope;
    if (scope === "longterm") {
      state.quizMode = "longterm";
    } else if (state.quizMode === "longterm") {
      state.quizMode = "scope";
    }
    initCardSession();
    initQuizSession();
    state.haeppchenIndex = 0;
    state.haeppchenRevealed = false;
    renderAll();
  }

  function handleToggleTopicPool(topicId, defaultLongterm) {
    const wasIn = SM2.isTopicInLongtermPool(state.progress, topicId, Boolean(defaultLongterm));
    state.progress = SM2.toggleTopicInPool(state.progress, topicId, Boolean(defaultLongterm));
    saveProgress();
    showToast(wasIn ? "Thema aus Pruefungspool entfernt." : "Thema in den IHK-Pruefungspool aufgenommen.");
    renderAll();
  }

  function handleToggleQuestionPin(questionId) {
    const wasPinned = (state.progress.pinned_questions || []).includes(questionId);
    state.progress = SM2.togglePinnedQuestion(state.progress, questionId);
    saveProgress();
    showToast(wasPinned ? "Fragen-Pin entfernt." : "Frage dauerhaft in den Pruefungspool gepinnt.");
    renderAll();
  }

  function switchTab(tabName, opts) {
    if (!VALID_TABS.has(tabName)) tabName = "heute";
    state.activeTab = tabName;
    document.querySelectorAll(".tab-panel").forEach((el) => {
      el.classList.toggle("is-active", el.id === `tab-${tabName}`);
    });
    document.querySelectorAll("[data-tab]").forEach((btn) => {
      btn.classList.toggle("is-active", btn.getAttribute("data-tab") === tabName);
    });
    if (!(opts && opts.skipHash)) {
      syncUrlHash(tabName, state.selectedSubjectCode);
    }
    if (tabName === "karten" && !state.cardQueue.length) initCardSession();
    if (tabName === "quiz" && !state.quizQueue.length) initQuizSession();
    if (tabName === "pruefung" && !state.trainerTask) generateTrainerTask(state.trainerDomain);
    renderAll();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function startQuickSprint() {
    const scopeQs = getQuestionsForCurrentScope();
    const basePool = scopeQs.length ? scopeQs : getAllQuestions();
    const scored = basePool.map((q) => {
      const tStat = getTopicStatus(q.topic_id);
      const c = state.progress.cards[q.question_id];
      const due = isCardDue(q.question_id);
      const weak = isCardWeak(q.question_id);
      let prio = 0;
      if (tStat === "unsure" || weak) prio += 4;
      if (due) prio += 3;
      if (!c) prio += 2;
      if (tStat === "open") prio += 1;
      return { q, prio };
    });
    scored.sort((a, b) => b.prio - a.prio);
    state.isSprintActive = true;
    state.cardStatusFilter = "all";
    state.cardQueue = scored.slice(0, 10).map((x) => x.q);
    state.cardIndex = 0;
    state.cardFlipped = false;
    state.recallDraft = "";
    state.recallCheckResult = null;
    switchTab("karten");
    showToast(`5-Minuten-Sprint gestartet (${state.cardQueue.length} Karten).`);
  }

  function renderScopeBar(active) {
    const longtermCount = getAllQuestions().filter((q) => isQuestionInLongtermPool(q)).length;
    const blockLabel = active ? `Aktueller Block (${active.active_cycle || "KA01"})` : "Aktueller Block";
    return `
      <div class="scope-bar" role="group" aria-label="Lernbereich waehlen">
        <button type="button" class="chip ${state.studyScope === "block" ? "is-active" : ""}" data-scope="block">${escapeHtml(blockLabel)}</button>
        <button type="button" class="chip ${state.studyScope === "subject" ? "is-active" : ""}" data-scope="subject">Gesamtes Fach</button>
        <button type="button" class="chip ${state.studyScope === "longterm" ? "is-active" : ""}" data-scope="longterm">IHK-Pruefungspool (${longtermCount})</button>
      </div>
    `;
  }

  function bindScopeBar(container) {
    container.querySelectorAll("[data-scope]").forEach((btn) => {
      btn.addEventListener("click", () => setStudyScope(btn.getAttribute("data-scope")));
    });
  }

  /* ===================== TAB 1: HEUTE ===================== */
  function renderHeute() {
    const container = document.getElementById("tab-heute");
    const active = getActiveSubject();
    if (!container || !active) return;

    const allQs = getAllQuestions();
    const totalCount = allQs.length || 1;
    let safeCount = 0;
    let learningCount = 0;
    let weakCount = 0;
    let totalReviewsAll = 0;
    let totalCorrectAll = 0;

    for (const q of allQs) {
      const c = state.progress.cards[q.question_id];
      if (!c) continue;
      totalReviewsAll += Number(c.total_reviews) || 0;
      totalCorrectAll += Number(c.correct_count) || 0;
      if (isCardWeak(q.question_id)) weakCount += 1;
      else if ((Number(c.interval_days) || 0) >= 6) safeCount += 1;
      else if ((Number(c.repetitions) || 0) >= 1) learningCount += 1;
    }

    const masteredCount = safeCount + learningCount;
    const pct = Math.round((masteredCount / totalCount) * 100);
    const radius = 32;
    const circ = 2 * Math.PI * radius;
    const offset = circ - (pct / 100) * circ;

    const scopeQs = getQuestionsForCurrentScope();
    const dueScope = getDueQuestions(scopeQs).length;
    const todayDone = Number((state.progress.daily_reviews || {})[todayIso()]) || 0;
    const dailyGoal = Number(state.progress.daily_goal) || 20;
    const dailyPct = Math.min(100, Math.round((todayDone / dailyGoal) * 100));
    const haeppchenDone = (state.progress.completed_haeppchen || []).length;
    const totalHaeppchen = Number(state.bundle.summary.haeppchen_count) || 0;
    const longtermPoolTopics = getAllHaeppchen().filter((h) => isHaeppchenInLongtermPool(h)).length;
    const accuracyPct = totalReviewsAll > 0 ? Math.round((totalCorrectAll / totalReviewsAll) * 100) : 0;

    const allSubjs = getSubjects();
    const subjOriginCounts = {
      all: allSubjs.length,
      schule: allSubjs.filter((s) => getOrigin(s) === "schule").length,
      betrieb: allSubjs.filter((s) => getOrigin(s) === "betrieb").length,
      gemini: allSubjs.filter((s) => Number(s.gemini_questions_count) > 0 || Number(s.gemini_topics_count) > 0).length,
    };
    const visibleSubjs = allSubjs.filter((s) =>
      state.prefs.focusMode ? s.subject_code === active.subject_code : matchesOriginFilter(s)
    );

    const subjectCardsHtml = visibleSubjs
      .map((s) => {
        const sDue = getDueQuestions(s.questions || []).length;
        const sLearned = (s.questions || []).filter((q) => {
          const c = state.progress.cards[q.question_id];
          return c && Number(c.repetitions) >= 1;
        }).length;
        const sPct = s.questions_count ? Math.round((sLearned / s.questions_count) * 100) : 0;
        const sPool = (s.haeppchen || []).filter((h) => isHaeppchenInLongtermPool(h)).length;
        const sMastered = (s.haeppchen || []).filter((h) => getTopicStatus(h.haeppchen_id) === "mastered").length;
        const sUnsure = (s.haeppchen || []).filter((h) => getTopicStatus(h.haeppchen_id) === "unsure").length;
        const sGeminiQ = Number(s.gemini_questions_count) || 0;
        const isFocus = s.subject_code === active.subject_code;
        const isBetrieb = getOrigin(s) === "betrieb";
        return `
          <button type="button" class="subject-card ${isFocus ? "is-focus" : ""} ${isBetrieb ? "is-betrieb" : ""}" data-select-subject="${escapeHtml(s.subject_code)}">
            <div class="subject-head">
              <strong>${escapeHtml(s.short_title)}</strong>
              <span class="badge ${sDue > 0 ? "badge-accent" : "badge-success"} num">${sDue} faellig</span>
            </div>
            <p class="muted">${escapeHtml(s.description)}</p>
            <div class="badge-row" style="margin-top:10px">
              ${renderOriginBadge(s)}
              ${sGeminiQ > 0 ? `<span class="badge badge-gemini num">+${sGeminiQ} Gemini</span>` : ""}
              <span class="badge num">${Number(s.questions_count)} Fragen</span>
              <span class="badge num">${sPool}/${Number(s.haeppchen_count)} im Pruefungspool</span>
              ${sMastered > 0 ? `<span class="badge badge-success num">${sMastered} sitzt</span>` : ""}
              ${sUnsure > 0 ? `<span class="badge badge-warn num">${sUnsure} unsicher</span>` : ""}
              ${s.no_calculator ? '<span class="badge badge-warn">Ohne Taschenrechner</span>' : ""}
            </div>
            <div class="progress-track" aria-hidden="true"><div class="progress-fill" style="width:${sPct}%"></div></div>
          </button>
        `;
      })
      .join("");

    const scopeTitle =
      state.studyScope === "longterm"
        ? "IHK-Pruefungspool (AP1/AP2 + Gepinnt)"
        : state.studyScope === "subject"
        ? `Gesamtes Fach: ${active.short_title}`
        : `Fokus: ${active.short_title}`;

    container.innerHTML = `
      <div class="card">
        <div class="hero-top">
          <div>
            <div class="badge-row">
              <span class="badge badge-accent">${escapeHtml(active.cycle_label)}</span>
              ${renderOriginBadge(active)}
            </div>
            <h1 style="margin-top:8px">${escapeHtml(scopeTitle)}</h1>
            <p class="muted">${dueScope} Karten in diesem Lernbereich heute faellig.</p>
          </div>
          <div class="ring-wrap" aria-label="Gesamtfortschritt ${pct} Prozent">
            <svg viewBox="0 0 78 78">
              <circle class="ring-bg" cx="39" cy="39" r="${radius}"></circle>
              <circle class="ring-fg" cx="39" cy="39" r="${radius}" stroke-dasharray="${circ.toFixed(1)}" stroke-dashoffset="${offset.toFixed(1)}"></circle>
            </svg>
            <span class="ring-pct">${pct}%</span>
          </div>
        </div>

        ${renderScopeBar(active)}

        <div class="kpi-grid">
          <div class="kpi-box">
            <span class="kpi-label">Tagesziel</span>
            <span class="kpi-value">${todayDone}/${dailyGoal}</span>
          </div>
          <div class="kpi-box">
            <span class="kpi-label">Faellig jetzt</span>
            <span class="kpi-value">${dueScope}</span>
          </div>
          <div class="kpi-box secondary-kpi">
            <span class="kpi-label">Lern-Streak</span>
            <span class="kpi-value">${Number(state.progress.streak_days) || 0} ${(Number(state.progress.streak_days) || 0) === 1 ? "Tag" : "Tage"}</span>
          </div>
          <div class="kpi-box secondary-kpi">
            <span class="kpi-label">Pool-Themen</span>
            <span class="kpi-value">${longtermPoolTopics}/${totalHaeppchen}</span>
          </div>
        </div>

        <div class="progress-track" title="Tagesziel ${dailyPct}%"><div class="progress-fill" style="width:${dailyPct}%"></div></div>

        <div class="btn-row">
          <button type="button" class="btn btn-primary" id="quickSprintBtn">5-Min-Sprint (10 Fokus-Karten)</button>
          <button type="button" class="btn btn-secondary" data-jump="karten">Karten starten (${dueScope})</button>
          <button type="button" class="btn btn-secondary" data-jump="quiz">MC-Quiz starten</button>
          <button type="button" class="btn btn-secondary" data-jump="haeppchen">Wissenspool & Formeln</button>
        </div>
      </div>

      <div class="card secondary-card">
        <div class="section-header">
          <div>
            <h2>Lernstand & Beherrschung</h2>
            <p class="muted">Trefferquote gesamt: <strong class="num">${totalReviewsAll ? accuracyPct + "%" : "noch offen"}</strong> · Haeppchen erledigt: <strong class="num">${haeppchenDone}/${totalHaeppchen}</strong></p>
          </div>
        </div>
        <div class="mastery-bar" aria-label="Beherrschungsverteilung">
          <div class="mastery-seg-safe" style="width:${(safeCount / totalCount) * 100}%"></div>
          <div class="mastery-seg-learn" style="width:${(learningCount / totalCount) * 100}%"></div>
          <div class="mastery-seg-weak" style="width:${(weakCount / totalCount) * 100}%"></div>
        </div>
        <div class="mastery-legend num">
          <span><span class="dot" style="background:var(--success)"></span>Sicher: ${safeCount}</span>
          <span><span class="dot" style="background:var(--accent)"></span>Lernen: ${learningCount}</span>
          <span><span class="dot" style="background:var(--warn)"></span>Wiederholen: ${weakCount}</span>
          <span><span class="dot" style="background:var(--border)"></span>Neu: ${Math.max(0, totalCount - safeCount - learningCount - weakCount)}</span>
        </div>
      </div>

      <div class="card">
        <div class="section-header">
          <div>
            <h2>${state.prefs.focusMode ? "Aktives Fokus-Fach" : `Faecher (${visibleSubjs.length} / ${allSubjs.length})`}</h2>
            <p class="muted">Tippe ein Fach an, um es als dein aktives Fokus-Fach zu setzen. Schule, Betrieb und Gemini-Ergaenzungen sind getrennt oder kombiniert abrufbar.</p>
          </div>
        </div>
        ${state.prefs.focusMode ? "" : renderOriginFilterBar(subjOriginCounts)}
        <div class="subject-grid">${subjectCardsHtml}</div>
      </div>
    `;

    bindScopeBar(container);
    bindOriginFilterBar(container);
    container.querySelectorAll("[data-select-subject]").forEach((btn) => {
      btn.addEventListener("click", () => selectSubject(btn.getAttribute("data-select-subject")));
    });
    const sprintBtn = container.querySelector("#quickSprintBtn");
    if (sprintBtn) sprintBtn.addEventListener("click", startQuickSprint);
    container.querySelectorAll("[data-jump]").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.getAttribute("data-jump")));
    });
  }

  /* ===================== TAB 2: KARTEN (SM-2) ===================== */
  function initCardSession() {
    state.isSprintActive = false;
    const scopeQs = getQuestionsForCurrentScope().filter((q) =>
      matchesTopicStatusFilter(q.topic_id, state.cardStatusFilter)
    );
    const due = getDueQuestions(scopeQs);
    state.cardQueue = due.length ? due.slice() : scopeQs.slice();
    state.cardIndex = 0;
    state.cardFlipped = false;
    state.recallDraft = "";
    state.recallCheckResult = null;
  }

  function rateCurrentCard(rating) {
    const q = state.cardQueue[state.cardIndex];
    if (!q) return;
    const prev = state.progress.cards[q.question_id];
    const updated = SM2.rateCard(prev, rating, todayIso(), new Date().toISOString());
    const requeue = updated.requeue_in_session;
    delete updated.requeue_in_session;

    state.progress.cards[q.question_id] = updated;
    if (rating === "again" || rating === "hard") {
      state.progress = SM2.setTopicStatus(state.progress, q.topic_id, "unsure");
    }
    state.progress = SM2.updateStreak(state.progress, todayIso());
    state.progress = SM2.recordDailyReview(state.progress, todayIso());
    saveProgress();

    if (requeue) {
      const insertAt = Math.min(state.cardQueue.length, state.cardIndex + 4);
      state.cardQueue.splice(insertAt, 0, q);
      showToast("Wird in 3 Karten erneut vorgelegt.");
    }

    state.cardIndex += 1;
    state.cardFlipped = false;
    state.recallDraft = "";
    state.recallCheckResult = null;
    renderKarten();
    renderHeute();
  }

  function bindCardStatusFilter(container) {
    container.querySelectorAll("[data-card-status]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.cardStatusFilter = btn.getAttribute("data-card-status");
        initCardSession();
        renderKarten();
      });
    });
  }

  function renderKarten() {
    const container = document.getElementById("tab-karten");
    const active = getActiveSubject();
    if (!container || !active) return;

    const subjectOptions = getSubjects()
      .map((s) => `<option value="${escapeHtml(s.subject_code)}" ${s.subject_code === active.subject_code ? "selected" : ""}>${escapeHtml(s.short_title)}</option>`)
      .join("");

    const current = state.cardQueue[state.cardIndex];
    if (!current) {
      container.innerHTML = `
        <div class="card">
          <div class="section-header">
            <h2>${state.cardStatusFilter !== "all" ? "Keine Karten fuer diesen Status" : "Karteikarten-Runde abgeschlossen"}</h2>
            <select class="select-input" id="cardsSubjectSel" aria-label="Fach waehlen">${subjectOptions}</select>
          </div>
          ${renderScopeBar(active)}
          ${renderOriginFilterBar()}
          ${renderStatusFilterBar(state.cardStatusFilter, "data-card-status")}
          <p class="muted" style="margin-top:12px">${state.cardStatusFilter !== "all" ? "Fuer diesen Status-Filter liegen aktuell keine Karten in diesem Bereich vor." : "Stark gemacht! Du hast alle Karten dieses Lernbereichs durchgearbeitet."}</p>
          <div class="btn-row">
            <button type="button" class="btn btn-primary" id="cardsRestartBtn">Alle Karten im Bereich wiederholen</button>
            <button type="button" class="btn btn-secondary" data-jump-quiz="1">Zum MC-Quiz wechseln</button>
          </div>
        </div>
      `;
      bindScopeBar(container);
      bindOriginFilterBar(container);
      bindCardStatusFilter(container);
      container.querySelector("#cardsSubjectSel").addEventListener("change", (e) => selectSubject(e.target.value));
      container.querySelector("#cardsRestartBtn").addEventListener("click", () => {
        state.cardStatusFilter = "all";
        state.cardQueue = getQuestionsForCurrentScope().slice();
        state.cardIndex = 0;
        state.cardFlipped = false;
        state.recallDraft = "";
        state.recallCheckResult = null;
        renderKarten();
      });
      container.querySelector("[data-jump-quiz]").addEventListener("click", () => switchTab("quiz"));
      return;
    }

    const cardMeta = state.progress.cards[current.question_id];
    const repLabel = cardMeta ? `Wdh. ${cardMeta.repetitions} · ${cardMeta.interval_days}d` : "Neue Karte";
    const inPool = isQuestionInLongtermPool(current);
    const hasHints = Array.isArray(current.hints) && current.hints.length > 0;
    const hasSteps = Array.isArray(current.solution_steps_html) && current.solution_steps_html.length > 0;
    const intervals = SM2.previewIntervals(cardMeta, todayIso());
    const topicStat = getTopicStatus(current.topic_id);
    const progressPct = Math.round(((state.cardIndex + 1) / Math.max(1, state.cardQueue.length)) * 100);

    let recallFeedbackHtml = "";
    if (state.recallCheckResult) {
      const r = state.recallCheckResult;
      const cls = r.scorePct >= 60 ? "is-good" : r.scorePct >= 25 ? "is-partial" : "";
      const verdict = r.scorePct >= 60 ? "Starker Abruf!" : r.scorePct >= 25 ? "Teilweise getroffen." : "Noch lueckenhaft, kurz aufdecken und vergleichen.";
      const unitLbl = r.mode === "numbers" ? "Zahlenwerte" : "Schluesselwerte";
      recallFeedbackHtml = `
        <div class="recall-result ${cls}">
          <strong>${verdict}</strong> <span class="num">(${r.matched.length}/${r.total} ${unitLbl} erkannt)</span>
          ${r.matched.length ? `<div class="muted" style="margin-top:4px">Erkannt: ${escapeHtml(r.matched.join(", "))}</div>` : ""}
        </div>
      `;
    }

    container.innerHTML = `
      <div class="filter-bar">
        <select class="select-input" id="cardsSubjectSel" aria-label="Fach waehlen">${subjectOptions}</select>
        <span class="badge badge-accent num">Karte ${state.cardIndex + 1} / ${state.cardQueue.length}</span>
        ${state.isSprintActive ? '<span class="badge badge-accent">5-Min-Sprint</span>' : ""}
        <span class="badge">${escapeHtml(repLabel)}</span>
        <span class="badge ${topicStat === "mastered" ? "badge-success" : topicStat === "unsure" ? "badge-warn" : ""}">Thema: ${formatStatusLabel(topicStat)}</span>
        <button type="button" class="pin-btn ${inPool ? "is-pinned" : ""}" id="cardPinBtn" title="Fuer IHK-Pruefungen und spaetere Klassenarbeiten merken">
          ${BOOKMARK_SVG}
          <span>${inPool ? "Im Pruefungspool" : "In Pruefungspool"}</span>
        </button>
      </div>
      ${renderScopeBar(active)}
      ${renderOriginFilterBar()}
      ${renderStatusFilterBar(state.cardStatusFilter, "data-card-status")}

      <div class="session-progress">
        <div class="session-progress-head num">
          <span>Sitzungsfortschritt</span>
          <span>${progressPct}%</span>
        </div>
        <div class="progress-track"><div class="progress-fill" style="width:${progressPct}%"></div></div>
      </div>

      <div class="flashcard-stage">
        <div class="flashcard ${state.cardFlipped ? "is-flipped" : ""}" id="flashcardEl" role="button" tabindex="0" aria-label="Karte umdrehen">
          <div class="flashcard-face flashcard-front">
            <div class="subject-head">
              <div class="badge-row">
                ${renderOriginBadge(current)}
                ${state.studyScope === "longterm" && current._subject_short ? `<span class="badge">${escapeHtml(current._subject_short)}</span>` : ""}
                <span class="badge">${escapeHtml(current.topic_id)}</span>
                <span class="badge">${escapeHtml(current.cycle_label || "Block 1")}</span>
                ${inPool ? '<span class="badge badge-accent">Pruefungspool</span>' : ""}
              </div>
              <span class="badge">Vorderseite · Leertaste</span>
            </div>
            <div class="flashcard-content">${current.flashcard_front_html}</div>
            <p class="muted">Erst im Kopf oder unten kurz abrufen, dann aufdecken</p>
          </div>
          <div class="flashcard-face flashcard-back">
            <div class="subject-head">
              <span class="badge badge-accent">Musterantwort</span>
              <span class="badge">Tasten 1 bis 4</span>
            </div>
            <div class="flashcard-content">${current.flashcard_back_html}</div>
            ${current.common_pitfalls_html ? `<p class="muted"><strong>Pruefungsfalle:</strong> ${current.common_pitfalls_html}</p>` : ""}
          </div>
        </div>
      </div>

      ${!state.cardFlipped ? `
        <div class="recall-box">
          <strong>Aktiv abrufen (optionaler Selbsttest vor dem Umdrehen):</strong>
          <div class="recall-row">
            <input type="text" id="recallInput" class="search-input" placeholder="Stichwort, Formel oder Zahl eintippen..." value="${escapeHtml(state.recallDraft)}">
            <button type="button" class="btn btn-secondary" id="recallCheckBtn">Abruf pruefen</button>
          </div>
          ${recallFeedbackHtml}
        </div>
      ` : ""}

      ${!state.cardFlipped && hasHints ? `
        <details class="details-box">
          <summary>Hinweis anzeigen (${current.hints.length})</summary>
          <ul>${current.hints.map((h) => `<li>${escapeHtml(h)}</li>`).join("")}</ul>
        </details>
      ` : ""}

      ${state.cardFlipped && hasSteps ? `
        <details class="details-box" open>
          <summary>Schritt-fuer-Schritt-Rechenweg / Loesung (${current.solution_steps_html.length} Schritte)</summary>
          <ol>${current.solution_steps_html.map((s) => `<li>${stripStepPrefixHtml(s)}</li>`).join("")}</ol>
        </details>
      ` : ""}

      ${state.cardFlipped ? `
        <div class="sm2-grid">
          <button type="button" class="sm2-btn sm2-again" data-rate="again">Nochmal<small class="num">1 · ${escapeHtml(intervals.again)}</small></button>
          <button type="button" class="sm2-btn sm2-hard" data-rate="hard">Schwer<small class="num">2 · ${escapeHtml(intervals.hard)}</small></button>
          <button type="button" class="sm2-btn sm2-good" data-rate="good">Gut<small class="num">3 · ${escapeHtml(intervals.good)}</small></button>
          <button type="button" class="sm2-btn sm2-easy" data-rate="easy">Leicht<small class="num">4 · ${escapeHtml(intervals.easy)}</small></button>
        </div>
      ` : `
        <div class="btn-row">
          <button type="button" class="btn btn-primary" id="flipCardBtn" style="width:100%">Antwort aufdecken (Leertaste)</button>
        </div>
      `}
    `;

    bindScopeBar(container);
    bindOriginFilterBar(container);
    bindCardStatusFilter(container);
    container.querySelector("#cardsSubjectSel").addEventListener("change", (e) => selectSubject(e.target.value));
    container.querySelector("#cardPinBtn").addEventListener("click", () => {
      handleToggleTopicPool(current.topic_id, Boolean(current.is_longterm_pool));
    });

    const recallInput = container.querySelector("#recallInput");
    const runRecallCheck = () => {
      if (recallInput) state.recallDraft = recallInput.value;
      if (!String(state.recallDraft || "").trim()) {
        showToast("Bitte zuerst Stichwort oder Zahl eintippen.");
        return;
      }
      state.recallCheckResult = evaluateActiveRecall(state.recallDraft, current);
      renderKarten();
    };
    if (recallInput) {
      recallInput.addEventListener("input", (e) => {
        state.recallDraft = e.target.value;
      });
      recallInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          runRecallCheck();
        }
      });
    }
    const recallBtn = container.querySelector("#recallCheckBtn");
    if (recallBtn) recallBtn.addEventListener("click", runRecallCheck);

    const flipAction = () => {
      state.cardFlipped = !state.cardFlipped;
      renderKarten();
    };
    const cardEl = container.querySelector("#flashcardEl");
    cardEl.addEventListener("click", flipAction);

    // Touch-Swipe-Unterstuetzung auf Mobile (Links/Rechts dreht oder bewertet)
    let touchStartX = 0;
    cardEl.addEventListener("touchstart", (ev) => {
      if (ev.touches && ev.touches.length === 1) touchStartX = ev.touches[0].clientX;
    }, { passive: true });
    cardEl.addEventListener("touchend", (ev) => {
      if (!ev.changedTouches || ev.changedTouches.length !== 1) return;
      const dx = ev.changedTouches[0].clientX - touchStartX;
      if (Math.abs(dx) < 55) return;
      if (!state.cardFlipped) {
        flipAction();
      } else if (dx > 55) {
        rateCurrentCard("good");
      } else if (dx < -55) {
        rateCurrentCard("again");
      }
    }, { passive: true });

    const flipBtn = container.querySelector("#flipCardBtn");
    if (flipBtn) flipBtn.addEventListener("click", flipAction);
    container.querySelectorAll("[data-rate]").forEach((btn) => {
      btn.addEventListener("click", () => rateCurrentCard(btn.getAttribute("data-rate")));
    });
  }

  /* ===================== TAB 3: QUIZ (MULTIPLE CHOICE) ===================== */
  function prepareQuizQuestion() {
    const q = state.quizQueue[state.quizIndex];
    state.quizSelected = new Set();
    state.quizSubmitted = false;
    if (!q || !q.mc_options || q.mc_options.length !== 4) {
      state.quizShuffled = null;
      return;
    }
    const indexed = q.mc_options_html.map((optHtml, idx) => ({
      origIdx: idx,
      html: optHtml,
      isCorrect: q.mc_correct_indices.includes(idx),
    }));
    state.quizShuffled = shuffleArray(indexed);
  }

  function initQuizSession(customQuestionIds) {
    const active = getActiveSubject();
    if (!active) return;
    let pool = [];
    if (Array.isArray(customQuestionIds) && customQuestionIds.length) {
      const idSet = new Set(customQuestionIds);
      pool = getAllQuestions().filter((q) => idSet.has(q.question_id) && q.mc_options && q.mc_options.length === 4);
    } else if (state.quizMode === "longterm") {
      pool = getAllQuestions().filter((q) => isQuestionInLongtermPool(q) && matchesOriginFilter(q) && q.mc_options && q.mc_options.length === 4);
    } else if (state.quizMode === "weak") {
      pool = getAllQuestions().filter((q) => isCardWeak(q.question_id) && matchesOriginFilter(q) && q.mc_options && q.mc_options.length === 4);
    } else if (state.quizMode === "ap1") {
      pool = shuffleArray(getAllQuestions().filter((q) => matchesOriginFilter(q) && q.mc_options && q.mc_options.length === 4)).slice(0, 20);
    } else {
      pool = getQuestionsForCurrentScope().filter((q) => q.mc_options && q.mc_options.length === 4);
    }
    state.quizQueue = shuffleArray(pool);
    state.quizIndex = 0;
    state.quizScore = { correct: 0, total: 0 };
    prepareQuizQuestion();
  }

  function submitQuizAnswer() {
    const q = state.quizQueue[state.quizIndex];
    if (!q || !state.quizShuffled || state.quizSubmitted) return;
    if (state.quizSelected.size === 0) {
      showToast("Bitte zuerst mindestens eine Antwort auswaehlen.");
      return;
    }
    state.quizSubmitted = true;
    const expectedPos = new Set();
    state.quizShuffled.forEach((item, pos) => {
      if (item.isCorrect) expectedPos.add(pos);
    });
    const isExactMatch =
      expectedPos.size === state.quizSelected.size &&
      Array.from(expectedPos).every((p) => state.quizSelected.has(p));

    state.quizScore.total += 1;
    if (isExactMatch) state.quizScore.correct += 1;

    const prev = state.progress.cards[q.question_id];
    const nextCard = SM2.rateCard(prev, isExactMatch ? "good" : "again", todayIso(), new Date().toISOString());
    delete nextCard.requeue_in_session;
    state.progress.cards[q.question_id] = nextCard;
    state.progress = SM2.updateStreak(state.progress, todayIso());
    state.progress = SM2.recordDailyReview(state.progress, todayIso());
    saveProgress();
    renderQuiz();
    renderHeute();
  }

  function renderQuiz() {
    const container = document.getElementById("tab-quiz");
    const active = getActiveSubject();
    if (!container || !active) return;

    const filterHtml = `
      <div class="filter-bar">
        <button type="button" class="chip ${state.quizMode === "scope" ? "is-active" : ""}" data-qmode="scope">${escapeHtml(active.short_title)}</button>
        <button type="button" class="chip ${state.quizMode === "longterm" ? "is-active" : ""}" data-qmode="longterm">IHK-Pruefungspool</button>
        <button type="button" class="chip ${state.quizMode === "weak" ? "is-active" : ""}" data-qmode="weak">Schwaechen</button>
        <button type="button" class="chip ${state.quizMode === "ap1" ? "is-active" : ""}" data-qmode="ap1">Gesamt-Mix (20)</button>
      </div>
      ${renderOriginFilterBar()}
    `;

    const q = state.quizQueue[state.quizIndex];
    if (!q || !state.quizShuffled) {
      const pct = state.quizScore.total ? Math.round((state.quizScore.correct / state.quizScore.total) * 100) : 0;
      container.innerHTML = `
        ${filterHtml}
        <div class="card">
          <h2>${state.quizScore.total ? `Quiz beendet: ${state.quizScore.correct} / ${state.quizScore.total} (${pct}%)` : "Keine passenden Quizfragen gefunden"}</h2>
          <p class="muted">${state.quizMode === "weak" && !state.quizScore.total ? "Aktuell sind keine Schwaechen markiert. Stark!" : "Starte direkt eine neue gemischte Runde."}</p>
          <div class="btn-row">
            <button type="button" class="btn btn-primary" id="quizRestartBtn">Neue Quiz-Runde starten</button>
          </div>
        </div>
      `;
      bindQuizFilterHandlers(container);
      container.querySelector("#quizRestartBtn").addEventListener("click", () => {
        initQuizSession();
        renderQuiz();
      });
      return;
    }

    const isMulti = (q.mc_correct_indices || []).length > 1;
    const inPool = isQuestionInLongtermPool(q);
    const hasSteps = Array.isArray(q.solution_steps_html) && q.solution_steps_html.length > 0;
    const letters = ["A", "B", "C", "D"];
    const optionsHtml = state.quizShuffled
      .map((opt, pos) => {
        let cls = "mc-option";
        if (state.quizSubmitted) {
          if (opt.isCorrect) cls += " is-correct";
          else if (state.quizSelected.has(pos)) cls += " is-wrong";
        } else if (state.quizSelected.has(pos)) {
          cls += " is-selected";
        }
        return `
          <button type="button" class="${cls}" data-opt="${pos}" ${state.quizSubmitted ? "disabled" : ""}>
            <span class="mc-letter">${letters[pos]}</span>
            <span>${opt.html}</span>
          </button>
        `;
      })
      .join("");

    let feedbackHtml = "";
    if (state.quizSubmitted) {
      const expectedPos = state.quizShuffled.map((o, i) => (o.isCorrect ? i : -1)).filter((i) => i >= 0);
      const isOk =
        expectedPos.length === state.quizSelected.size &&
        expectedPos.every((p) => state.quizSelected.has(p));
      feedbackHtml = `
        <div class="feedback-box ${isOk ? "is-correct" : "is-wrong"}">
          <strong>${isOk ? "Richtig geloest!" : "Noch nicht ganz richtig."}</strong>
          <p style="margin:6px 0 0">${q.mc_explanation_html}</p>
          ${q.common_pitfalls_html ? `<p class="muted" style="margin-top:8px"><strong>Typische Pruefungsfalle:</strong> ${q.common_pitfalls_html}</p>` : ""}
        </div>
        ${hasSteps ? `
          <details class="details-box">
            <summary>Rechenweg / Loesungsschritte anzeigen (${q.solution_steps_html.length})</summary>
            <ol>${q.solution_steps_html.map((s) => `<li>${stripStepPrefixHtml(s)}</li>`).join("")}</ol>
          </details>
        ` : ""}
      `;
    }

    const quizPct = Math.round(((state.quizIndex + 1) / Math.max(1, state.quizQueue.length)) * 100);
    container.innerHTML = `
      ${filterHtml}
      <div class="session-progress">
        <div class="session-progress-head num">
          <span>Quiz-Fortschritt (Treffer: ${state.quizScore.correct}/${state.quizScore.total})</span>
          <span>${quizPct}%</span>
        </div>
        <div class="progress-track"><div class="progress-fill" style="width:${quizPct}%"></div></div>
      </div>
      <div class="card">
        <div class="subject-head">
          <div class="badge-row">
            <span class="badge badge-accent num">Frage ${state.quizIndex + 1} / ${state.quizQueue.length}</span>
            ${renderOriginBadge(q)}
            ${state.quizMode !== "scope" && q._subject_short ? `<span class="badge">${escapeHtml(q._subject_short)}</span>` : ""}
            <span class="badge">${isMulti ? "Mehrere Antworten" : "Single Choice"}</span>
            <span class="badge">${escapeHtml(q.topic_id)}</span>
          </div>
          <button type="button" class="pin-btn ${inPool ? "is-pinned" : ""}" id="quizPinBtn">
            ${BOOKMARK_SVG}
            <span>${inPool ? "Im Pruefungspool" : "Merken"}</span>
          </button>
        </div>
        <h2 style="margin-top:12px">${q.flashcard_front_html}</h2>
        <div class="mc-list">${optionsHtml}</div>
        ${feedbackHtml}
        <div class="btn-row">
          ${state.quizSubmitted
            ? `<button type="button" class="btn btn-primary" id="quizNextBtn">Naechste Frage (Enter)</button>`
            : `<button type="button" class="btn btn-primary" id="quizCheckBtn">Antwort pruefen (Enter)</button>`}
        </div>
      </div>
    `;

    bindQuizFilterHandlers(container);
    container.querySelector("#quizPinBtn").addEventListener("click", () => {
      handleToggleTopicPool(q.topic_id, Boolean(q.is_longterm_pool));
    });
    container.querySelectorAll("[data-opt]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const pos = Number(btn.getAttribute("data-opt"));
        if (isMulti) {
          if (state.quizSelected.has(pos)) state.quizSelected.delete(pos);
          else state.quizSelected.add(pos);
        } else {
          state.quizSelected = new Set([pos]);
        }
        renderQuiz();
      });
    });
    const checkBtn = container.querySelector("#quizCheckBtn");
    if (checkBtn) checkBtn.addEventListener("click", submitQuizAnswer);
    const nextBtn = container.querySelector("#quizNextBtn");
    if (nextBtn) {
      nextBtn.addEventListener("click", () => {
        state.quizIndex += 1;
        prepareQuizQuestion();
        renderQuiz();
      });
    }
  }

  function bindQuizFilterHandlers(container) {
    bindOriginFilterBar(container);
    container.querySelectorAll("[data-qmode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const mode = btn.getAttribute("data-qmode");
        state.quizMode = mode;
        if (mode === "scope" && state.studyScope === "longterm") {
          state.studyScope = "block";
        } else if (mode === "longterm") {
          state.studyScope = "longterm";
        }
        initQuizSession();
        renderQuiz();
      });
    });
  }

  /* ===================== TAB 4: WISSENSPOOL, HAEPPCHEN & FORMELN ===================== */
  function getFilteredHaeppchen() {
    const active = getActiveSubject();
    const query = (state.poolSearch || "").trim().toLowerCase();
    const useAll =
      state.poolAllSubjects ||
      state.poolFilterLongtermOnly ||
      state.studyScope === "longterm" ||
      state.originFilter !== "all" ||
      state.poolStatusFilter !== "all" ||
      query;
    let list = useAll
      ? getAllHaeppchen()
      : (active ? (active.haeppchen || []).map((h) => Object.assign({ _subject_code: active.subject_code, _subject_short: active.short_title, origin: h.origin || active.origin || "schule", origin_label: h.origin_label || active.origin_label || "Schule" }, h)) : []);

    if (useAll && state.originFilter !== "all") {
      list = list.filter((h) => matchesOriginFilter(h));
    }
    if (state.poolFilterLongtermOnly) {
      list = list.filter((h) => isHaeppchenInLongtermPool(h));
    }
    if (state.poolStatusFilter !== "all") {
      list = list.filter((h) => matchesTopicStatusFilter(h.haeppchen_id, state.poolStatusFilter));
    }
    if (query) {
      list = list.filter((h) => {
        const hay = [
          h.title,
          h.oberthema,
          h._subject_short,
          h.haeppchen_id,
          h.structure_box && h.structure_box.norms_formulas,
          h.structure_box && (h.structure_box.tags || []).join(" "),
          h.exam_phrase,
        ].join(" ").toLowerCase();
        return hay.includes(query);
      });
    }
    return list;
  }

  function renderHaeppchen() {
    const container = document.getElementById("tab-haeppchen");
    const active = getActiveSubject();
    if (!container || !active) return;

    const subjectOptions = getSubjects()
      .map((s) => `<option value="${escapeHtml(s.subject_code)}" ${s.subject_code === active.subject_code ? "selected" : ""}>${escapeHtml(s.short_title)}</option>`)
      .join("");

    const list = getFilteredHaeppchen();
    const controlsHtml = `
      <div class="filter-bar">
        <select class="select-input" id="haeppchenSubjectSel" aria-label="Fach waehlen">${subjectOptions}</select>
        <input type="search" id="poolSearchInput" class="search-input" placeholder="Themen, Formeln, DIN/VDE suchen..." value="${escapeHtml(state.poolSearch)}">
      </div>
      <div class="filter-bar">
        <button type="button" class="chip ${state.poolView === "haeppchen" ? "is-active" : ""}" data-pview="haeppchen">Aktive Haeppchen</button>
        <button type="button" class="chip ${state.poolView === "formulas" ? "is-active" : ""}" data-pview="formulas">Formeln & Normen</button>
        <button type="button" class="chip ${state.poolAllSubjects ? "is-active" : ""}" id="poolAllSubjToggle">Alle Faecher</button>
        <button type="button" class="chip ${state.poolFilterLongtermOnly ? "is-active" : ""}" id="poolLongtermToggle">Nur IHK-Pruefungspool</button>
      </div>
      ${renderOriginFilterBar()}
      ${renderStatusFilterBar(state.poolStatusFilter, "data-pool-status")}
    `;

    if (!list.length) {
      container.innerHTML = `
        ${controlsHtml}
        <div class="card"><p class="muted">Keine passenden Themen gefunden. Passe Suche oder Filter an.</p></div>
      `;
      bindPoolControls(container);
      return;
    }

    if (state.poolView === "formulas") {
      const itemsHtml = list.map((h) => {
        const inPool = isHaeppchenInLongtermPool(h);
        const tStat = getTopicStatus(h.haeppchen_id);
        const formulaHtml = h.structure_box && h.structure_box.norms_formulas_html;
        return `
          <div class="formula-item">
            <div class="subject-head">
              <div>
                <div class="badge-row">
                  ${renderOriginBadge(h)}
                  <span class="badge">${escapeHtml(h._subject_short || active.short_title)}</span>
                  <span class="badge">${escapeHtml(h.haeppchen_id)}</span>
                  <span class="badge ${tStat === "mastered" ? "badge-success" : tStat === "unsure" ? "badge-warn" : ""}">${formatStatusLabel(tStat)}</span>
                </div>
                <h3 style="margin-top:6px">${escapeHtml(h.title)}</h3>
              </div>
              <button type="button" class="pin-btn ${inPool ? "is-pinned" : ""}" data-pin-topic="${escapeHtml(h.haeppchen_id)}" data-def-lt="${h.is_longterm_pool ? "1" : "0"}">
                ${BOOKMARK_SVG}
                <span>${inPool ? "Im Pool" : "In Pool"}</span>
              </button>
            </div>
            ${formulaHtml ? `<p style="margin:10px 0 6px"><strong>Formeln / Normen:</strong> ${formulaHtml}</p>` : ""}
            <p class="muted" style="margin:6px 0 0"><strong>Merksatz:</strong> ${h.exam_phrase_html}</p>
          </div>
        `;
      }).join("");

      container.innerHTML = `
        ${controlsHtml}
        <div class="card">
          <div class="section-header">
            <div>
              <h2>Kompakte Formelsammlung & Merk-Uebersicht (${list.length})</h2>
              <p class="muted">Pinne wichtige Themen mit einem Klick dauerhaft in deinen IHK-Pruefungspool.</p>
            </div>
          </div>
          <div class="formula-list">${itemsHtml}</div>
        </div>
      `;
      bindPoolControls(container);
      container.querySelectorAll("[data-pin-topic]").forEach((btn) => {
        btn.addEventListener("click", () => {
          handleToggleTopicPool(btn.getAttribute("data-pin-topic"), btn.getAttribute("data-def-lt") === "1");
        });
      });
      return;
    }

    const idx = Math.max(0, Math.min(state.haeppchenIndex, list.length - 1));
    state.haeppchenIndex = idx;
    const item = list[idx];
    const topicStat = getTopicStatus(item.haeppchen_id);
    const inPool = isHaeppchenInLongtermPool(item);
    const tracks = (item.exam_tracks || ["KA"]).join(" · ");

    const scopeTitlePool = state.poolAllSubjects || state.originFilter !== "all" || state.poolFilterLongtermOnly || state.poolSearch ? "Auswahl" : active.short_title;
    const quickJumpHtml = list.length > 1 ? `
      <details class="details-box topic-jump-box">
        <summary>Themen-Uebersicht (${escapeHtml(scopeTitlePool)} · ${idx + 1} / ${list.length})</summary>
        <div class="topic-jump-grid">
          ${list
            .map((h, i) => {
              const st = getTopicStatus(h.haeppchen_id);
              const dotCls = st === "mastered" ? "is-mastered" : st === "unsure" ? "is-unsure" : "";
              const shortLbl = h.title.length > 34 ? h.title.slice(0, 32) + "..." : h.title;
              return `
                <button type="button" class="topic-jump-chip ${i === idx ? "is-active" : ""}" data-jump-haeppchen="${i}">
                  <span class="status-dot ${dotCls}" aria-hidden="true"></span>
                  <span class="num">${escapeHtml(h.haeppchen_id)}</span>
                  <span>${escapeHtml(shortLbl)}</span>
                </button>
              `;
            })
            .join("")}
        </div>
      </details>
    ` : "";

    container.innerHTML = `
      ${controlsHtml}
      ${quickJumpHtml}
      <div class="card">
        <div class="subject-head">
          <div class="badge-row">
            <span class="badge badge-accent num">Haeppchen ${idx + 1} / ${list.length}</span>
            ${renderOriginBadge(item)}
            <span class="badge">${escapeHtml(item.cycle_label || "Block 1")}</span>
            <span class="badge">${escapeHtml(tracks)}</span>
            <span class="badge ${topicStat === "mastered" ? "badge-success" : topicStat === "unsure" ? "badge-warn" : ""}">${formatStatusLabel(topicStat)}</span>
          </div>
          <button type="button" class="pin-btn ${inPool ? "is-pinned" : ""}" id="haeppchenPinBtn" title="Dieses Thema dauerhaft fuer Pruefungen und spaetere Klassenarbeiten behalten">
            ${BOOKMARK_SVG}
            <span>${inPool ? "Im Pruefungspool" : "In Pruefungspool aufnehmen"}</span>
          </button>
        </div>

        <p class="muted" style="margin-top:10px">${escapeHtml(item._subject_short || active.short_title)} · ${escapeHtml(item.oberthema)}</p>
        <h2 style="margin-top:4px">${escapeHtml(item.title)}</h2>

        <div class="structure-box" style="margin-top:14px">
          <strong>1. Einstiegsfrage (kurz im Kopf beantworten):</strong>
          <p style="margin:6px 0 0">${item.intro_question_html}</p>
        </div>

        ${!state.haeppchenRevealed ? `
          <div class="btn-row">
            <button type="button" class="btn btn-primary" id="revealHaeppchenBtn">2. Erklaerung & Merk-Struktur aufdecken</button>
          </div>
        ` : `
          <div class="prose" style="margin-top:16px">${item.core_explanation_html}</div>

          <div class="structure-box">
            <strong>Merk-Struktur</strong>
            <p class="muted">Fachgebiet: ${escapeHtml(item.structure_box.fachgebiet || "-")} · Relevanz: ${escapeHtml(item.structure_box.exam_relevance || "-")}</p>
            ${item.structure_box.norms_formulas_html ? `<p style="margin:8px 0 0"><strong>Formeln / Normen:</strong> ${item.structure_box.norms_formulas_html}</p>` : ""}
          </div>

          <div class="exam-phrase-box">
            <strong>3. Pruefungstaugliche Formulierung:</strong>
            <p style="margin:6px 0 0">${item.exam_phrase_html}</p>
          </div>

          <div class="btn-row">
            <button type="button" class="btn btn-primary" id="haeppchenDoneBtn">Sitzt -> Weiter</button>
            ${item.related_question_ids.length ? `<button type="button" class="btn btn-secondary" id="haeppchenQuizBtn">Passende Quizfragen (${item.related_question_ids.length})</button>` : ""}
          </div>
        `}

        <div style="margin-top:16px;padding-top:12px;border-top:1px solid var(--border);display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px">
          <div class="status-pills" role="group" aria-label="Themenstatus setzen">
            <button type="button" class="status-btn is-open ${topicStat === "open" ? "is-active" : ""}" aria-pressed="${topicStat === "open"}" data-set-tstatus="open"><span class="status-dot"></span>Noch offen</button>
            <button type="button" class="status-btn is-unsure ${topicStat === "unsure" ? "is-active" : ""}" aria-pressed="${topicStat === "unsure"}" data-set-tstatus="unsure"><span class="status-dot is-unsure"></span>Unsicher</button>
            <button type="button" class="status-btn is-mastered ${topicStat === "mastered" ? "is-active" : ""}" aria-pressed="${topicStat === "mastered"}" data-set-tstatus="mastered"><span class="status-dot is-mastered"></span>Sitzt</button>
          </div>
          <div class="btn-row" style="margin-top:0">
            <button type="button" class="btn btn-ghost" id="haeppchenPrevBtn" ${idx === 0 ? "disabled" : ""}>Zurueck</button>
            <button type="button" class="btn btn-ghost" id="haeppchenNextBtn" ${idx >= list.length - 1 ? "disabled" : ""}>Ueberspringen</button>
          </div>
        </div>
      </div>
    `;

    bindPoolControls(container);
    container.querySelectorAll("[data-jump-haeppchen]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.haeppchenIndex = Number(btn.getAttribute("data-jump-haeppchen")) || 0;
        state.haeppchenRevealed = false;
        renderHaeppchen();
      });
    });
    container.querySelectorAll("[data-set-tstatus]").forEach((btn) => {
      btn.addEventListener("click", () => {
        handleSetTopicStatus(item.haeppchen_id, btn.getAttribute("data-set-tstatus"));
      });
    });
    container.querySelector("#haeppchenPinBtn").addEventListener("click", () => {
      handleToggleTopicPool(item.haeppchen_id, Boolean(item.is_longterm_pool));
    });

    const revealBtn = container.querySelector("#revealHaeppchenBtn");
    if (revealBtn) {
      revealBtn.addEventListener("click", () => {
        state.haeppchenRevealed = true;
        renderHaeppchen();
      });
    }
    const doneBtn = container.querySelector("#haeppchenDoneBtn");
    if (doneBtn) {
      doneBtn.addEventListener("click", () => {
        state.progress = SM2.setTopicStatus(state.progress, item.haeppchen_id, "mastered");
        state.progress = SM2.updateStreak(state.progress, todayIso());
        state.progress = SM2.recordDailyReview(state.progress, todayIso());
        saveProgress();
        state.haeppchenRevealed = false;
        if (state.haeppchenIndex < list.length - 1) {
          state.haeppchenIndex += 1;
        } else {
          showToast("Alle Haeppchen dieser Ansicht abgeschlossen!");
        }
        renderHaeppchen();
        renderHeute();
      });
    }
    const quizBtn = container.querySelector("#haeppchenQuizBtn");
    if (quizBtn) {
      quizBtn.addEventListener("click", () => {
        initQuizSession(item.related_question_ids);
        switchTab("quiz");
      });
    }
    container.querySelector("#haeppchenPrevBtn").addEventListener("click", () => {
      if (state.haeppchenIndex > 0) {
        state.haeppchenIndex -= 1;
        state.haeppchenRevealed = false;
        renderHaeppchen();
      }
    });
    container.querySelector("#haeppchenNextBtn").addEventListener("click", () => {
      if (state.haeppchenIndex < list.length - 1) {
        state.haeppchenIndex += 1;
        state.haeppchenRevealed = false;
        renderHaeppchen();
      }
    });
  }

  function bindPoolControls(container) {
    bindOriginFilterBar(container);
    container.querySelectorAll("[data-pool-status]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.poolStatusFilter = btn.getAttribute("data-pool-status");
        state.haeppchenIndex = 0;
        state.haeppchenRevealed = false;
        renderHaeppchen();
      });
    });
    const sel = container.querySelector("#haeppchenSubjectSel");
    if (sel) sel.addEventListener("change", (e) => {
      state.poolAllSubjects = false;
      selectSubject(e.target.value);
    });

    const allSubjBtn = container.querySelector("#poolAllSubjToggle");
    if (allSubjBtn) {
      allSubjBtn.addEventListener("click", () => {
        state.poolAllSubjects = !state.poolAllSubjects;
        state.haeppchenIndex = 0;
        state.haeppchenRevealed = false;
        renderHaeppchen();
      });
    }

    const search = container.querySelector("#poolSearchInput");
    if (search) {
      search.addEventListener("input", (e) => {
        state.poolSearch = e.target.value;
        state.haeppchenIndex = 0;
        state.haeppchenRevealed = false;
        const pos = e.target.selectionStart || 0;
        renderHaeppchen();
        const nextInput = document.getElementById("poolSearchInput");
        if (nextInput) {
          nextInput.focus();
          nextInput.setSelectionRange(pos, pos);
        }
      });
    }

    container.querySelectorAll("[data-pview]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.poolView = btn.getAttribute("data-pview");
        renderHaeppchen();
      });
    });

    const ltBtn = container.querySelector("#poolLongtermToggle");
    if (ltBtn) {
      ltBtn.addEventListener("click", () => {
        state.poolFilterLongtermOnly = !state.poolFilterLongtermOnly;
        state.haeppchenIndex = 0;
        state.haeppchenRevealed = false;
        renderHaeppchen();
      });
    }
  }

  /* ===================== INTERAKTIVER OFFLINE IHK PRAXIS-TRAINER ===================== */
  const RESISTOR_COLORS = [
    { name: "Schwarz", digit: 0, mult: 1, hex: "#1E293B" },
    { name: "Braun", digit: 1, mult: 10, hex: "#78350F" },
    { name: "Rot", digit: 2, mult: 100, hex: "#DC2626" },
    { name: "Orange", digit: 3, mult: 1000, hex: "#EA580C" },
    { name: "Gelb", digit: 4, mult: 10000, hex: "#EAB308" },
    { name: "Gruen", digit: 5, mult: 100000, hex: "#16A34A" },
    { name: "Blau", digit: 6, mult: 1000000, hex: "#2563EB" },
    { name: "Violett", digit: 7, mult: 10000000, hex: "#7C3AED" },
    { name: "Grau", digit: 8, mult: 1, hex: "#64748B" },
    { name: "Weiss", digit: 9, mult: 1, hex: "#F8FAFC" },
  ];

  const E12_PAIRS = [
    [1, 0], [1, 2], [1, 5], [1, 8], [2, 2], [2, 7],
    [3, 3], [3, 9], [4, 7], [5, 6], [6, 8], [8, 2],
  ];

  function pickRandom(arr) {
    return arr[Math.floor(Math.random() * arr.length)];
  }

  function formatOhmValue(val) {
    if (val >= 1000000) {
      const m = Math.round((val / 1000000) * 100) / 100;
      return String(m).replace(".", ",") + " MOhm";
    }
    if (val >= 1000) {
      const k = Math.round((val / 1000) * 100) / 100;
      return String(k).replace(".", ",") + " kOhm";
    }
    return String(Math.round(val * 100) / 100).replace(".", ",") + " Ohm";
  }

  function parseOhmInput(raw) {
    const clean = String(raw || "")
      .toLowerCase()
      .replace(/ohm|Ω/g, "")
      .replace(/,/g, ".")
      .replace(/\s+/g, "");
    const m = clean.match(/^(\d+(?:\.\d+)?)(k|m)?$/);
    if (!m) return NaN;
    let num = Number(m[1]);
    if (m[2] === "k") num *= 1000;
    else if (m[2] === "m") num *= 1000000;
    return num;
  }

  function buildResistorSvg(b1Hex, b2Hex, b3Hex, tolHex, ariaText) {
    return `
      <svg viewBox="0 0 320 100" role="img" aria-label="${escapeHtml(ariaText)}">
        <line x1="12" y1="50" x2="68" y2="50" stroke="#94A3B8" stroke-width="6" stroke-linecap="round"/>
        <line x1="252" y1="50" x2="308" y2="50" stroke="#94A3B8" stroke-width="6" stroke-linecap="round"/>
        <rect x="68" y="22" width="184" height="56" rx="18" fill="#E7D3AD" stroke="#94A3B8" stroke-width="2"/>
        <rect x="92" y="22" width="16" height="56" fill="${b1Hex}"/>
        <rect x="124" y="22" width="16" height="56" fill="${b2Hex}"/>
        <rect x="156" y="22" width="16" height="56" fill="${b3Hex}"/>
        <rect x="208" y="22" width="16" height="56" fill="${tolHex}"/>
      </svg>
    `;
  }

  function generateTrainerTask(domain) {
    const dom = domain || state.trainerDomain || "et";
    state.trainerDomain = dom;
    state.trainerUserAnswer = "";
    state.trainerSubmitted = false;
    state.trainerIsCorrect = false;
    state.trainerFeedback = "";

    if (dom === "resistor") {
      const pair = pickRandom(E12_PAIRS);
      const multIdx = pickRandom([0, 1, 2, 3, 4]);
      const tolOpt = pickRandom([
        { name: "Gold", pct: "5 %", hex: "#D97706" },
        { name: "Silber", pct: "10 %", hex: "#94A3B8" },
      ]);
      const c1 = RESISTOR_COLORS[pair[0]];
      const c2 = RESISTOR_COLORS[pair[1]];
      const c3 = RESISTOR_COLORS[multIdx];
      const ohmVal = (c1.digit * 10 + c2.digit) * c3.mult;
      const aria = `4-Ring-Widerstand mit den Ringen ${c1.name}, ${c2.name}, ${c3.name}, ${tolOpt.name}`;
      state.trainerTask = {
        domain: "resistor",
        title: "4-Ring-Widerstandsfarbcode ablesen",
        prompt: `Bestimme den Widerstandswert (z. B. 390 oder 4,7k) fuer die Farbringe: ${c1.name} - ${c2.name} - ${c3.name} - ${tolOpt.name} (${tolOpt.pct}).`,
        placeholder: "z. B. 4,7k oder 4700",
        svgHtml: buildResistorSvg(c1.hex, c2.hex, c3.hex, tolOpt.hex, aria),
        type: "ohm",
        expectedNum: ohmVal,
        solutionText: `${formatOhmValue(ohmVal)} (+/- ${tolOpt.pct}): Ring 1 (${c1.name}) = ${c1.digit}, Ring 2 (${c2.name}) = ${c2.digit}, Ring 3 (${c3.name}) = x 10^${multIdx} = ${ohmVal} Ohm.`,
      };
      return;
    }

    if (dom === "it") {
      const mode = Math.floor(Math.random() * 4);
      if (mode === 0) {
        const val = 10 + Math.floor(Math.random() * 240);
        const bin = val.toString(2).padStart(8, "0");
        state.trainerTask = {
          domain: "it",
          title: "Dezimal nach Dual (8-Bit Byte)",
          prompt: `Wandle die Dezimalzahl ${val} in ein 8-Bit-Dualwort (Binaer, mit oder ohne Leerzeichen nach 4 Bit) um.`,
          placeholder: "z. B. 10101100",
          type: "exact_bin",
          expectedStr: bin,
          solutionText: `${val} = ${bin.slice(0, 4)} ${bin.slice(4)} (Stellenwerte 128, 64, 32, 16, 8, 4, 2, 1 aufsummieren).`,
        };
      } else if (mode === 1) {
        const val = 16 + Math.floor(Math.random() * 239);
        const bin = val.toString(2).padStart(8, "0");
        const hex = val.toString(16).toUpperCase().padStart(2, "0");
        state.trainerTask = {
          domain: "it",
          title: "Dual nach Hexadezimal (Nibble-Trick)",
          prompt: `Wandle das 8-Bit-Dualwort ${bin.slice(0, 4)} ${bin.slice(4)} zweistellig in Hexadezimal (ohne 0x) um.`,
          placeholder: "z. B. 7F oder A4",
          type: "exact_hex",
          expectedStr: hex,
          solutionText: `0x${hex} (linkes Nibble ${bin.slice(0, 4)} = ${parseInt(bin.slice(0, 4), 2).toString(16).toUpperCase()}, rechtes Nibble ${bin.slice(4)} = ${parseInt(bin.slice(4), 2).toString(16).toUpperCase()}).`,
        };
      } else if (mode === 2) {
        const cidr = pickRandom([24, 25, 26, 27, 28, 29, 30]);
        const hosts = Math.pow(2, 32 - cidr) - 2;
        state.trainerTask = {
          domain: "it",
          title: "IPv4-Subnetting: Nutzbare Hosts",
          prompt: `Wie viele nutzbare Host-Adressen hat ein IPv4-Subnetz mit CIDR /${cidr}?`,
          placeholder: "Anzahl Hosts (Zahl)",
          type: "number",
          expectedNum: hosts,
          tol: 0.01,
          solutionText: `${hosts} Hosts: Bei /${cidr} bleiben ${32 - cidr} Host-Bits -> 2^${32 - cidr} - 2 = ${hosts} (abzueglich Netz-ID und Broadcast).`,
        };
      } else {
        const cidr = pickRandom([25, 26, 27, 28, 29, 30]);
        const hostBits = 32 - cidr;
        const lastOctet = 256 - Math.pow(2, hostBits);
        state.trainerTask = {
          domain: "it",
          title: "IPv4-Subnetting: Subnetzmaske",
          prompt: `Wie lautet das letzte Oktett X der Subnetzmaske 255.255.255.X bei CIDR /${cidr}?`,
          placeholder: "z. B. 192 oder 240",
          type: "number",
          expectedNum: lastOctet,
          tol: 0.01,
          solutionText: `255.255.255.${lastOctet}: ${cidr - 24} Netzbits im 4. Oktett ergeben 256 - 2^${hostBits} = ${lastOctet}.`,
        };
      }
      return;
    }

    // Default: Elektrotechnik ("et")
    const mode = Math.floor(Math.random() * 5);
    if (mode === 0) {
      const r = pickRandom([12, 24, 40, 60, 80, 120]);
      const i = pickRandom([0.1, 0.2, 0.25, 0.5, 1.5, 2]);
      const u = Math.round(r * i * 100) / 100;
      state.trainerTask = {
        domain: "et",
        title: "Ohmsches Gesetz (U = R * I)",
        prompt: `Durch einen Widerstand R = ${r} Ohm fliesst ein Strom I = ${String(i).replace(".", ",")} A. Berechne die Spannung U in Volt.`,
        placeholder: "Spannung in V (Zahl)",
        type: "number",
        expectedNum: u,
        tol: 0.05,
        solutionText: `U = R * I = ${r} Ohm * ${String(i).replace(".", ",")} A = ${String(u).replace(".", ",")} V.`,
      };
    } else if (mode === 1) {
      const pairs = [
        { l: 28, A: 1.5 },
        { l: 42, A: 1.5 },
        { l: 35, A: 2.5 },
        { l: 70, A: 2.5 },
        { l: 56, A: 4.0 },
      ];
      const p = pickRandom(pairs);
      const rl = Math.round(((2 * p.l) / (56 * p.A)) * 1000) / 1000;
      state.trainerTask = {
        domain: "et",
        title: "Leiterwiderstand Cu (Einphasenleitung)",
        prompt: `Eine einphasige Kupferleitung (kappa = 56) hat eine einfache Laenge l = ${p.l} m und Querschnitt A = ${String(p.A).replace(".", ",")} mm^2. Berechne R_L (Hin- und Rueckleitung) in Ohm.`,
        placeholder: "Widerstand in Ohm (z. B. 0,67)",
        type: "number",
        expectedNum: rl,
        tol: 0.03,
        solutionText: `R_L = (2 * l) / (kappa * A) = (2 * ${p.l}) / (56 * ${String(p.A).replace(".", ",")}) = ${String(rl).replace(".", ",")} Ohm.`,
      };
    } else if (mode === 2) {
      const ls = pickRandom([
        { label: "B10", ia: 50 },
        { label: "B16", ia: 80 },
        { label: "C10", ia: 100 },
        { label: "C16", ia: 160 },
      ]);
      const zsMax = Math.round((230 / ls.ia) * 100) / 100;
      state.trainerTask = {
        domain: "et",
        title: "Abschaltbedingung Schleifenimpedanz",
        prompt: `Ein 230-V-Stromkreis ist mit einem LS-Schalter ${ls.label} abgesichert. Berechne die theoretisch max. zulaessige Schleifenimpedanz Z_S = U_0 / I_a (ohne Sicherheitsfaktor) in Ohm.`,
        placeholder: "Z_S in Ohm (z. B. 2,88)",
        type: "number",
        expectedNum: zsMax,
        tol: 0.05,
        solutionText: `Fuer ${ls.label} liegt I_a bei ${ls.ia} A -> Z_S = 230 V / ${ls.ia} A = ${String(zsMax).replace(".", ",")} Ohm.`,
      };
    } else if (mode === 3) {
      const rK = pickRandom([10, 22, 47, 100]);
      const cUf = pickRandom([10, 100, 200]);
      const tauS = Math.round((rK * 1000 * cUf * 1e-6) * 100) / 100;
      const fullS = Math.round(5 * tauS * 100) / 100;
      state.trainerTask = {
        domain: "et",
        title: "RC-Zeitkonstante (5 * tau Regel)",
        prompt: `Ein Kondensator C = ${cUf} uF laedt ueber R = ${rK} kOhm. Nach wie vielen Sekunden (5 * tau) ist er praktisch vollstaendig geladen?`,
        placeholder: "Zeit in Sekunden (Zahl)",
        type: "number",
        expectedNum: fullS,
        tol: 0.05,
        solutionText: `tau = R * C = ${rK} kOhm * ${cUf} uF = ${String(tauS).replace(".", ",")} s -> 5 * tau = ${String(fullS).replace(".", ",")} s.`,
      };
    } else {
      const opt = pickRandom([
        { u: 24, c: 20, p: 320, t: 1.5 },
        { u: 48, c: 25, p: 600, t: 2.0 },
        { u: 48, c: 20, p: 480, t: 2.0 },
        { u: 24, c: 15, p: 180, t: 2.0 },
      ]);
      state.trainerTask = {
        domain: "et",
        title: "USV-Energiebilanz (Grundformel ohne Verluste)",
        prompt: `Eine USV-Batteriebank hat U = ${opt.u} V und C = ${opt.c} Ah bei Last P = ${opt.p} W (Verluste vernachlaessigt: eta=1, DoD=1). Wie viele Stunden haelt sie?`,
        placeholder: "Zeit in Stunden (z. B. 1,5)",
        type: "number",
        expectedNum: opt.t,
        tol: 0.05,
        solutionText: `W = ${opt.u} V * ${opt.c} Ah = ${opt.u * opt.c} Wh -> t = ${opt.u * opt.c} Wh / ${opt.p} W = ${String(opt.t).replace(".", ",")} h.`,
      };
    }
  }

  function submitTrainerAnswer(rawInput) {
    const t = state.trainerTask;
    if (!t || state.trainerSubmitted) return;
    const raw = String(rawInput || "").trim();
    if (!raw) {
      showToast("Bitte zuerst eine Antwort eingeben.");
      return;
    }
    state.trainerUserAnswer = raw;
    let ok = false;
    if (t.type === "ohm") {
      const parsed = parseOhmInput(raw);
      ok = Number.isFinite(parsed) && Math.abs(parsed - t.expectedNum) <= Math.max(0.5, t.expectedNum * 0.02);
    } else if (t.type === "exact_bin") {
      const norm = raw.replace(/\s+/g, "");
      ok = norm === t.expectedStr;
    } else if (t.type === "exact_hex") {
      const norm = raw.replace(/^0x/i, "").replace(/\s+/g, "").toUpperCase().padStart(2, "0");
      ok = norm === t.expectedStr;
    } else {
      const num = Number(raw.replace(/,/g, ".").replace(/[^0-9.\-]/g, ""));
      ok = Number.isFinite(num) && Math.abs(num - t.expectedNum) <= Math.max(t.tol || 0.02, Math.abs(t.expectedNum) * 0.02);
    }

    state.trainerSubmitted = true;
    state.trainerIsCorrect = ok;
    state.trainerFeedback = t.solutionText;
    state.trainerStats.solved += 1;
    if (ok) {
      state.trainerStats.correct += 1;
      state.trainerStats.streak += 1;
      state.progress = SM2.updateStreak(state.progress, todayIso());
      state.progress = SM2.recordDailyReview(state.progress, todayIso());
      saveProgress();
      renderHeute();
    } else {
      state.trainerStats.streak = 0;
    }
    renderPruefung();
  }

  /* ===================== TAB 5: PRUEFUNG, TRAINER & AUDIO ===================== */
  function ihkGrade(pct) {
    if (pct >= 92) return "1 (sehr gut)";
    if (pct >= 81) return "2 (gut)";
    if (pct >= 67) return "3 (befriedigend)";
    if (pct >= 50) return "4 (ausreichend)";
    if (pct >= 30) return "5 (mangelhaft)";
    return "6 (ungenuegend)";
  }

  function startExam() {
    const active = getActiveSubject();
    if (!active) return;

    let rawPool = [];
    let label = active.short_title;
    let sourceCode = active.subject_code;
    let noCalc = active.no_calculator;

    const originSuffix =
      state.originFilter === "gemini"
        ? " · Nur Gemini"
        : state.originFilter === "betrieb"
        ? " · Nur Betrieb"
        : state.originFilter === "schule"
        ? " · Nur Schule"
        : " · Alle Quellen";

    if (state.examSource === "longterm") {
      rawPool = getAllQuestions().filter((q) => isQuestionInLongtermPool(q) && matchesOriginFilter(q) && q.mc_options && q.mc_options.length === 4);
      label = `IHK-Pruefungspool (AP1/AP2 + Gepinnt${originSuffix})`;
      sourceCode = "IHK-POOL";
      noCalc = false;
    } else if (state.examSource === "all") {
      rawPool = getAllQuestions().filter((q) => matchesOriginFilter(q) && q.mc_options && q.mc_options.length === 4);
      label = `Gesamt-Mix (${state.originFilter === "all" ? "alle Faecher" : state.originFilter === "gemini" ? "Nur Gemini" : state.originFilter === "betrieb" ? "Nur Betrieb" : "Nur Schule"})`;
      sourceCode = "GESAMT-MIX";
      noCalc = false;
    } else {
      rawPool = (active.questions || [])
        .map((q) => Object.assign({ origin: q.origin || active.origin || "schule", origin_label: q.origin_label || active.origin_label || "Schule" }, q))
        .filter((q) => matchesOriginFilter(q) && q.mc_options && q.mc_options.length === 4);
    }

    const pool = shuffleArray(rawPool).slice(0, state.examCount);
    const items = pool.map((q) => ({
      question: q,
      options: shuffleArray(q.mc_options_html.map((h, i) => ({ html: h, isCorrect: q.mc_correct_indices.includes(i) }))),
      selected: new Set(),
    }));
    clearInterval(state.examTimerId);
    state.exam = {
      subjectCode: sourceCode,
      subjectTitle: label,
      noCalculator: noCalc,
      items: items,
      secondsLeft: Math.max(300, items.length * 90),
      finished: false,
      result: null,
      weakTopics: [],
    };
    state.examTimerId = setInterval(() => {
      if (!state.exam || state.exam.finished) {
        clearInterval(state.examTimerId);
        return;
      }
      state.exam.secondsLeft -= 1;
      const timerEl = document.getElementById("examTimerVal");
      if (timerEl) timerEl.textContent = formatTimer(state.exam.secondsLeft);
      if (state.exam.secondsLeft <= 0) {
        finishExam();
      }
    }, 1000);
    renderPruefung();
  }

  function finishExam() {
    if (!state.exam || state.exam.finished) return;
    clearInterval(state.examTimerId);
    let correct = 0;
    const missedByTopic = new Map();

    for (const item of state.exam.items) {
      const expected = item.options.map((o, i) => (o.isCorrect ? i : -1)).filter((i) => i >= 0);
      const ok = expected.length === item.selected.size && expected.every((p) => item.selected.has(p));
      if (ok) {
        correct += 1;
      } else {
        const tid = item.question.topic_id || "Allgemein";
        const prev = missedByTopic.get(tid) || { topic_id: tid, missed: 0, default_lt: Boolean(item.question.is_longterm_pool) };
        prev.missed += 1;
        missedByTopic.set(tid, prev);
      }
    }

    const total = state.exam.items.length || 1;
    const pct = Math.round((correct / total) * 100);
    const grade = ihkGrade(pct);
    state.exam.finished = true;
    state.exam.result = { correct, total, pct, grade };
    state.exam.weakTopics = Array.from(missedByTopic.values()).sort((a, b) => b.missed - a.missed);

    state.progress.exam_history.unshift({
      exam_id: `EX-${Date.now()}`,
      subject_code: state.exam.subjectCode,
      score_pct: pct,
      grade: grade,
      correct: correct,
      total: total,
      finished_at: new Date().toISOString(),
    });
    state.progress.exam_history = state.progress.exam_history.slice(0, 100);
    state.progress = SM2.updateStreak(state.progress, todayIso());
    state.progress = SM2.recordDailyReview(state.progress, todayIso());
    saveProgress();
    renderPruefung();
    renderHeute();
  }

  function formatTimer(sec) {
    const s = Math.max(0, sec);
    const m = String(Math.floor(s / 60)).padStart(2, "0");
    const r = String(s % 60).padStart(2, "0");
    return `${m}:${r}`;
  }

  function stopAudio() {
    state.audioPlaying = false;
    if ("speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
  }

  function playNextAudioCard() {
    if (!state.audioPlaying || !("speechSynthesis" in window)) return;
    const qs = getQuestionsForCurrentScope();
    if (!qs.length || state.audioIndex >= qs.length) {
      stopAudio();
      renderPruefung();
      return;
    }
    const q = qs[state.audioIndex];
    const utter = new SpeechSynthesisUtterance(
      `Frage ${state.audioIndex + 1}. ${q.speech_prompt}. Kurze Pause zum Nachdenken. ${q.speech_answer}`
    );
    utter.lang = "de-DE";
    utter.rate = 1.0;
    utter.onend = () => {
      if (!state.audioPlaying) return;
      state.audioIndex += 1;
      renderPruefung();
      setTimeout(playNextAudioCard, 900);
    };
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utter);
  }

  function renderPruefung() {
    const container = document.getElementById("tab-pruefung");
    const active = getActiveSubject();
    if (!container || !active) return;

    const viewSwitchHtml = `
      <div class="filter-bar no-print">
        <button type="button" class="chip ${state.pruefungView === "exam" ? "is-active" : ""}" data-pview5="exam">Pruefungssimulation</button>
        <button type="button" class="chip ${state.pruefungView === "trainer" ? "is-active" : ""}" data-pview5="trainer">IHK Praxis-Trainer (Endlos-Drill)</button>
        <button type="button" class="chip ${state.pruefungView === "audio" ? "is-active" : ""}" data-pview5="audio">Audio-Walk</button>
      </div>
    `;

    const bindView5Switch = () => {
      container.querySelectorAll("[data-pview5]").forEach((btn) => {
        btn.addEventListener("click", () => {
          state.pruefungView = btn.getAttribute("data-pview5");
          if (state.pruefungView === "trainer" && !state.trainerTask) {
            generateTrainerTask(state.trainerDomain);
          }
          renderPruefung();
        });
      });
    };

    if (state.pruefungView === "trainer") {
      if (!state.trainerTask) generateTrainerTask(state.trainerDomain);
      const t = state.trainerTask;
      const accuracy = state.trainerStats.solved
        ? Math.round((state.trainerStats.correct / state.trainerStats.solved) * 100)
        : 0;
      container.innerHTML = `
        ${viewSwitchHtml}
        <div class="card">
          <div class="section-header">
            <div>
              <h2>Interaktiver IHK Praxis-Trainer</h2>
              <p class="muted">Zufallsgenerierte Rechen- und Praxisaufgaben mit Sofort-Pruefung fuer Kopf und Schmierblatt.</p>
            </div>
            <div class="badge-row">
              <span class="badge badge-accent num">Serie: ${state.trainerStats.streak}</span>
              <span class="badge num">${state.trainerStats.correct}/${state.trainerStats.solved} (${accuracy}%)</span>
            </div>
          </div>

          <div class="filter-bar">
            <button type="button" class="chip ${state.trainerDomain === "et" ? "is-active" : ""}" data-tdom="et">Elektrotechnik-Rechnen</button>
            <button type="button" class="chip ${state.trainerDomain === "it" ? "is-active" : ""}" data-tdom="it">Dual / Hex / IPv4</button>
            <button type="button" class="chip ${state.trainerDomain === "resistor" ? "is-active" : ""}" data-tdom="resistor">4-Ring-Widerstand (SVG)</button>
          </div>

          <div class="structure-box">
            <span class="badge">${escapeHtml(t.title)}</span>
            <p style="margin:10px 0 0;font-weight:600">${escapeHtml(t.prompt)}</p>
            ${t.svgHtml ? `<div class="trainer-svg-wrap">${t.svgHtml}<span class="muted">Farben von links nach rechts ablesen</span></div>` : ""}
          </div>

          <div class="trainer-answer-grid">
            <input type="text" id="trainerInput" class="search-input" placeholder="${escapeHtml(t.placeholder || "Ergebnis eingeben...")}" value="${escapeHtml(state.trainerUserAnswer)}" ${state.trainerSubmitted ? "disabled" : ""}>
            ${state.trainerSubmitted
              ? `<button type="button" class="btn btn-primary" id="trainerNextBtn">Naechste Aufgabe</button>`
              : `<button type="button" class="btn btn-primary" id="trainerCheckBtn">Ergebnis pruefen</button>`}
          </div>

          ${state.trainerSubmitted ? `
            <div class="feedback-box ${state.trainerIsCorrect ? "is-correct" : "is-wrong"}">
              <strong>${state.trainerIsCorrect ? "Richtig gerechnet!" : "Knapp daneben."}</strong>
              <p style="margin:6px 0 0">${escapeHtml(state.trainerFeedback)}</p>
            </div>
          ` : ""}
        </div>
      `;
      bindView5Switch();
      container.querySelectorAll("[data-tdom]").forEach((btn) => {
        btn.addEventListener("click", () => {
          generateTrainerTask(btn.getAttribute("data-tdom"));
          renderPruefung();
        });
      });
      const tInput = container.querySelector("#trainerInput");
      if (tInput) {
        tInput.addEventListener("input", (e) => {
          state.trainerUserAnswer = e.target.value;
        });
        tInput.addEventListener("keydown", (e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            submitTrainerAnswer(tInput.value);
          }
        });
      }
      const tCheck = container.querySelector("#trainerCheckBtn");
      if (tCheck && tInput) tCheck.addEventListener("click", () => submitTrainerAnswer(tInput.value));
      const tNext = container.querySelector("#trainerNextBtn");
      if (tNext) {
        tNext.addEventListener("click", () => {
          generateTrainerTask(state.trainerDomain);
          renderPruefung();
        });
      }
      return;
    }

    const audioCardHtml = `
      <div class="card no-print">
        <div class="section-header">
          <div>
            <h2>Audio-Walk-Mode</h2>
            <p class="muted">Liest Fragen und Musterantworten aus deinem aktuellen Lernbereich unterwegs vor.</p>
          </div>
          <span class="badge num">${state.audioPlaying ? `Aktiv · Frage ${state.audioIndex + 1}` : "Bereit"}</span>
        </div>
        <div class="btn-row">
          ${state.audioPlaying
            ? `<button type="button" class="btn btn-secondary" id="audioStopBtn">Audio stoppen</button>`
            : `<button type="button" class="btn btn-primary" id="audioStartBtn">Audio-Session starten</button>`}
        </div>
      </div>
    `;

    if (state.pruefungView === "audio") {
      container.innerHTML = `${viewSwitchHtml}${audioCardHtml}`;
      bindView5Switch();
      const aStart = container.querySelector("#audioStartBtn");
      if (aStart) {
        aStart.addEventListener("click", () => {
          if (!("speechSynthesis" in window)) {
            showToast("Sprachausgabe wird von diesem Browser nicht unterstuetzt.");
            return;
          }
          state.audioPlaying = true;
          state.audioIndex = 0;
          renderPruefung();
          playNextAudioCard();
        });
      }
      const aStop = container.querySelector("#audioStopBtn");
      if (aStop) {
        aStop.addEventListener("click", () => {
          stopAudio();
          renderPruefung();
        });
      }
      return;
    }

    if (!state.exam) {
      const historyRows = (state.progress.exam_history || []).slice(0, 6).map(
        (h) => `<li><strong>${escapeHtml(h.subject_code)}</strong>: <span class="num">${Number(h.correct)}/${Number(h.total)} (${Number(h.score_pct)}%)</span> - Note ${escapeHtml(h.grade)}</li>`
      ).join("");

      container.innerHTML = `
        ${viewSwitchHtml}
        <div class="card">
          <div class="section-header">
            <div>
              <h2>Uebungs-Klassenarbeit & IHK-Pruefung</h2>
              <p class="muted">Waehle Stoffbereich und Umfang. Auswertung erfolgt nach offiziellem IHK-Notenschluessel (1 bis 6).</p>
            </div>
            ${active.no_calculator && state.examSource === "subject" ? '<span class="badge badge-warn">Ohne Taschenrechner</span>' : '<span class="badge">IHK-Notenschluessel</span>'}
          </div>
          <div class="filter-bar">
            <button type="button" class="chip ${state.examSource === "subject" ? "is-active" : ""}" data-exsrc="subject">${escapeHtml(active.short_title)}</button>
            <button type="button" class="chip ${state.examSource === "longterm" ? "is-active" : ""}" data-exsrc="longterm">IHK-Pruefungspool</button>
            <button type="button" class="chip ${state.examSource === "all" ? "is-active" : ""}" data-exsrc="all">Gesamt-Mix</button>
          </div>
          ${renderOriginFilterBar()}
          <div class="filter-bar">
            <button type="button" class="chip ${state.examCount === 10 ? "is-active" : ""}" data-excnt="10">10 Fragen</button>
            <button type="button" class="chip ${state.examCount === 20 ? "is-active" : ""}" data-excnt="20">20 Fragen</button>
            <button type="button" class="chip ${state.examCount === 30 ? "is-active" : ""}" data-excnt="30">30 Fragen</button>
          </div>
          <div class="btn-row">
            <button type="button" class="btn btn-primary" id="startExamBtn">Pruefung jetzt starten</button>
          </div>
          ${historyRows ? `<div style="margin-top:18px"><h3>Letzte Ergebnisse</h3><ul style="margin:8px 0 0;padding-left:20px">${historyRows}</ul></div>` : ""}
        </div>
        ${audioCardHtml}
      `;
      bindView5Switch();
      bindOriginFilterBar(container);
      container.querySelectorAll("[data-exsrc]").forEach((b) => {
        b.addEventListener("click", () => {
          state.examSource = b.getAttribute("data-exsrc");
          renderPruefung();
        });
      });
      container.querySelectorAll("[data-excnt]").forEach((b) => {
        b.addEventListener("click", () => {
          state.examCount = Number(b.getAttribute("data-excnt")) || 10;
          renderPruefung();
        });
      });
      container.querySelector("#startExamBtn").addEventListener("click", startExam);
    } else {
      const ex = state.exam;
      const letters = ["A", "B", "C", "D"];
      const weakAnalysisHtml = ex.finished && ex.weakTopics && ex.weakTopics.length ? `
        <div class="card no-print">
          <h3>Themen-Analyse: Diese Themen fuer spaetere Pruefungen merken</h3>
          <p class="muted">Themen mit Fehlern kannst du direkt in deinen IHK-Pruefungspool pinnen.</p>
          <div style="margin-top:10px">
            ${ex.weakTopics.map((wt) => {
              const inPool = SM2.isTopicInLongtermPool(state.progress, wt.topic_id, wt.default_lt);
              return `
                <div class="weak-topic-row">
                  <span><strong>${escapeHtml(wt.topic_id)}</strong> (${wt.missed} Fehler)</span>
                  <button type="button" class="pin-btn ${inPool ? "is-pinned" : ""}" data-exam-pin="${escapeHtml(wt.topic_id)}" data-def-lt="${wt.default_lt ? "1" : "0"}">
                    ${BOOKMARK_SVG}
                    <span>${inPool ? "Im Pruefungspool" : "In Pruefungspool pinnen"}</span>
                  </button>
                </div>
              `;
            }).join("")}
          </div>
        </div>
      ` : "";

      const itemsHtml = ex.items.map((item, idx) => {
        const isMulti = (item.question.mc_correct_indices || []).length > 1;
        const hasSteps = Array.isArray(item.question.solution_steps_html) && item.question.solution_steps_html.length > 0;
        const optsHtml = item.options.map((opt, pos) => {
          let cls = "mc-option";
          if (ex.finished) {
            if (opt.isCorrect) cls += " is-correct";
            else if (item.selected.has(pos)) cls += " is-wrong";
          } else if (item.selected.has(pos)) {
            cls += " is-selected";
          }
          return `
            <button type="button" class="${cls}" data-ex-item="${idx}" data-ex-opt="${pos}" ${ex.finished ? "disabled" : ""}>
              <span class="mc-letter">${letters[pos]}</span>
              <span>${opt.html}</span>
            </button>
          `;
        }).join("");

        return `
          <div class="card">
            <div class="subject-head">
              <div class="badge-row">
                <span class="badge num">Aufgabe ${idx + 1} / ${ex.items.length}</span>
                ${renderOriginBadge(item.question)}
              </div>
              <span class="badge">${isMulti ? "Mehrere Antworten" : "Single Choice"}</span>
            </div>
            <h3 style="margin-top:10px">${item.question.flashcard_front_html}</h3>
            <div class="mc-list">${optsHtml}</div>
            ${ex.finished ? `<p class="muted"><strong>Erklaerung:</strong> ${item.question.mc_explanation_html}</p>` : ""}
            ${ex.finished && hasSteps ? `
              <details class="details-box">
                <summary>Rechenweg / Loesungsschritte</summary>
                <ol>${item.question.solution_steps_html.map((s) => `<li>${stripStepPrefixHtml(s)}</li>`).join("")}</ol>
              </details>
            ` : ""}
          </div>
        `;
      }).join("");

      container.innerHTML = `
        ${viewSwitchHtml}
        <div class="card">
          <div class="section-header">
            <div>
              <h2>Pruefung: ${escapeHtml(ex.subjectTitle)}</h2>
              ${ex.finished
                ? `<p class="muted">Ergebnis: <strong>${ex.result.correct}/${ex.result.total} (${ex.result.pct}%)</strong> · IHK-Note: <strong>${escapeHtml(ex.result.grade)}</strong></p>`
                : `<p class="muted">${ex.noCalculator ? "Ohne Taschenrechner bearbeiten." : "Alle Aufgaben pruefen und abgeben."}</p>`}
            </div>
            <span class="badge badge-accent timer-display" id="examTimerVal">${formatTimer(ex.secondsLeft)}</span>
          </div>
          <div class="btn-row no-print">
            ${ex.finished
              ? `<button type="button" class="btn btn-primary" id="newExamBtn">Neue Pruefung</button>
                 <button type="button" class="btn btn-secondary" id="backExamBtn">Konfiguration</button>
                 <button type="button" class="btn btn-secondary" id="printExamBtn">Drucken / PDF</button>`
              : `<button type="button" class="btn btn-primary" id="finishExamBtn">Pruefung abgeben & auswerten</button>
                 <button type="button" class="btn btn-ghost" id="cancelExamBtn">Abbrechen</button>`}
          </div>
        </div>
        ${weakAnalysisHtml}
        ${itemsHtml}
        ${audioCardHtml}
      `;
      bindView5Switch();

      container.querySelectorAll("[data-exam-pin]").forEach((btn) => {
        btn.addEventListener("click", () => {
          handleToggleTopicPool(btn.getAttribute("data-exam-pin"), btn.getAttribute("data-def-lt") === "1");
        });
      });
      container.querySelectorAll("[data-ex-item]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const itemIdx = Number(btn.getAttribute("data-ex-item"));
          const optPos = Number(btn.getAttribute("data-ex-opt"));
          const item = state.exam.items[itemIdx];
          const isMulti = (item.question.mc_correct_indices || []).length > 1;
          if (isMulti) {
            if (item.selected.has(optPos)) item.selected.delete(optPos);
            else item.selected.add(optPos);
          } else {
            item.selected = new Set([optPos]);
          }
          renderPruefung();
        });
      });
      const finBtn = container.querySelector("#finishExamBtn");
      if (finBtn) finBtn.addEventListener("click", finishExam);
      const cancelBtn = container.querySelector("#cancelExamBtn");
      if (cancelBtn) {
        cancelBtn.addEventListener("click", () => {
          clearInterval(state.examTimerId);
          state.exam = null;
          renderPruefung();
        });
      }
      const newBtn = container.querySelector("#newExamBtn");
      if (newBtn) newBtn.addEventListener("click", startExam);
      const backBtn = container.querySelector("#backExamBtn");
      if (backBtn) {
        backBtn.addEventListener("click", () => {
          state.exam = null;
          renderPruefung();
        });
      }
      const printBtn = container.querySelector("#printExamBtn");
      if (printBtn) printBtn.addEventListener("click", () => window.print());
    }

    const aStart = container.querySelector("#audioStartBtn");
    if (aStart) {
      aStart.addEventListener("click", () => {
        if (!("speechSynthesis" in window)) {
          showToast("Sprachausgabe wird von diesem Browser nicht unterstuetzt.");
          return;
        }
        state.audioPlaying = true;
        state.audioIndex = 0;
        renderPruefung();
        playNextAudioCard();
      });
    }
    const aStop = container.querySelector("#audioStopBtn");
    if (aStop) {
      aStop.addEventListener("click", () => {
        stopAudio();
        renderPruefung();
      });
    }
  }

  /* ===================== TOOLS SHEET & BACKUP ===================== */
  function openToolsSheet() {
    const goalSel = document.getElementById("dailyGoalSelect");
    if (goalSel) goalSel.value = String(Number(state.progress.daily_goal) || 20);

    const dl = document.getElementById("appMetaDl");
    if (dl && state.bundle) {
      const poolTopics = getAllHaeppchen().filter((h) => isHaeppchenInLongtermPool(h)).length;
      const schuleQs = Number(state.bundle.summary.schule_questions_count) || 0;
      const betriebQs = Number(state.bundle.summary.betrieb_questions_count) || 0;
      const geminiQs = Number(state.bundle.summary.gemini_questions_count) || 0;
      dl.innerHTML = `
        <dt>Bundle-Hash</dt><dd class="num">${escapeHtml(state.bundle.bundle_hash)}</dd>
        <dt>Faecher / Fragen</dt><dd class="num">${Number(state.bundle.summary.subjects_count)} / ${Number(state.bundle.summary.questions_count)}</dd>
        <dt>Schule / Betrieb / Gemini</dt><dd class="num">${schuleQs} / ${betriebQs} / ${geminiQs} Fr.</dd>
        <dt>Pruefungspool-Themen</dt><dd class="num">${poolTopics} / ${Number(state.bundle.summary.haeppchen_count)}</dd>
        <dt>Netzwerk</dt><dd>${navigator.onLine ? "Online" : "Offline"}</dd>
        <dt>Revision</dt><dd class="num">${Number(state.progress.revision) || 1}</dd>
      `;
    }
    document.getElementById("sheetBackdrop").hidden = false;
    document.getElementById("toolsSheet").hidden = false;
  }

  function closeToolsSheet() {
    document.getElementById("sheetBackdrop").hidden = true;
    document.getElementById("toolsSheet").hidden = true;
  }

  function exportBackup() {
    const payload = JSON.stringify(state.progress, null, 2);
    const blob = new Blob([payload], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `lernhub-backup-${todayIso()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    document.getElementById("backupStatus").textContent = "Backup erfolgreich heruntergeladen.";
  }

  function importBackupFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || ""));
        state.progress = SM2.mergeProgress(state.progress, parsed);
        saveProgress();
        renderAll();
        document.getElementById("backupStatus").textContent = "Backup geprueft und verlustfrei zusammengefuehrt.";
        showToast("Lernstand erfolgreich gemergt.");
      } catch (err) {
        document.getElementById("backupStatus").textContent = "Import fehlgeschlagen: " + err.message;
      }
    };
    reader.readAsText(file, "utf-8");
  }

  function renderAll() {
    if (!state.bundle) return;
    renderHeute();
    renderKarten();
    renderQuiz();
    renderHaeppchen();
    renderPruefung();
  }

  function bindGlobalEvents() {
    document.querySelectorAll("[data-tab]").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.getAttribute("data-tab")));
    });

    const toggleFocus = () => {
      state.prefs.focusMode = !state.prefs.focusMode;
      savePrefs();
      renderHeute();
      showToast(state.prefs.focusMode ? "Fokus-Modus aktiv." : "Fokus-Modus beendet.");
    };
    document.getElementById("focusToggleBtn").addEventListener("click", toggleFocus);
    document.getElementById("focusSheetBtn").addEventListener("click", toggleFocus);

    document.getElementById("themeToggleBtn").addEventListener("click", () => {
      state.prefs.theme = state.prefs.theme === "dark" ? "light" : "dark";
      savePrefs();
    });

    const dailyGoalEl = document.getElementById("dailyGoalSelect");
    if (dailyGoalEl) {
      dailyGoalEl.addEventListener("change", (e) => {
        const val = Number(e.target.value);
        state.progress.daily_goal = Number.isFinite(val) ? Math.min(100, Math.max(5, val)) : 20;
        saveProgress();
        renderHeute();
        showToast(`Tagesziel auf ${state.progress.daily_goal} gesetzt.`);
      });
    }

    document.getElementById("toolsOpenBtn").addEventListener("click", openToolsSheet);
    document.getElementById("toolsCloseBtn").addEventListener("click", closeToolsSheet);
    document.getElementById("sheetBackdrop").addEventListener("click", closeToolsSheet);

    document.getElementById("exportBackupBtn").addEventListener("click", exportBackup);
    document.getElementById("importBackupInput").addEventListener("change", (e) => {
      importBackupFile(e.target.files && e.target.files[0]);
      e.target.value = "";
    });

    window.addEventListener("online", () => {
      document.getElementById("offlineBadge").textContent = "Online · Offline bereit";
    });
    window.addEventListener("offline", () => {
      document.getElementById("offlineBadge").textContent = "Offline-Modus aktiv";
    });

    window.addEventListener("hashchange", () => {
      const route = parseHashRoute();
      if (route.subject) {
        const subs = getSubjects();
        if (subs.some((s) => s.subject_code === route.subject)) {
          state.selectedSubjectCode = route.subject;
        }
      }
      if (route.tab !== state.activeTab) {
        switchTab(route.tab, { skipHash: true });
      }
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        closeToolsSheet();
        return;
      }
      if (e.target && ["INPUT", "SELECT", "TEXTAREA"].includes(e.target.tagName)) return;

      if (state.activeTab === "karten") {
        if (e.code === "Space") {
          e.preventDefault();
          state.cardFlipped = !state.cardFlipped;
          renderKarten();
        } else if (state.cardFlipped) {
          if (e.key === "1") rateCurrentCard("again");
          else if (e.key === "2") rateCurrentCard("hard");
          else if (e.key === "3") rateCurrentCard("good");
          else if (e.key === "4") rateCurrentCard("easy");
        }
      } else if (state.activeTab === "quiz" && state.quizShuffled) {
        const q = state.quizQueue[state.quizIndex];
        if (!q) return;
        const mapKey = { "1": 0, "2": 1, "3": 2, "4": 3, a: 0, b: 1, c: 2, d: 3 };
        const low = e.key.toLowerCase();
        if (!state.quizSubmitted && Object.prototype.hasOwnProperty.call(mapKey, low)) {
          const pos = mapKey[low];
          const isMulti = (q.mc_correct_indices || []).length > 1;
          if (isMulti) {
            if (state.quizSelected.has(pos)) state.quizSelected.delete(pos);
            else state.quizSelected.add(pos);
          } else {
            state.quizSelected = new Set([pos]);
          }
          renderQuiz();
        } else if (e.key === "Enter") {
          e.preventDefault();
          if (state.quizSubmitted) {
            state.quizIndex += 1;
            prepareQuizQuestion();
            renderQuiz();
          } else {
            submitQuizAnswer();
          }
        }
      }
    });
  }

  async function bootstrap() {
    loadPrefs();
    loadProgress();
    bindGlobalEvents();

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("./sw.js").catch(() => {});
    }

    try {
      const resp = await fetch("./public_bundle.json", { cache: "no-cache" });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      state.bundle = await resp.json();
      const loadingEl = document.getElementById("loadingBanner");
      if (loadingEl) loadingEl.hidden = true;
      const route = parseHashRoute();
      const subs = getSubjects();
      if (route.subject && subs.some((s) => s.subject_code === route.subject)) {
        state.selectedSubjectCode = route.subject;
      } else {
        const firstSubj = getActiveSubject();
        if (firstSubj) state.selectedSubjectCode = firstSubj.subject_code;
      }
      initCardSession();
      initQuizSession();
      switchTab(route.tab, { skipHash: true });
    } catch (err) {
      const loadingEl = document.getElementById("loadingBanner");
      if (loadingEl) {
        loadingEl.textContent = "Lernpaket konnte nicht geladen werden: " + err.message;
      }
    }
  }

  bootstrap();
})();
