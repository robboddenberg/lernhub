/* IHK Lern-Hub v2: Offline-First PWA Controller (Heute, Karten, Quiz, Haeppchen, Pruefung & Audio) */
(function () {
  "use strict";

  const STORAGE_KEY = "lernhub_v2_progress";
  const PREFS_KEY = "lernhub_v2_prefs";
  const SM2 = window.LernHubSM2;

  const state = {
    bundle: null,
    progress: null,
    prefs: { theme: "light", focusMode: false },
    activeTab: "heute",
    selectedSubjectCode: "",
    // Karten-Session
    cardQueue: [],
    cardIndex: 0,
    cardFlipped: false,
    cardRatedToday: 0,
    // Quiz-Session
    quizMode: "subject", // "subject" | "weak" | "ap1"
    quizQueue: [],
    quizIndex: 0,
    quizShuffled: null,
    quizSelected: new Set(),
    quizSubmitted: false,
    quizScore: { correct: 0, total: 0 },
    // Haeppchen-Session
    haeppchenIndex: 0,
    haeppchenRevealed: false,
    // Pruefung & Audio
    exam: null,
    examTimerId: null,
    audioPlaying: false,
    audioIndex: 0,
  };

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
        state.progress = raw;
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

  function getAllQuestions() {
    const out = [];
    for (const subj of getSubjects()) {
      for (const q of subj.questions || []) {
        out.push(Object.assign({ _subject_code: subj.subject_code, _subject_short: subj.short_title }, q));
      }
    }
    return out;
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

  function getDueQuestions(subjectCode) {
    const qs = subjectCode
      ? (getSubjects().find((s) => s.subject_code === subjectCode)?.questions || [])
      : getAllQuestions();
    return qs.filter((q) => isCardDue(q.question_id));
  }

  function selectSubject(subjectCode) {
    state.selectedSubjectCode = subjectCode;
    state.progress.focus_subject = subjectCode;
    saveProgress();
    initCardSession();
    initQuizSession();
    state.haeppchenIndex = 0;
    state.haeppchenRevealed = false;
    renderAll();
  }

  function switchTab(tabName) {
    state.activeTab = tabName;
    document.querySelectorAll(".tab-panel").forEach((el) => {
      el.classList.toggle("is-active", el.id === `tab-${tabName}`);
    });
    document.querySelectorAll("[data-tab]").forEach((btn) => {
      btn.classList.toggle("is-active", btn.getAttribute("data-tab") === tabName);
    });
    if (tabName === "karten" && !state.cardQueue.length) initCardSession();
    if (tabName === "quiz" && !state.quizQueue.length) initQuizSession();
    renderAll();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  /* ===================== TAB 1: HEUTE ===================== */
  function renderHeute() {
    const container = document.getElementById("tab-heute");
    const active = getActiveSubject();
    if (!container || !active) return;

    const allQs = getAllQuestions();
    const totalCount = allQs.length;
    const learnedCount = allQs.filter((q) => {
      const c = state.progress.cards[q.question_id];
      return c && c.repetitions >= 1;
    }).length;
    const pct = totalCount ? Math.round((learnedCount / totalCount) * 100) : 0;
    const radius = 32;
    const circ = 2 * Math.PI * radius;
    const offset = circ - (pct / 100) * circ;

    const dueFocus = getDueQuestions(active.subject_code).length;
    const dueAll = getDueQuestions("").length;
    const haeppchenDone = (state.progress.completed_haeppchen || []).length;
    const totalHaeppchen = state.bundle.summary.haeppchen_count || 0;

    const subjectCardsHtml = getSubjects()
      .map((s) => {
        const sDue = getDueQuestions(s.subject_code).length;
        const sLearned = (s.questions || []).filter((q) => {
          const c = state.progress.cards[q.question_id];
          return c && c.repetitions >= 1;
        }).length;
        const sPct = s.questions_count ? Math.round((sLearned / s.questions_count) * 100) : 0;
        const isFocus = s.subject_code === active.subject_code;
        return `
          <button type="button" class="subject-card ${isFocus ? "is-focus" : ""}" data-select-subject="${escapeHtml(s.subject_code)}">
            <div class="subject-head">
              <strong>${escapeHtml(s.short_title)}</strong>
              <span class="badge ${sDue > 0 ? "badge-accent" : "badge-success"} num">${sDue} faellig</span>
            </div>
            <p class="muted">${escapeHtml(s.description)}</p>
            <div class="btn-row" style="margin-top:10px">
              <span class="badge num">${s.questions_count} Fragen</span>
              <span class="badge num">${s.haeppchen_count} Haeppchen</span>
              ${s.no_calculator ? '<span class="badge badge-warn">Ohne TR</span>' : ""}
            </div>
            <div class="progress-track" aria-hidden="true"><div class="progress-fill" style="width:${sPct}%"></div></div>
          </button>
        `;
      })
      .join("");

    container.innerHTML = `
      <div class="card">
        <div class="hero-top">
          <div>
            <span class="badge badge-accent">${escapeHtml(active.cycle_label)}</span>
            <h1 style="margin-top:8px">Fokus: ${escapeHtml(active.short_title)}</h1>
            <p class="muted">${dueFocus} Karten heute im Fokus-Fach faellig (${dueAll} gesamt).</p>
          </div>
          <div class="ring-wrap" aria-label="Gesamtfortschritt ${pct} Prozent">
            <svg viewBox="0 0 78 78">
              <circle class="ring-bg" cx="39" cy="39" r="${radius}"></circle>
              <circle class="ring-fg" cx="39" cy="39" r="${radius}" stroke-dasharray="${circ.toFixed(1)}" stroke-dashoffset="${offset.toFixed(1)}"></circle>
            </svg>
            <span class="ring-pct">${pct}%</span>
          </div>
        </div>

        <div class="kpi-grid">
          <div class="kpi-box">
            <span class="kpi-label">Faellig (Fokus)</span>
            <span class="kpi-value">${dueFocus}</span>
          </div>
          <div class="kpi-box secondary-kpi">
            <span class="kpi-label">Lern-Streak</span>
            <span class="kpi-value">${state.progress.streak_days || 0} Tage</span>
          </div>
          <div class="kpi-box secondary-kpi">
            <span class="kpi-label">Haeppchen</span>
            <span class="kpi-value">${haeppchenDone}/${totalHaeppchen}</span>
          </div>
        </div>

        <div class="btn-row">
          <button type="button" class="btn btn-primary" data-jump="karten">Karten starten (${dueFocus})</button>
          <button type="button" class="btn btn-secondary" data-jump="quiz">MC-Quiz starten</button>
          <button type="button" class="btn btn-secondary" data-jump="haeppchen">Haeppchen lernen</button>
        </div>
      </div>

      <div class="card">
        <div class="section-header">
          <div>
            <h2>Alle Faecher (${getSubjects().length})</h2>
            <p class="muted">Tippe ein Fach an, um es als dein aktives Fokus-Fach zu setzen.</p>
          </div>
        </div>
        <div class="subject-grid">${subjectCardsHtml}</div>
      </div>
    `;

    container.querySelectorAll("[data-select-subject]").forEach((btn) => {
      btn.addEventListener("click", () => selectSubject(btn.getAttribute("data-select-subject")));
    });
    container.querySelectorAll("[data-jump]").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.getAttribute("data-jump")));
    });
  }

  /* ===================== TAB 2: KARTEN (SM-2) ===================== */
  function initCardSession() {
    const active = getActiveSubject();
    if (!active) return;
    const due = getDueQuestions(active.subject_code);
    state.cardQueue = due.length ? due.slice() : (active.questions || []).slice();
    state.cardIndex = 0;
    state.cardFlipped = false;
  }

  function rateCurrentCard(rating) {
    const q = state.cardQueue[state.cardIndex];
    if (!q) return;
    const prev = state.progress.cards[q.question_id];
    const updated = SM2.rateCard(prev, rating, todayIso(), new Date().toISOString());
    const requeue = updated.requeue_in_session;
    delete updated.requeue_in_session;

    state.progress.cards[q.question_id] = updated;
    state.progress = SM2.updateStreak(state.progress, todayIso());
    saveProgress();
    state.cardRatedToday += 1;

    if (requeue) {
      // Bei "Nochmal" nach 3 Karten in der laufenden Session erneut vorlegen
      const insertAt = Math.min(state.cardQueue.length, state.cardIndex + 4);
      state.cardQueue.splice(insertAt, 0, q);
      showToast("Wird in 3 Karten erneut vorgelegt.");
    }

    state.cardIndex += 1;
    state.cardFlipped = false;
    renderKarten();
    renderHeute();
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
            <h2>Karteikarten-Runde abgeschlossen</h2>
            <select class="select-input" id="cardsSubjectSel" aria-label="Fach waehlen">${subjectOptions}</select>
          </div>
          <p class="muted">Stark gemacht! Du hast alle Karten dieser Runde in ${escapeHtml(active.short_title)} durchgearbeitet.</p>
          <div class="btn-row">
            <button type="button" class="btn btn-primary" id="cardsRestartBtn">Alle Karten im Fach wiederholen</button>
            <button type="button" class="btn btn-secondary" data-jump-quiz="1">Zum MC-Quiz wechseln</button>
          </div>
        </div>
      `;
      container.querySelector("#cardsSubjectSel").addEventListener("change", (e) => selectSubject(e.target.value));
      container.querySelector("#cardsRestartBtn").addEventListener("click", () => {
        state.cardQueue = (active.questions || []).slice();
        state.cardIndex = 0;
        state.cardFlipped = false;
        renderKarten();
      });
      container.querySelector("[data-jump-quiz]").addEventListener("click", () => switchTab("quiz"));
      return;
    }

    const cardMeta = state.progress.cards[current.question_id];
    const repLabel = cardMeta ? `Wdh. ${cardMeta.repetitions} · Intervall ${cardMeta.interval_days}d` : "Neue Karte";

    container.innerHTML = `
      <div class="filter-bar">
        <select class="select-input" id="cardsSubjectSel" aria-label="Fach waehlen">${subjectOptions}</select>
        <span class="badge badge-accent num">Karte ${state.cardIndex + 1} / ${state.cardQueue.length}</span>
        <span class="badge">${escapeHtml(repLabel)}</span>
      </div>

      <div class="flashcard-stage">
        <div class="flashcard ${state.cardFlipped ? "is-flipped" : ""}" id="flashcardEl" role="button" tabindex="0" aria-label="Karte umdrehen">
          <div class="flashcard-face flashcard-front">
            <div class="subject-head">
              <span class="badge">${escapeHtml(current.topic_id)}</span>
              <span class="badge">Vorderseite · Leertaste</span>
            </div>
            <div class="flashcard-content">${current.flashcard_front_html}</div>
            <p class="muted">Tippen oder Leertaste druecken zum Aufdecken</p>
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

      ${state.cardFlipped ? `
        <div class="sm2-grid">
          <button type="button" class="sm2-btn sm2-again" data-rate="again">Nochmal<small>1 · in 3 Karten</small></button>
          <button type="button" class="sm2-btn sm2-hard" data-rate="hard">Schwer<small>2 · kurz</small></button>
          <button type="button" class="sm2-btn sm2-good" data-rate="good">Gut<small>3 · normal</small></button>
          <button type="button" class="sm2-btn sm2-easy" data-rate="easy">Leicht<small>4 · lang</small></button>
        </div>
      ` : `
        <div class="btn-row">
          <button type="button" class="btn btn-primary" id="flipCardBtn" style="width:100%">Antwort aufdecken (Leertaste)</button>
        </div>
      `}
    `;

    container.querySelector("#cardsSubjectSel").addEventListener("change", (e) => selectSubject(e.target.value));
    const flipAction = () => {
      state.cardFlipped = !state.cardFlipped;
      renderKarten();
    };
    container.querySelector("#flashcardEl").addEventListener("click", flipAction);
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
    } else if (state.quizMode === "weak") {
      pool = getAllQuestions().filter((q) => isCardWeak(q.question_id) && q.mc_options && q.mc_options.length === 4);
    } else if (state.quizMode === "ap1") {
      pool = shuffleArray(getAllQuestions().filter((q) => q.mc_options && q.mc_options.length === 4)).slice(0, 20);
    } else {
      pool = (active.questions || []).filter((q) => q.mc_options && q.mc_options.length === 4);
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

    // Direkt mit SM-2 verknuepfen
    const prev = state.progress.cards[q.question_id];
    const nextCard = SM2.rateCard(prev, isExactMatch ? "good" : "again", todayIso(), new Date().toISOString());
    delete nextCard.requeue_in_session;
    state.progress.cards[q.question_id] = nextCard;
    state.progress = SM2.updateStreak(state.progress, todayIso());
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
        <button type="button" class="chip ${state.quizMode === "subject" ? "is-active" : ""}" data-qmode="subject">${escapeHtml(active.short_title)}</button>
        <button type="button" class="chip ${state.quizMode === "weak" ? "is-active" : ""}" data-qmode="weak">Schwaechen</button>
        <button type="button" class="chip ${state.quizMode === "ap1" ? "is-active" : ""}" data-qmode="ap1">AP1-Mix (20)</button>
      </div>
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
      `;
    }

    container.innerHTML = `
      ${filterHtml}
      <div class="card">
        <div class="subject-head">
          <span class="badge badge-accent num">Frage ${state.quizIndex + 1} / ${state.quizQueue.length}</span>
          <span class="badge">${isMulti ? "Mehrere Antworten moeglich" : "Single Choice"}</span>
        </div>
        <h2 style="margin-top:12px">${q.flashcard_front_html}</h2>
        <div class="mc-list">${optionsHtml}</div>
        ${feedbackHtml}
        <div class="btn-row">
          ${state.quizSubmitted
            ? `<button type="button" class="btn btn-primary" id="quizNextBtn">Naechste Frage</button>`
            : `<button type="button" class="btn btn-primary" id="quizCheckBtn">Antwort pruefen</button>`}
        </div>
      </div>
    `;

    bindQuizFilterHandlers(container);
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
    container.querySelectorAll("[data-qmode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.quizMode = btn.getAttribute("data-qmode");
        initQuizSession();
        renderQuiz();
      });
    });
  }

  /* ===================== TAB 4: HAEPPCHEN ===================== */
  function renderHaeppchen() {
    const container = document.getElementById("tab-haeppchen");
    const active = getActiveSubject();
    if (!container || !active) return;

    const list = active.haeppchen || [];
    const subjectOptions = getSubjects()
      .map((s) => `<option value="${escapeHtml(s.subject_code)}" ${s.subject_code === active.subject_code ? "selected" : ""}>${escapeHtml(s.short_title)}</option>`)
      .join("");

    if (!list.length) {
      container.innerHTML = `<div class="card"><p class="muted">Keine Haeppchen fuer dieses Fach vorhanden.</p></div>`;
      return;
    }

    const idx = Math.max(0, Math.min(state.haeppchenIndex, list.length - 1));
    state.haeppchenIndex = idx;
    const item = list[idx];
    const isDone = (state.progress.completed_haeppchen || []).includes(item.haeppchen_id);

    container.innerHTML = `
      <div class="filter-bar">
        <select class="select-input" id="haeppchenSubjectSel" aria-label="Fach waehlen">${subjectOptions}</select>
        <span class="badge badge-accent num">Haeppchen ${idx + 1} / ${list.length}</span>
        ${isDone ? '<span class="badge badge-success">Sitzt</span>' : ""}
      </div>

      <div class="card">
        <span class="badge">${escapeHtml(item.oberthema)}</span>
        <h2 style="margin-top:8px">${escapeHtml(item.title)}</h2>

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

        <div class="btn-row" style="justify-content:space-between;margin-top:18px">
          <button type="button" class="btn btn-ghost" id="haeppchenPrevBtn" ${idx === 0 ? "disabled" : ""}>Zurueck</button>
          <button type="button" class="btn btn-ghost" id="haeppchenNextBtn" ${idx >= list.length - 1 ? "disabled" : ""}>Ueberspringen</button>
        </div>
      </div>
    `;

    container.querySelector("#haeppchenSubjectSel").addEventListener("change", (e) => selectSubject(e.target.value));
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
        if (!state.progress.completed_haeppchen.includes(item.haeppchen_id)) {
          state.progress.completed_haeppchen.push(item.haeppchen_id);
          state.progress.completed_haeppchen.sort();
        }
        state.progress = SM2.updateStreak(state.progress, todayIso());
        saveProgress();
        state.haeppchenRevealed = false;
        if (state.haeppchenIndex < list.length - 1) {
          state.haeppchenIndex += 1;
        } else {
          showToast("Alle Haeppchen in diesem Fach abgeschlossen!");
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

  /* ===================== TAB 5: PRUEFUNG & AUDIO ===================== */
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
    const pool = shuffleArray((active.questions || []).filter((q) => q.mc_options && q.mc_options.length === 4)).slice(0, 10);
    const items = pool.map((q) => ({
      question: q,
      options: shuffleArray(q.mc_options_html.map((h, i) => ({ html: h, isCorrect: q.mc_correct_indices.includes(i) }))),
      selected: new Set(),
    }));
    clearInterval(state.examTimerId);
    state.exam = {
      subjectCode: active.subject_code,
      subjectTitle: active.short_title,
      noCalculator: active.no_calculator,
      items: items,
      secondsLeft: Math.max(300, items.length * 90),
      finished: false,
      result: null,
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
    for (const item of state.exam.items) {
      const expected = item.options.map((o, i) => (o.isCorrect ? i : -1)).filter((i) => i >= 0);
      const ok = expected.length === item.selected.size && expected.every((p) => item.selected.has(p));
      if (ok) correct += 1;
    }
    const total = state.exam.items.length || 1;
    const pct = Math.round((correct / total) * 100);
    const grade = ihkGrade(pct);
    state.exam.finished = true;
    state.exam.result = { correct, total, pct, grade };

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
    saveProgress();
    renderPruefung();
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
    const active = getActiveSubject();
    const qs = (active && active.questions) || [];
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

    const audioCardHtml = `
      <div class="card no-print">
        <div class="section-header">
          <div>
            <h2>Audio-Walk-Mode (${escapeHtml(active.short_title)})</h2>
            <p class="muted">Laesst Fragen und Musterantworten unterwegs per Sprachausgabe vorlesen.</p>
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

    if (!state.exam) {
      const historyRows = (state.progress.exam_history || []).slice(0, 5).map(
        (h) => `<li><strong>${escapeHtml(h.subject_code)}</strong>: <span class="num">${h.correct}/${h.total} (${h.score_pct}%)</span> - Note ${escapeHtml(h.grade)}</li>`
      ).join("");

      container.innerHTML = `
        <div class="card">
          <div class="section-header">
            <div>
              <h2>Uebungs-Klassenarbeit</h2>
              <p class="muted">10 zufaellige Fragen aus ${escapeHtml(active.short_title)} mit Timer und IHK-Notenschluessel (1 bis 6).</p>
            </div>
            ${active.no_calculator ? '<span class="badge badge-warn">Ohne Taschenrechner</span>' : '<span class="badge">Standard-Modus</span>'}
          </div>
          <div class="btn-row">
            <button type="button" class="btn btn-primary" id="startExamBtn">Uebungs-Klausur starten</button>
          </div>
          ${historyRows ? `<div style="margin-top:18px"><h3>Letzte Ergebnisse</h3><ul style="margin:8px 0 0;padding-left:20px">${historyRows}</ul></div>` : ""}
        </div>
        ${audioCardHtml}
      `;
      container.querySelector("#startExamBtn").addEventListener("click", startExam);
    } else {
      const ex = state.exam;
      const letters = ["A", "B", "C", "D"];
      const itemsHtml = ex.items.map((item, idx) => {
        const isMulti = (item.question.mc_correct_indices || []).length > 1;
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
              <span class="badge num">Aufgabe ${idx + 1} / ${ex.items.length}</span>
              <span class="badge">${isMulti ? "Mehrere Antworten" : "Single Choice"}</span>
            </div>
            <h3 style="margin-top:10px">${item.question.flashcard_front_html}</h3>
            <div class="mc-list">${optsHtml}</div>
            ${ex.finished ? `<p class="muted"><strong>Erklaerung:</strong> ${item.question.mc_explanation_html}</p>` : ""}
          </div>
        `;
      }).join("");

      container.innerHTML = `
        <div class="card">
          <div class="section-header">
            <div>
              <h2>Klausur: ${escapeHtml(ex.subjectTitle)}</h2>
              ${ex.finished
                ? `<p class="muted">Ergebnis: <strong>${ex.result.correct}/${ex.result.total} (${ex.result.pct}%)</strong> · IHK-Note: <strong>${escapeHtml(ex.result.grade)}</strong></p>`
                : `<p class="muted">${ex.noCalculator ? "Ohne Taschenrechner bearbeiten." : "Alle Aufgaben pruefen und abgeben."}</p>`}
            </div>
            <span class="badge badge-accent timer-display" id="examTimerVal">${formatTimer(ex.secondsLeft)}</span>
          </div>
          <div class="btn-row no-print">
            ${ex.finished
              ? `<button type="button" class="btn btn-primary" id="newExamBtn">Neue Klausur</button>
                 <button type="button" class="btn btn-secondary" id="printExamBtn">Drucken / PDF</button>`
              : `<button type="button" class="btn btn-primary" id="finishExamBtn">Klausur abgeben & auswerten</button>`}
          </div>
        </div>
        ${itemsHtml}
        ${audioCardHtml}
      `;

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
      const newBtn = container.querySelector("#newExamBtn");
      if (newBtn) newBtn.addEventListener("click", startExam);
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
    const dl = document.getElementById("appMetaDl");
    if (dl && state.bundle) {
      dl.innerHTML = `
        <dt>Bundle-Hash</dt><dd class="num">${escapeHtml(state.bundle.bundle_hash)}</dd>
        <dt>Faecher / Fragen</dt><dd class="num">${state.bundle.summary.subjects_count} / ${state.bundle.summary.questions_count}</dd>
        <dt>Haeppchen</dt><dd class="num">${state.bundle.summary.haeppchen_count}</dd>
        <dt>Netzwerk</dt><dd>${navigator.onLine ? "Online" : "Offline"}</dd>
        <dt>Revision</dt><dd class="num">${state.progress.revision || 1}</dd>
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
      showToast(state.prefs.focusMode ? "Fokus-Modus aktiv." : "Fokus-Modus beendet.");
    };
    document.getElementById("focusToggleBtn").addEventListener("click", toggleFocus);
    document.getElementById("focusSheetBtn").addEventListener("click", toggleFocus);

    document.getElementById("themeToggleBtn").addEventListener("click", () => {
      state.prefs.theme = state.prefs.theme === "dark" ? "light" : "dark";
      savePrefs();
    });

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

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        closeToolsSheet();
        return;
      }
      if (state.activeTab !== "karten") return;
      if (e.target && ["INPUT", "SELECT", "TEXTAREA"].includes(e.target.tagName)) return;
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
      const firstSubj = getActiveSubject();
      if (firstSubj) state.selectedSubjectCode = firstSubj.subject_code;
      initCardSession();
      initQuizSession();
      renderAll();
    } catch (err) {
      const loadingEl = document.getElementById("loadingBanner");
      if (loadingEl) {
        loadingEl.textContent = "Lernpaket konnte nicht geladen werden: " + err.message;
      }
    }
  }

  bootstrap();
})();
