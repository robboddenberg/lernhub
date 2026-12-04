"""Abnahme-Tests fuer die oeffentliche GitHub-Pages-PWA v2.1 (Paritaet, Wissenspool, Privacy-Gate, Zero-CDN, SM-2 via Node)."""

from __future__ import annotations

import json
import re
import subprocess
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
FRONTEND_DIR = REPO_ROOT / "frontend"

MIRRORED_FILES = [
    "index.html",
    "styles.css",
    "sm2.js",
    "app.js",
    "public_bundle.json",
    "manifest.json",
    "sw.js",
    "icon.svg",
]

TEXT_SUFFIXES = {".json", ".js", ".html", ".css", ".md", ".svg"}

EMAIL_RE = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
PERSON_TITLE_RE = re.compile(r"\b(?:Herrn?|Frau|Hr\.|Fr\.)\s+[A-ZÄÖÜ][a-zäöüß]+")
FILE_EXT_RE = re.compile(r"(?:^|[\s\"'(\[,;/\\])[\w\-]+\.(?:pdf|docx|pptx|ods|gdoc)\b", re.IGNORECASE)
LOCAL_PATH_RE = re.compile(r"(?:D:\\|C:\\Users\\|file:///)", re.IGNORECASE)
CDN_URL_RE = re.compile(
    r"(?:cdn\.tailwindcss\.com|fonts\.googleapis\.com|fonts\.gstatic\.com|cdn\.jsdelivr\.net|unpkg\.com)",
    re.IGNORECASE,
)


def test_frontend_and_root_pwa_parity() -> None:
    assert (REPO_ROOT / ".nojekyll").exists()
    for name in MIRRORED_FILES:
        root_file = REPO_ROOT / name
        fe_file = FRONTEND_DIR / name
        assert root_file.exists(), f"Root-Datei fehlt: {name}"
        assert fe_file.exists(), f"Frontend-Datei fehlt: {name}"
        assert root_file.read_bytes() == fe_file.read_bytes(), f"Paritaet verletzt fuer {name}"


def test_styles_enforces_hidden_attribute_for_dialogs() -> None:
    css = (REPO_ROOT / "styles.css").read_text(encoding="utf-8")
    assert "[hidden]" in css and "display: none !important" in css


def test_public_bundle_structure_longterm_pool_and_mc_coverage() -> None:
    bundle = json.loads((REPO_ROOT / "public_bundle.json").read_text(encoding="utf-8"))
    assert bundle["schema_version"] == 2
    assert len(bundle["bundle_hash"]) == 16
    assert bundle["summary"]["subjects_count"] == 11
    assert bundle["summary"]["topics_count"] == 80
    assert bundle["summary"]["haeppchen_count"] == 80
    assert bundle["summary"]["questions_count"] == 223
    assert bundle["summary"]["mc_ready_count"] == 223
    assert bundle["summary"]["longterm_topics_count"] >= 60
    assert bundle["summary"]["longterm_questions_count"] >= 160
    assert bundle["summary"]["betrieb_subjects_count"] == 1
    assert bundle["summary"]["schule_subjects_count"] == 10
    assert bundle["summary"]["betrieb_questions_count"] == 42
    assert bundle["summary"]["schule_questions_count"] == 156
    assert bundle["summary"]["gemini_topics_count"] == 11
    assert bundle["summary"]["gemini_questions_count"] == 25

    raw = json.dumps(bundle, ensure_ascii=False)
    assert "Korrektur Hinweis" not in raw
    assert "[!IMPORTANT]" not in raw
    assert "[!WARNING]" not in raw
    assert "<strong>Achtung:</strong></blockquote>" not in raw
    assert "<strong>Wichtig:</strong></blockquote>" not in raw

    origins_seen: set[str] = set()
    item_origins_seen: set[str] = set()
    for subj in bundle["subjects"]:
        assert "drive_folder" not in subj
        assert "exam_date" not in subj
        assert "corrections" not in subj
        assert "knowledge_markdown" not in subj
        assert subj["origin"] in {"betrieb", "schule"}
        assert subj["origin_label"] in {"Betrieb", "Schule"}
        assert subj["gemini_topics_count"] >= 1
        assert subj["gemini_questions_count"] >= 2
        origins_seen.add(subj["origin"])
        assert isinstance(subj["cycles"], list) and len(subj["cycles"]) >= 1
        assert subj["active_cycle"] in subj["cycles"]
        for h in subj["haeppchen"]:
            assert h["origin"] in {subj["origin"], "gemini"}
            assert h["origin_label"] in {subj["origin_label"], "Gemini"}
            item_origins_seen.add(h["origin"])
        for q in subj["questions"]:
            assert "source_ref" not in q
            assert q["origin"] in {subj["origin"], "gemini"}
            assert q["origin_label"] in {subj["origin_label"], "Gemini"}
            item_origins_seen.add(q["origin"])
            assert len(q["mc_options"]) == 4
            assert len(q["mc_correct_indices"]) >= 1
            assert isinstance(q["exam_tracks"], list) and "KA" in q["exam_tracks"]
            assert isinstance(q["is_longterm_pool"], bool)
            assert isinstance(q["hints"], list) and len(q["hints"]) >= 1

    assert origins_seen == {"betrieb", "schule"}
    assert item_origins_seen == {"betrieb", "schule", "gemini"}
    betrieb_subjs = [s for s in bundle["subjects"] if s["subject_code"] == "Betrieb_ET"]
    assert len(betrieb_subjs) == 1
    assert betrieb_subjs[0]["origin"] == "betrieb"
    assert betrieb_subjs[0]["origin_label"] == "Betrieb"
    assert betrieb_subjs[0]["questions_count"] == 45
    assert betrieb_subjs[0]["gemini_questions_count"] == 3


