// 纯静态离线日语学习 PWA 核心逻辑（零外部依赖）
(() => {
  "use strict";

  const PROGRESS_STORAGE_KEY = "jp_pwa_user_progress_v1";
  const PACK_FILES = {
    "1.0.0": "./data/processed/pack_v1.0.0.json",
    "1.0.1": "./data/processed/pack_v1.0.1.json"
  };

  // 运行时状态
  const state = {
    packVersion: "1.0.0",
    pack: null,
    manifest: null,
    progress: loadProgress(),
    studyIndex: 0,
    cardFlipped: false,
    quizMode: "review", // "review" | "free"
    quizIndex: 0,
    quizItems: []
  };

  // 检测是否处于 Tauri WebView 环境
  const isTauriEnv = Boolean(window.__TAURI_INTERNALS__ || window.__TAURI__);

  // 仅在普通浏览器中注册 Service Worker；Tauri 打包环境跳过以避免本地资源与缓存冲突
  if (!isTauriEnv && "serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("./sw.js").catch(() => {});
    });
  }

  // ==================== 1. 用户进度物理分离存储 ====================
  // 严格只存 id -> { interval_days, review_count, next_review_at, updated_at, note }
  // 绝不存储词条释义、假名或例句正文
  function loadProgress() {
    try {
      const raw = localStorage.getItem(PROGRESS_STORAGE_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? sanitizeProgressMap(parsed) : {};
    } catch {
      return {};
    }
  }

  function sanitizeProgressEntry(entry) {
    return {
      interval_days: Number(entry?.interval_days || 0),
      review_count: Number(entry?.review_count || 0),
      next_review_at: entry?.next_review_at || null,
      updated_at: entry?.updated_at || new Date().toISOString(),
      note: typeof entry?.note === "string" ? entry.note : ""
    };
  }

  function sanitizeProgressMap(map) {
    const clean = {};
    for (const [id, val] of Object.entries(map || {})) {
      if (!id || typeof val !== "object" || val === null) continue;
      clean[id] = sanitizeProgressEntry(val);
    }
    return clean;
  }

  function saveProgress() {
    localStorage.setItem(PROGRESS_STORAGE_KEY, JSON.stringify(state.progress));
    renderProgressPreview();
  }

  function getProgressFor(id) {
    return state.progress[id] || {
      interval_days: 0,
      review_count: 0,
      next_review_at: null,
      updated_at: null,
      note: ""
    };
  }

  function updateReviewSchedule(id, isGood) {
    const cur = getProgressFor(id);
    const nextInterval = isGood ? Math.max(1, cur.interval_days ? cur.interval_days * 2 : 1) : 1;
    const now = new Date();
    const nextDate = new Date(now.getTime() + nextInterval * 86400000).toISOString();
    state.progress[id] = {
      interval_days: nextInterval,
      review_count: cur.review_count + 1,
      next_review_at: nextDate,
      updated_at: now.toISOString(),
      note: cur.note
    };
    saveProgress();
  }

  function updateNote(id, noteText) {
    const cur = getProgressFor(id);
    state.progress[id] = {
      interval_days: cur.interval_days,
      review_count: cur.review_count,
      next_review_at: cur.next_review_at,
      updated_at: new Date().toISOString(),
      note: noteText
    };
    saveProgress();
  }

  // ==================== 2. 日语变形还原与朗读 ====================
  const DEINFLECT_RULES = [
    // 一段动词常见变形
    { suffix: "なかった", replace: "る", label: "一段动词过去否定形" },
    { suffix: "ました", replace: "る", label: "一段动词礼貌过去形" },
    { suffix: "ます", replace: "る", label: "一段动词礼貌形" },
    { suffix: "ない", replace: "る", label: "一段动词否定形" },
    { suffix: "た", replace: "る", label: "一段动词过去形（た形）" },
    { suffix: "て", replace: "る", label: "一段动词て形" },
    // い形容词常见变形
    { suffix: "くなかった", replace: "い", label: "い形容词过去否定形" },
    { suffix: "くない", replace: "い", label: "い形容词否定形" },
    { suffix: "かった", replace: "い", label: "い形容词过去形" },
    { suffix: "くて", replace: "い", label: "い形容词て形" }
  ];

  function deinflectCandidates(query) {
    const q = query.trim();
    if (!q) return [];
    const results = [];
    for (const rule of DEINFLECT_RULES) {
      if (q.endsWith(rule.suffix) && q.length > rule.suffix.length) {
        const base = q.slice(0, -rule.suffix.length) + rule.replace;
        results.push({ base, label: rule.label });
      }
    }
    return results;
  }

  // 获取 Tauri IPC invoke 方法（需在 tauri.conf.json 开启 withGlobalTauri）
  function getTauriInvoke() {
    return window.__TAURI__?.core?.invoke || window.__TAURI_INTERNALS__?.invoke || null;
  }

  async function speakJapanese(text) {
    const content = String(text || "").trim();
    if (!content) return;

    // 1. 在 Tauri 环境中优先使用原生 TTS 插件（解决安卓 WebView 无 speechSynthesis 问题）
    const invoke = getTauriInvoke();
    if (isTauriEnv && typeof invoke === "function") {
      try {
        await invoke("plugin:tts|speak", {
          payload: {
            text: content,
            language: "ja-JP",
            voiceId: null,
            rate: 0.95,
            pitch: 1.0,
            volume: 1.0,
            queueMode: "flush"
          }
        });
        return;
      } catch (err) {
        // 原生 TTS 不可用或未安装语音包时，尝试回退到浏览器 speechSynthesis
        if (!("speechSynthesis" in window)) {
          showNotice(`原生语音朗读调用失败（${err?.message || err}），请确认系统已安装日语 TTS 语音包。`, true);
          return;
        }
      }
    }

    // 2. 纯浏览器环境回退使用 Web Speech API
    if (!("speechSynthesis" in window)) {
      showNotice("当前浏览器不支持 speechSynthesis 语音朗读。", true);
      return;
    }
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(content);
    utter.lang = "ja-JP";
    utter.rate = 0.95;
    window.speechSynthesis.speak(utter);
  }

  // ==================== 3. 数据包加载与热更新切换 ====================
  async function loadPack(version) {
    const url = PACK_FILES[version];
    if (!url) return;
    try {
      const [packRes, manifestRes] = await Promise.all([
        fetch(url, { cache: "no-store" }),
        fetch("./data/processed/manifest.json", { cache: "no-store" }).catch(() => null)
      ]);

      if (!packRes.ok) {
        throw new Error(`HTTP ${packRes.status}`);
      }
      state.pack = await packRes.json();
      state.packVersion = state.pack.pack_version || version;

      if (manifestRes && manifestRes.ok) {
        state.manifest = await manifestRes.json();
      } else {
        state.manifest = { pipeline_stats: state.pack.pipeline_stats || {} };
      }

      buildQuizBank();
      updateHeaderVersionUI();
      renderAll();
      hideNotice();
    } catch (err) {
      state.pack = null;
      updateHeaderVersionUI();
      showNotice(
        `暂未读取到 ${url}（${err.message}）。请确认已通过本地静态服务器打开，且已完成阶段 B 打包（scripts/build_pack.py）。`,
        true
      );
    }
  }

  function updateHeaderVersionUI() {
    const badge = document.getElementById("packVersionBadge");
    const btn = document.getElementById("btnToggleHotUpdate");
    if (!state.pack) {
      badge.textContent = "数据包未加载";
      btn.textContent = "重新加载 v1.0.0";
      return;
    }
    badge.textContent = `当前数据包：v${state.packVersion}`;
    const nextVer = state.packVersion === "1.0.0" ? "1.0.1" : "1.0.0";
    btn.textContent = `模拟热更新：切换到 v${nextVer}`;
  }

  function showNotice(msg, isWarn = false) {
    const el = document.getElementById("globalNotice");
    el.textContent = msg;
    el.classList.remove("hidden", "warn");
    if (isWarn) el.classList.add("warn");
  }

  function hideNotice() {
    document.getElementById("globalNotice").classList.add("hidden");
  }

  // ==================== 4. 渲染：查词 ====================
  function renderLookup() {
    const container = document.getElementById("lookupResults");
    const hintBox = document.getElementById("deinflectHint");
    if (!state.pack) {
      container.innerHTML = `<div class="card muted">等待加载数据包……</div>`;
      return;
    }

    const q = (document.getElementById("searchInput").value || "").trim();
    const vocab = state.pack.vocab || [];
    let matched = [];
    let matchedDeinflect = null;

    if (!q) {
      matched = vocab;
      hintBox.classList.add("hidden");
    } else {
      const candidates = deinflectCandidates(q);
      const exactMatches = vocab.filter((w) => matchesWord(w, q));

      const deinflectMatches = [];
      for (const c of candidates) {
        for (const w of vocab) {
          if (w.kanji === c.base || w.kana === c.base) {
            if (!exactMatches.includes(w) && !deinflectMatches.includes(w)) {
              deinflectMatches.push(w);
              matchedDeinflect = { from: q, to: w.kanji, label: c.label };
            }
          }
        }
      }
      matched = [...deinflectMatches, ...exactMatches];

      if (matchedDeinflect) {
        hintBox.textContent = `变形还原命中：「${matchedDeinflect.from}」→「${matchedDeinflect.to}」（${matchedDeinflect.label}）`;
        hintBox.classList.remove("hidden");
      } else {
        hintBox.classList.add("hidden");
      }
    }

    if (!matched.length) {
      container.innerHTML = `<div class="card muted">未找到与「${escapeHtml(q)}」匹配的词条。</div>`;
      return;
    }

    container.innerHTML = matched.map((w) => {
      const prog = getProgressFor(w.id);
      const qaBadge = renderQaBadge(w.qa_status);
      const layerLabel = w.word_layer === "wago" ? "和语" : "汉语";
      return `
        <article class="card">
          <div class="row-between">
            <div class="word-head">
              <span class="word-kanji">${escapeHtml(w.kanji)}</span>
              <span class="word-kana">${escapeHtml(w.kana)}</span>
              <span class="badge pitch-badge">声调 [${w.pitch_accent}]</span>
              <span class="badge">${escapeHtml(w.level)}</span>
              <span class="badge">${layerLabel}</span>
              ${qaBadge}
            </div>
            <button class="btn btn-ghost btn-speak" data-speak="${escapeAttr(w.kana)}" type="button">🔊 朗读</button>
          </div>
          <p><strong>释义：</strong>${escapeHtml(w.meaning_zh)}</p>
          ${w.on_layer_note ? `<p><span class="badge badge-primary">${escapeHtml(w.on_layer_note)}</span></p>` : ""}
          ${w.example_ja ? `
            <div class="example-box">
              <div class="row-between">
                <span>${escapeHtml(w.example_ja)}</span>
                <button class="btn btn-ghost btn-speak" data-speak="${escapeAttr(w.example_ja)}" type="button">🔊 读例句</button>
              </div>
              <div class="muted">${escapeHtml(w.example_zh || "")}</div>
            </div>
          ` : `<div class="muted">（仅含底库锚点，暂无已通过校验的例句）</div>`}
          ${prog.note ? `<p class="muted"><strong>个人笔记：</strong>${escapeHtml(prog.note)}</p>` : ""}
        </article>
      `;
    }).join("");
  }

  function matchesWord(w, q) {
    const fields = [
      w.id,
      w.kanji,
      w.kana,
      w.meaning_zh,
      w.on_layer_note || "",
      ...(w.tags || [])
    ];
    return fields.some((f) => String(f).includes(q));
  }

  // ==================== 5. 渲染：背词翻卡 ====================
  function renderStudy() {
    const box = document.getElementById("flashcardBox");
    const counter = document.getElementById("studyCounter");
    const noteInput = document.getElementById("cardNoteInput");
    const meta = document.getElementById("cardProgressMeta");

    if (!state.pack || !state.pack.vocab.length) {
      box.innerHTML = `<p class="muted">等待加载词库……</p>`;
      return;
    }

    const vocab = state.pack.vocab;
    state.studyIndex = ((state.studyIndex % vocab.length) + vocab.length) % vocab.length;
    const w = vocab[state.studyIndex];
    const prog = getProgressFor(w.id);

    counter.textContent = `${state.studyIndex + 1} / ${vocab.length}（ID: ${w.id}）`;
    noteInput.value = prog.note || "";
    meta.textContent = prog.updated_at
      ? `复习次数：${prog.review_count}｜当前间隔：${prog.interval_days} 天｜更新于：${new Date(prog.updated_at).toLocaleString()}`
      : "尚未记录复习进度";

    box.innerHTML = `
      <div class="row-between">
        <div class="word-head">
          <span class="word-kanji">${escapeHtml(w.kanji)}</span>
          <span class="word-kana">${escapeHtml(w.kana)}</span>
          <span class="badge pitch-badge">声调 [${w.pitch_accent}]</span>
          <span class="badge">${escapeHtml(w.level)}</span>
          ${renderQaBadge(w.qa_status)}
        </div>
        <button class="btn btn-ghost btn-speak" data-speak="${escapeAttr(w.kana)}" type="button">🔊 朗读</button>
      </div>
      ${state.cardFlipped ? `
        <hr class="divider" />
        <p><strong>释义：</strong>${escapeHtml(w.meaning_zh)}</p>
        ${w.on_layer_note ? `<p><span class="badge badge-primary">${escapeHtml(w.on_layer_note)}</span></p>` : ""}
        ${w.example_ja ? `
          <div class="example-box">
            <div>${escapeHtml(w.example_ja)}</div>
            <div class="muted">${escapeHtml(w.example_zh || "")}</div>
          </div>
        ` : `<p class="muted">暂无已校验例句</p>`}
      ` : `<p class="muted">点击下方「翻卡查看释义与例句」检验记忆。</p>`}
    `;
  }

  // ==================== 6. 渲染：语法卡 ====================
  function renderGrammar() {
    const list = document.getElementById("grammarList");
    if (!state.pack) {
      list.innerHTML = `<div class="card muted">等待加载语法卡……</div>`;
      return;
    }

    const grammar = state.pack.grammar || [];
    const byId = Object.fromEntries(grammar.map((g) => [g.id, g]));

    list.innerHTML = grammar.map((g) => {
      const stages = g.four_stage || {};
      const confusables = (g.confusable_ids || [])
        .map((cid) => {
          const target = byId[cid];
          const label = target ? `${target.pattern} (${cid})` : cid;
          return `<button class="chip btn-jump-grammar" data-target="${escapeAttr(cid)}" type="button">易混对比：${escapeHtml(label)}</button>`;
        })
        .join(" ");

      const quiz = g.quiz;
      return `
        <article class="card" id="grammar-card-${escapeAttr(g.id)}">
          <div class="row-between">
            <div class="word-head">
              <span class="word-kanji">${escapeHtml(g.pattern)}</span>
              <span class="badge">${escapeHtml(g.level)}</span>
              <span class="badge">${escapeHtml(g.id)}</span>
              ${renderQaBadge(g.qa_status)}
            </div>
            <button class="btn btn-ghost btn-speak" data-speak="${escapeAttr(g.example_ja)}" type="button">🔊 读例句</button>
          </div>
          <p><strong>核心含义：</strong>${escapeHtml(g.meaning_zh)}</p>
          ${confusables ? `<div class="quick-chips">${confusables}</div>` : ""}
          <div class="stage-grid">
            <div class="stage-item"><strong>1. 实词源头</strong>${escapeHtml(stages.origin || "")}</div>
            <div class="stage-item"><strong>2. 文法化路径</strong>${escapeHtml(stages.shift || "")}</div>
            <div class="stage-item"><strong>3. 现代用法</strong>${escapeHtml(stages.modern_usage || "")}</div>
            <div class="stage-item"><strong>4. 语感与辨析</strong>${escapeHtml(stages.nuance || "")}</div>
          </div>
          <div class="example-box">
            <div>${escapeHtml(g.example_ja)}</div>
            <div class="muted">${escapeHtml(g.example_zh)}</div>
          </div>
          ${quiz ? `
            <div class="grammar-mini-quiz" data-gid="${escapeAttr(g.id)}" data-ans="${quiz.answer_index}">
              <p><strong>顺手 1 题：</strong>${escapeHtml(quiz.question)}</p>
              <div class="quiz-options">
                ${quiz.options.map((opt, idx) => `
                  <button class="quiz-option btn-mini-opt" data-idx="${idx}" type="button">${String.fromCharCode(65 + idx)}. ${escapeHtml(opt)}</button>
                `).join("")}
              </div>
              <p class="mini-feedback muted"></p>
            </div>
          ` : ""}
        </article>
      `;
    }).join("");
  }

  // ==================== 7. 渲染：做题（正式复习 vs 自由刷题） ====================
  function buildQuizBank() {
    if (!state.pack) {
      state.quizItems = [];
      return;
    }
    const items = [];
    // 语法题
    for (const g of state.pack.grammar || []) {
      if (g.quiz) {
        items.push({
          refId: g.id,
          kind: "语法",
          prompt: `【${g.level} 语法】${g.quiz.question}`,
          options: g.quiz.options,
          answerIndex: g.quiz.answer_index,
          explanation: g.quiz.explanation
        });
      }
    }
    // 词汇四选一
    const vocab = state.pack.vocab || [];
    vocab.slice(0, 5).forEach((w, idx) => {
      const distractors = vocab.filter((x) => x.id !== w.id).slice(idx % 3, (idx % 3) + 3);
      const rawOpts = [w.meaning_zh, ...distractors.map((d) => d.meaning_zh)];
      const answerIdx = idx % rawOpts.length;
      // 确定性旋转，避免答案总在 A
      const rotated = rawOpts.map((_, i) => rawOpts[(i - answerIdx + rawOpts.length) % rawOpts.length]);
      items.push({
        refId: w.id,
        kind: "词汇",
        prompt: `【${w.level} 词汇】「${w.kanji}（${w.kana}）[${w.pitch_accent}]」的中文释义是？`,
        options: rotated,
        answerIndex: answerIdx,
        explanation: `「${w.kanji}」读作「${w.kana}」，声调 [${w.pitch_accent}]，意为：${w.meaning_zh}。`
      });
    });
    state.quizItems = items;
    state.quizIndex = 0;
  }

  function renderQuiz() {
    const box = document.getElementById("quizContainer");
    const desc = document.getElementById("quizModeDesc");
    const btnRev = document.getElementById("btnModeReview");
    const btnFree = document.getElementById("btnModeFree");

    const isReview = state.quizMode === "review";
    btnRev.className = isReview ? "btn btn-primary" : "btn btn-ghost";
    btnFree.className = !isReview ? "btn btn-primary" : "btn btn-ghost";
    desc.textContent = isReview
      ? "当前为【正式复习】模式：作答后会更新对应词条/语法卡的下次复习间隔与时间戳。"
      : "当前为【自由刷题】模式：仅实时判分，严格不修改任何复习间隔或时间戳。";

    if (!state.quizItems.length) {
      box.innerHTML = `<p class="muted">等待加载题库……</p>`;
      return;
    }

    const q = state.quizItems[state.quizIndex];
    const prog = getProgressFor(q.refId);

    box.innerHTML = `
      <div class="row-between">
        <span class="badge badge-primary">第 ${state.quizIndex + 1} / ${state.quizItems.length} 题（关联 ID：${q.refId}）</span>
        <span class="muted">当前间隔：${prog.interval_days} 天｜复习次数：${prog.review_count}</span>
      </div>
      <p style="font-size:1.05rem;margin:12px 0;"><strong>${escapeHtml(q.prompt)}</strong></p>
      <div class="quiz-options">
        ${q.options.map((opt, idx) => `
          <button class="quiz-option btn-quiz-opt" data-idx="${idx}" type="button">${String.fromCharCode(65 + idx)}. ${escapeHtml(opt)}</button>
        `).join("")}
      </div>
      <div id="quizFeedback" class="notice hidden" style="margin-top:12px;"></div>
      <div class="study-actions">
        <button id="btnNextQuiz" class="btn btn-ghost" type="button">下一题</button>
      </div>
    `;
  }

  // ==================== 8. 同步与备份（id + updated_at 智能合并） ====================
  async function exportProgressJson() {
    const payload = {
      schema: "jp_pwa_progress_v1",
      exported_at: new Date().toISOString(),
      records: state.progress
    };
    const result = await downloadTextFile(
      JSON.stringify(payload, null, 2),
      `jp_progress_backup_${new Date().toISOString().slice(0, 10)}.json`,
      "application/json"
    );
    if (result.canceled) {
      showSyncMsg("已取消导出进度 JSON。");
    } else if (result.path) {
      showSyncMsg(`已导出本地进度 JSON 至：${result.path}`);
    } else {
      showSyncMsg("已导出本地进度 JSON（仅含 id、间隔、时间戳与笔记，不含词库正文）。");
    }
  }

  function importProgressJson(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || "{}"));
        const incoming = sanitizeProgressMap(parsed.records || parsed);
        let updated = 0;
        let skippedOlder = 0;

        for (const [id, inc] of Object.entries(incoming)) {
          const cur = state.progress[id];
          const curTs = cur?.updated_at ? Date.parse(cur.updated_at) : 0;
          const incTs = inc?.updated_at ? Date.parse(inc.updated_at) : 0;

          if (!cur || incTs > curTs) {
            state.progress[id] = inc;
            updated += 1;
          } else {
            skippedOlder += 1;
          }
        }
        saveProgress();
        renderStudy();
        renderLookup();
        showSyncMsg(`智能合并完成：采纳更新 ${updated} 条，跳过旧时间戳 ${skippedOlder} 条（未覆盖新笔记）。`);
      } catch (err) {
        showSyncMsg(`导入失败：JSON 格式不正确（${err.message}）。`, true);
      }
    };
    reader.readAsText(file, "utf-8");
  }

  async function exportNotesMarkdown() {
    const vocabMap = Object.fromEntries((state.pack?.vocab || []).map((w) => [w.id, w]));
    const grammarMap = Object.fromEntries((state.pack?.grammar || []).map((g) => [g.id, g]));
    const lines = [
      `# 日语学习笔记导出`,
      ``,
      `- 导出时间：${new Date().toLocaleString()}`,
      `- 数据包版本：v${state.packVersion}`,
      ``
    ];
    const entries = Object.entries(state.progress);
    if (!entries.length) {
      lines.push("（当前暂无学习记录或笔记）");
    } else {
      for (const [id, prog] of entries) {
        const item = vocabMap[id] || grammarMap[id];
        const title = item ? (item.kanji ? `${item.kanji}（${item.kana}）` : item.pattern) : id;
        lines.push(`## ${title} \`${id}\``);
        lines.push(`- 复习次数：${prog.review_count}｜当前间隔：${prog.interval_days} 天｜更新时间：${prog.updated_at || "-"}`);
        if (prog.note) {
          lines.push(`- 个人笔记：${prog.note}`);
        }
        lines.push("");
      }
    }
    const result = await downloadTextFile(
      lines.join("\n"),
      `jp_study_notes_${new Date().toISOString().slice(0, 10)}.md`,
      "text/markdown;charset=utf-8"
    );
    if (result.canceled) {
      showSyncMsg("已取消导出 Markdown 学习笔记。");
    } else if (result.path) {
      showSyncMsg(`已导出 Markdown 学习笔记至：${result.path}`);
    } else {
      showSyncMsg("已导出 Markdown 学习笔记。");
    }
  }

  function renderProgressPreview() {
    const el = document.getElementById("progressRawPreview");
    if (el) {
      el.textContent = JSON.stringify(state.progress, null, 2);
    }
  }

  function showSyncMsg(msg, isWarn = false) {
    const el = document.getElementById("syncStatusMsg");
    el.textContent = msg;
    el.classList.remove("hidden", "warn");
    if (isWarn) el.classList.add("warn");
  }

  // ==================== 9. 关于 / 状态页 ====================
  function renderAbout() {
    const grid = document.getElementById("pipelineStatsGrid");
    const breakdown = document.getElementById("qaLabelBreakdown");
    const issueLink = document.getElementById("githubIssueLink");

    const stats = state.manifest?.pipeline_stats || state.pack?.pipeline_stats || {};
    grid.innerHTML = [
      { label: "已通过校验 (verified)", val: stats.verified ?? "-" },
      { label: "剩余存疑 (dispute)", val: stats.dispute_remaining ?? "-" },
      { label: "熔断隔离 (quarantined)", val: stats.quarantined ?? "-" },
      { label: "底库词汇数", val: stats.seed_vocab ?? (state.pack?.vocab?.length ?? "-") },
      { label: "底库语法卡", val: stats.seed_grammar ?? (state.pack?.grammar?.length ?? "-") }
    ].map((t) => `
      <div class="stat-tile">
        <div class="num">${escapeHtml(String(t.val))}</div>
        <div class="muted">${escapeHtml(t.label)}</div>
      </div>
    `).join("");

    const counts = {};
    for (const item of [...(state.pack?.vocab || []), ...(state.pack?.grammar || [])]) {
      const st = item.qa_status || "seed_only";
      counts[st] = (counts[st] || 0) + 1;
    }
    const envLabel = isTauriEnv ? "Tauri App" : "Web 浏览器";
    breakdown.innerHTML = `
      <p><strong>当前数据包 qa_status 诚实标签分布：</strong></p>
      <div class="quick-chips">
        ${Object.entries(counts).map(([k, v]) => `${renderQaBadge(k)} <span class="muted">× ${v}</span>`).join(" ")}
      </div>
      <p class="muted" style="margin-top:10px;">
        <strong>当前运行环境：</strong>${envLabel}（已接入原生 TTS、原生文件导出与外部浏览器链接打开）
      </p>
    `;

    const issueTitle = encodeURIComponent(`[词库纠错] pack v${state.packVersion} 词条反馈`);
    const issueBody = encodeURIComponent(
      `### 反馈词条 ID\n- ID: w_0001\n- 数据包版本: v${state.packVersion}\n\n### 问题描述\n（请描述声调、例句或释义需要修订之处）\n`
    );
    issueLink.href = `https://github.com/camel21495-source/nihongo-smoke-test/issues/new?title=${issueTitle}&body=${issueBody}`;
  }

  // ==================== 10. 工具函数与事件绑定 ====================
  function renderQaBadge(status) {
    if (status === "web_arbitrated_passed") {
      return `<span class="badge badge-ok">QA: 网页盲审通过</span>`;
    }
    if (status === "lint_passed") {
      return `<span class="badge badge-ok">QA: 自动硬检通过</span>`;
    }
    return `<span class="badge badge-warn">QA: 仅底库锚点</span>`;
  }

  async function downloadTextFile(content, filename, mime) {
    // 在 Tauri 环境中调用后端原生落盘命令，避免 WebView 中 <a download> 静默失效
    const invoke = getTauriInvoke();
    if (isTauriEnv && typeof invoke === "function") {
      try {
        const savedPath = await invoke("export_text_file", { filename, content });
        if (!savedPath) {
          return { canceled: true, path: null };
        }
        return { canceled: false, path: String(savedPath) };
      } catch (err) {
        showSyncMsg(`原生导出失败，将尝试浏览器下载回退：${err?.message || err}`, true);
      }
    }

    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    return { canceled: false, path: null };
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function escapeAttr(str) {
    return escapeHtml(str).replace(/'/g, "&#39;");
  }

  function renderAll() {
    renderLookup();
    renderStudy();
    renderGrammar();
    renderQuiz();
    renderProgressPreview();
    renderAbout();
  }

  function bindEvents() {
    // 顶部 Tab 切换
    document.querySelectorAll(".tab").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll(".tab").forEach((b) => b.classList.remove("active"));
        document.querySelectorAll(".panel").forEach((p) => p.classList.remove("active"));
        btn.classList.add("active");
        document.getElementById(`tab-${btn.dataset.tab}`).classList.add("active");
      });
    });

    // 热更新切换按钮
    document.getElementById("btnToggleHotUpdate").addEventListener("click", () => {
      const nextVer = state.pack && state.packVersion === "1.0.0" ? "1.0.1" : "1.0.0";
      loadPack(nextVer);
    });

    // 查词输入与快捷标签
    document.getElementById("searchInput").addEventListener("input", renderLookup);
    document.getElementById("btnClearSearch").addEventListener("click", () => {
      document.getElementById("searchInput").value = "";
      renderLookup();
    });
    document.querySelectorAll(".chip[data-query]").forEach((chip) => {
      chip.addEventListener("click", () => {
        document.getElementById("searchInput").value = chip.dataset.query;
        renderLookup();
      });
    });

    // 朗读按钮与外链拦截（事件委托）
    document.body.addEventListener("click", (e) => {
      // 在 Tauri 环境中拦截外部 http/https 链接，强制交由系统默认浏览器打开
      const extLink = e.target.closest("a[href]");
      if (extLink && isTauriEnv) {
        const href = extLink.getAttribute("href") || "";
        if (href.startsWith("https://") || href.startsWith("http://")) {
          const invoke = getTauriInvoke();
          if (typeof invoke === "function") {
            e.preventDefault();
            invoke("open_external_url", { url: href }).catch((err) => {
              showNotice(`打开外部链接失败：${err?.message || err}`, true);
            });
            return;
          }
        }
      }

      const speakBtn = e.target.closest(".btn-speak");
      if (speakBtn) {
        speakJapanese(speakBtn.dataset.speak || "");
        return;
      }

      // 易混语法互链跳转
      const jumpBtn = e.target.closest(".btn-jump-grammar");
      if (jumpBtn) {
        const targetEl = document.getElementById(`grammar-card-${jumpBtn.dataset.target}`);
        if (targetEl) {
          document.querySelectorAll(".highlight-card").forEach((el) => el.classList.remove("highlight-card"));
          targetEl.classList.add("highlight-card");
          targetEl.scrollIntoView({ behavior: "smooth", block: "center" });
        }
        return;
      }

      // 语法卡顺手 1 题
      const miniOpt = e.target.closest(".btn-mini-opt");
      if (miniOpt) {
        const wrap = miniOpt.closest(".grammar-mini-quiz");
        const ans = Number(wrap.dataset.ans);
        const chosen = Number(miniOpt.dataset.idx);
        const g = (state.pack?.grammar || []).find((x) => x.id === wrap.dataset.gid);
        wrap.querySelectorAll(".btn-mini-opt").forEach((b) => b.classList.remove("correct", "wrong"));
        miniOpt.classList.add(chosen === ans ? "correct" : "wrong");
        const fb = wrap.querySelector(".mini-feedback");
        fb.textContent = (chosen === ans ? "回答正确！" : "答错了，再看看解析：") + (g?.quiz?.explanation || "");
        return;
      }

      // 做题页选项
      const quizOpt = e.target.closest(".btn-quiz-opt");
      if (quizOpt) {
        const q = state.quizItems[state.quizIndex];
        const chosen = Number(quizOpt.dataset.idx);
        const ok = chosen === q.answerIndex;
        document.querySelectorAll(".btn-quiz-opt").forEach((b) => {
          b.disabled = true;
          const idx = Number(b.dataset.idx);
          if (idx === q.answerIndex) b.classList.add("correct");
          else if (idx === chosen) b.classList.add("wrong");
        });
        if (state.quizMode === "review") {
          updateReviewSchedule(q.refId, ok);
        }
        const fb = document.getElementById("quizFeedback");
        fb.classList.remove("hidden", "warn");
        if (!ok) fb.classList.add("warn");
        const modeNote = state.quizMode === "review"
          ? "（正式复习模式：已更新复习间隔）"
          : "（自由刷题模式：未改动复习间隔）";
        fb.textContent = `${ok ? "回答正确！" : "回答有误。"} ${q.explanation} ${modeNote}`;
        return;
      }

      if (e.target.id === "btnNextQuiz") {
        if (state.quizItems.length) {
          state.quizIndex = (state.quizIndex + 1) % state.quizItems.length;
          renderQuiz();
        }
      }
    });

    // 背词翻卡与笔记
    document.getElementById("btnFlipCard").addEventListener("click", () => {
      state.cardFlipped = !state.cardFlipped;
      renderStudy();
    });
    document.getElementById("btnPrevCard").addEventListener("click", () => {
      state.studyIndex -= 1;
      state.cardFlipped = false;
      renderStudy();
    });
    document.getElementById("btnNextCard").addEventListener("click", () => {
      state.studyIndex += 1;
      state.cardFlipped = false;
      renderStudy();
    });
    document.querySelectorAll("[data-grade]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (!state.pack?.vocab?.length) return;
        const w = state.pack.vocab[state.studyIndex];
        updateReviewSchedule(w.id, btn.dataset.grade === "good");
        renderStudy();
      });
    });
    document.getElementById("btnSaveNote").addEventListener("click", () => {
      if (!state.pack?.vocab?.length) return;
      const w = state.pack.vocab[state.studyIndex];
      const text = document.getElementById("cardNoteInput").value;
      updateNote(w.id, text);
      renderStudy();
      renderLookup();
      showNotice(`已保存词条 ${w.id}（${w.kanji}）的个人笔记。`);
    });

    // 做题模式切换
    document.getElementById("btnModeReview").addEventListener("click", () => {
      state.quizMode = "review";
      renderQuiz();
    });
    document.getElementById("btnModeFree").addEventListener("click", () => {
      state.quizMode = "free";
      renderQuiz();
    });

    // 同步与备份
    document.getElementById("btnExportJson").addEventListener("click", exportProgressJson);
    document.getElementById("inputImportJson").addEventListener("change", (e) => {
      const file = e.target.files?.[0];
      if (file) importProgressJson(file);
      e.target.value = "";
    });
    document.getElementById("btnExportMd").addEventListener("click", exportNotesMarkdown);
  }

  // 启动入口
  bindEvents();
  renderProgressPreview();
  loadPack("1.0.0");
})();