def test_pwa_ui_contains_origin_badges_and_filters() -> None:
    css = (REPO_ROOT / "styles.css").read_text(encoding="utf-8")
    js = (REPO_ROOT / "app.js").read_text(encoding="utf-8")
    assert ".badge-betrieb" in css
    assert ".badge-schule" in css
    assert ".badge-gemini" in css
    assert ".chip-gemini" in css
    assert ".subject-card.is-betrieb" in css
    assert "renderOriginFilterBar" in js
    assert "renderOriginBadge" in js
    assert "matchesOriginFilter" in js
    assert "evaluateActiveRecall" in js
    assert "generateTrainerTask" in js
    assert "parseHashRoute" in js
    assert ".table-wrap" in css
    assert ".topic-jump-grid" in css


def test_manifest_and_service_worker_subpath_compliance() -> None:
    manifest = json.loads((REPO_ROOT / "manifest.json").read_text(encoding="utf-8"))
    assert manifest["start_url"] == "./"
    assert manifest["scope"] == "./"
    assert manifest["display"] == "standalone"

    bundle = json.loads((REPO_ROOT / "public_bundle.json").read_text(encoding="utf-8"))
    expected_cache = f'const CACHE_NAME = "lernhub-v2-{bundle["bundle_hash"][:8]}";'
    sw_text = (REPO_ROOT / "sw.js").read_text(encoding="utf-8")
    assert expected_cache in sw_text
    assert 'ignoreSearch: true' in sw_text
    assert 'req.mode === "navigate"' in sw_text
    assert 'ctype.includes("text/html")' in sw_text
    assert ".catch(() => {})" not in sw_text


def test_full_repo_privacy_zero_cdn_and_zero_dashes() -> None:
    violations: list[str] = []
    for path in sorted(REPO_ROOT.rglob("*")):
        if not path.is_file():
            continue
        rel_parts = path.relative_to(REPO_ROOT).parts
        if any(p in {".git", "__pycache__", ".pytest_cache", "node_modules"} for p in rel_parts):
            continue
        if path.suffix.lower() not in TEXT_SUFFIXES:
            continue
        text = path.read_text(encoding="utf-8", errors="ignore")
        rel = str(path.relative_to(REPO_ROOT))
        if EMAIL_RE.search(text):
            violations.append(f"{rel}: E-Mail")
        if PERSON_TITLE_RE.search(text):
            violations.append(f"{rel}: Personenname")
        if FILE_EXT_RE.search(text):
            violations.append(f"{rel}: Rohdatei-Verweis")
        if LOCAL_PATH_RE.search(text):
            violations.append(f"{rel}: Lokaler Pfad")
        if CDN_URL_RE.search(text):
            violations.append(f"{rel}: Externe CDN-URL")
        if "\u2013" in text or "\u2014" in text:
            violations.append(f"{rel}: En-/Em-Dash")

    assert violations == [], f"Privacy-/Stil-Verstoesse gefunden: {violations[:20]}"


def test_sm2_js_logic_pins_daily_goal_and_merge_via_node() -> None:
    sm2_path = (REPO_ROOT / "sm2.js").as_posix()
    script = f"""
const assert = require("assert");
const sm2 = require({json.dumps(sm2_path)});

// 1. rateCard: good -> 1d -> 6d
const c1 = sm2.rateCard(null, "good", "2026-12-03", "2026-12-03T18:00:00Z");
assert.strictEqual(c1.interval_days, 1);
assert.strictEqual(c1.repetitions, 1);
assert.strictEqual(c1.next_review_at, "2026-12-04");
assert.strictEqual(c1.requeue_in_session, false);

const c2 = sm2.rateCard(c1, "good", "2026-12-04", "2026-12-04T18:00:00Z");
assert.strictEqual(c2.interval_days, 6);
assert.strictEqual(c2.repetitions, 2);
assert.strictEqual(c2.next_review_at, "2026-12-10");

// 2. again: reset + heute faellig + requeue_in_session === true
const cAgain = sm2.rateCard(c2, "again", "2026-12-10", "2026-12-10T10:00:00Z");
assert.strictEqual(cAgain.repetitions, 0);
assert.strictEqual(cAgain.interval_days, 0);
assert.strictEqual(cAgain.next_review_at, "2026-12-10");
assert.strictEqual(cAgain.requeue_in_session, true);
assert.strictEqual(cAgain.ease_factor, 2.3);

// 3. Streak & Daily Goal Tracking
let st = sm2.createEmptyProgress("2026-12-03T10:00:00Z");
st = sm2.updateStreak(st, "2026-12-03");
st = sm2.recordDailyReview(st, "2026-12-03");
st = sm2.recordDailyReview(st, "2026-12-03");
assert.strictEqual(st.streak_days, 1);
assert.strictEqual(st.daily_reviews["2026-12-03"], 2);
st = sm2.updateStreak(st, "2026-12-04");
assert.strictEqual(st.streak_days, 2);

// 4. Langzeit-Wissenspool Pins (Klassenarbeit -> Pool & AP1 -> raus/rein)
assert.strictEqual(sm2.isTopicInLongtermPool(st, "DE-01", false), false);
st = sm2.toggleTopicInPool(st, "DE-01", false);
assert.strictEqual(sm2.isTopicInLongtermPool(st, "DE-01", false), true);
assert.deepStrictEqual(st.pinned_topics, ["DE-01"]);

assert.strictEqual(sm2.isTopicInLongtermPool(st, "LF01-01", true), true);
st = sm2.toggleTopicInPool(st, "LF01-01", true);
assert.strictEqual(sm2.isTopicInLongtermPool(st, "LF01-01", true), false);
assert.deepStrictEqual(st.unpinned_topics, ["LF01-01"]);

st = sm2.togglePinnedQuestion(st, "Q-DE-01-001");
assert.deepStrictEqual(st.pinned_questions, ["Q-DE-01-001"]);

// 5. Prototype Pollution & Infinity Abwehr
const malicious = JSON.parse('{{"schema_version": 2, "cards": {{"__proto__": {{"total_reviews": 1}}}}}}');
assert.strictEqual(sm2.validateProgressPayload(malicious).valid, false);
assert.strictEqual(sm2.validateProgressPayload({{ schema_version: 2, cards: {{ "Q-1": {{ total_reviews: Infinity }} }} }}).valid, false);
assert.strictEqual(sm2.validateProgressPayload({{ schema_version: 2, daily_reviews: {{ "2026-12-03": Infinity }} }}).valid, false);

// 6. Verlustfreier Merge inkl. Pins & Tagesziel
const loc = {{
  schema_version: 2,
  revision: 2,
  updated_at: "2026-12-03T12:00:00Z",
  last_study_date: "2026-12-03",
  streak_days: 2,
  daily_goal: 20,
  daily_reviews: {{ "2026-12-03": 5 }},
  focus_subject: "IT-LF-01",
  cards: {{
    "Q-1": {{ ease_factor: 2.5, interval_days: 1, repetitions: 1, next_review_at: "2026-12-04", last_result: "good", total_reviews: 2, correct_count: 2, updated_at: "2026-12-03T12:00:00Z" }}
  }},
  completed_haeppchen: ["LF01-01"],
  pinned_topics: ["DE-01"],
  unpinned_topics: [],
  pinned_questions: ["Q-DE-01-001"],
  exam_history: []
}};
const imp = {{
  schema_version: 2,
  revision: 4,
  updated_at: "2026-12-04T09:00:00Z",
  last_study_date: "2026-12-04",
  streak_days: 3,
  daily_goal: 30,
  daily_reviews: {{ "2026-12-03": 8, "2026-12-04": 4 }},
  focus_subject: "IT-LF-03",
  cards: {{
    "Q-1": {{ ease_factor: 2.65, interval_days: 6, repetitions: 2, next_review_at: "2026-12-10", last_result: "easy", total_reviews: 3, correct_count: 3, updated_at: "2026-12-04T09:00:00Z" }}
  }},
  completed_haeppchen: ["LF03-01"],
  pinned_topics: ["EN-02"],
  unpinned_topics: ["DE-01"],
  pinned_questions: ["Q-LF03-01-001"],
  exam_history: []
}};
const merged = sm2.mergeProgress(loc, imp);
assert.strictEqual(merged.revision, 5);
assert.strictEqual(merged.daily_goal, 30);
assert.strictEqual(merged.daily_reviews["2026-12-03"], 8);
assert.strictEqual(merged.daily_reviews["2026-12-04"], 4);
assert.deepStrictEqual(merged.pinned_topics, ["DE-01", "EN-02"]);
assert.deepStrictEqual(merged.unpinned_topics, []);
assert.deepStrictEqual(merged.pinned_questions, ["Q-DE-01-001", "Q-LF03-01-001"]);

// 7. Intervall-Vorschau & topic_status inkl. Prototype-Pollution-Abwehr
const pv = sm2.previewIntervals(null, "2026-12-04");
assert.strictEqual(pv.again, "in 3 Karten");
assert.strictEqual(pv.hard, "1 Tag");
assert.strictEqual(pv.good, "1 Tag");
assert.strictEqual(pv.easy, "4 Tage");

let st2 = sm2.createEmptyProgress("2026-12-04T10:00:00Z");
st2 = sm2.setTopicStatus(st2, "BETR-01", "unsure");
assert.strictEqual(sm2.getTopicStatus(st2, "BETR-01"), "unsure");
st2 = sm2.setTopicStatus(st2, "BETR-01", "mastered");
assert.strictEqual(sm2.getTopicStatus(st2, "BETR-01"), "mastered");
assert.strictEqual(st2.completed_haeppchen.includes("BETR-01"), true);

const malStatus = JSON.parse('{{"schema_version": 2, "topic_status": {{"__proto__": "mastered"}}}}');
assert.strictEqual(sm2.validateProgressPayload(malStatus).valid, false);
console.log("SM2_V21_NODE_TESTS_OK");
"""
    proc = subprocess.run(
        ["node", "-e", script],
        capture_output=True,
        text=True,
        check=False,
    )
    assert proc.returncode == 0, f"Node SM-2 Test fehlgeschlagen:\n{proc.stderr}\n{proc.stdout}"
    assert "SM2_V21_NODE_TESTS_OK" in proc.stdout
