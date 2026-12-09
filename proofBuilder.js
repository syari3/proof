import { gradeUserProof } from "./proofGrader.js";

const RULE_OPTIONS_BY_KIND = {
    equal_angle: [
        { value: "assumption", label: "仮定・問題の条件より" },
        { value: "inscribed", label: "円周角の定理より" },
        { value: "parallel_angle", label: "平行線の錯角・同位角より" },
        { value: "vertical", label: "対頂角は等しいので" },
        { value: "common", label: "共通な角なので" },
        { value: "isosceles", label: "二等辺三角形の底角より" },
        { value: "equation", label: "前の式（推移律・引き算・和）より" }
    ],
    equal_length: [
        { value: "assumption", label: "仮定・問題の条件より" },
        { value: "common", label: "共通な辺なので" },
        { value: "radius", label: "円の半径はすべて等しいので" },
        { value: "isosceles", label: "二等辺三角形になる条件（2角相等）より" },
        { value: "equation", label: "前の式（推移律・足し算・引き算）より" }
    ],
    right_angle: [
        { value: "diameter_angle", label: "直径に対する円周角より" },
        { value: "assumption", label: "仮定（垂直）より" }
    ],
    parallel: [
        { value: "assumption", label: "仮定より" },
        { value: "equation", label: "平行線の推移律より" }
    ]
};

const ANGLE_EQ_TYPES = [
    { value: "addition", label: "図より（角の足し算：∠A = ∠B + ∠C）", slots: 9 },
    { value: "exterior", label: "三角形の外角定理（外角 = 2内角の和）", slots: 9 },
    { value: "sum180_3", label: "三角形の内角の和（∠A + ∠B + ∠C = 180°）", slots: 9 },
    { value: "sum180_2", label: "一直線の角・補角（∠A + ∠B = 180°）", slots: 6 }
];

const CONDITION_OPTIONS = {
    congruent: [
        "3組の辺がそれぞれ等しい",
        "2組の辺とその間の角がそれぞれ等しい",
        "1組の辺とその両端の角がそれぞれ等しい",
        "直角三角形の斜辺と他の1辺がそれぞれ等しい",
        "直角三角形の斜辺と1つの鋭角がそれぞれ等しい"
    ],
    similar: [
        "2組の角がそれぞれ等しい",
        "2組の辺の比とその間の角がそれぞれ等しい",
        "3組の辺の比がすべて等しい"
    ]
};

export class ProofBuilderController {
    constructor({ container, svgElement, onHighlightChange, getState }) {
        this.container = container;
        this.svgElement = svgElement;
        this.onHighlightChange = onHighlightChange;
        this.getState = getState;

        this.steps = [];
        this.focusedStepIdx = 0;
        this.focusedSlotIdx = 0;
        this.gradeResult = null;

        this.bindSvgClick();
    }

    reset() {
        this.steps = [];
        this.focusedStepIdx = 0;
        this.focusedSlotIdx = 0;
        this.gradeResult = null;
        this.render();
    }

    bindSvgClick() {
        this.svgElement.addEventListener("click", (e) => {
            const { geometry, points } = this.getState();
            if (!geometry || !points || this.steps.length === 0) return;

            const rect = this.svgElement.getBoundingClientRect();
            const viewBox = this.svgElement.viewBox.baseVal;
            const scaleX = (viewBox?.width || 500) / rect.width;
            const scaleY = (viewBox?.height || 400) / rect.height;
            const clickX = (e.clientX - rect.left) * scaleX;
            const clickY = (e.clientY - rect.top) * scaleY;

            let nearestId = null;
            let minDist = 24;

            for (const [id, pt] of Object.entries(points)) {
                const d = Math.hypot(pt.x - clickX, pt.y - clickY);
                if (d < minDist) {
                    minDist = d;
                    nearestId = id;
                }
            }

            if (!nearestId) return;

            const step = this.steps[this.focusedStepIdx];
            if (!step) return;

            step.slots[this.focusedSlotIdx] = nearestId;
            this.gradeResult = null;

            if (this.focusedSlotIdx + 1 < step.slots.length) {
                this.focusedSlotIdx++;
            }

            this.syncHighlight();
            this.render();
        });
    }

    addStep(kind, options = {}) {
        const relationType = options.relationType ?? "congruent";
        const eqSubType = options.eqSubType ?? "addition";

        let slotCount = 6;
        if (kind === "equal_length" || kind === "parallel") slotCount = 4;
        else if (kind === "right_angle") slotCount = 3;
        else if (kind === "angle_equation") {
            slotCount = eqSubType === "sum180_2" ? 6 : 9;
        }

        const defaultRule = RULE_OPTIONS_BY_KIND[kind]?.[0]?.value ?? "";

        const newStep = {
            kind,
            rule: defaultRule,
            relationType,
            eqSubType,
            conditionName: CONDITION_OPTIONS[relationType]?.[0] ?? "",
            slots: Array(slotCount).fill(""),
            deps: []
        };

        this.steps.push(newStep);
        this.focusedStepIdx = this.steps.length - 1;
        this.focusedSlotIdx = 0;
        this.gradeResult = null;
        this.syncHighlight();
        this.render();
    }

    syncHighlight() {
        const step = this.steps[this.focusedStepIdx];
        if (!step) {
            this.onHighlightChange(null);
            return;
        }

        const s = step.slots;
        if (step.kind === "equal_angle") {
            const angles = [];
            if (s[0] && s[1] && s[2]) {
                angles.push({ points: [s[0], s[1], s[2]], showTick: true, theme: "primary" });
            }
            if (s[3] && s[4] && s[5]) {
                angles.push({ points: [s[3], s[4], s[5]], showTick: true, theme: "secondary" });
            }
            this.onHighlightChange({ angles });
        } else if (step.kind === "right_angle") {
            const rightAngles = s[0] && s[1] && s[2] ? [{ points: [s[0], s[1], s[2]] }] : [];
            this.onHighlightChange({ rightAngles });
        } else if (step.kind === "equal_length" || step.kind === "parallel") {
            const segments = [];
            if (s[0] && s[1]) segments.push({ points: [s[0], s[1]], theme: "primary" });
            if (s[2] && s[3]) segments.push({ points: [s[2], s[3]], theme: "secondary" });
            this.onHighlightChange({ segments });
        } else if (step.kind === "segment_addition") {
            const segments = [];
            if (s[2] && s[3]) segments.push({ points: [s[2], s[3]], theme: "primary" });
            if (s[4] && s[5]) segments.push({ points: [s[4], s[5]], theme: "secondary" });
            this.onHighlightChange({ segments });
        } else if (step.kind === "angle_equation") {
            const angles = [];
            if (step.eqSubType === "addition" || step.eqSubType === "exterior") {
                if (s[0] && s[1] && s[2]) angles.push({ points: [s[0], s[1], s[2]], showTick: false, theme: "secondary" });
                if (s[3] && s[4] && s[5]) angles.push({ points: [s[3], s[4], s[5]], showTick: false, theme: "primary" });
                if (s[6] && s[7] && s[8]) angles.push({ points: [s[6], s[7], s[8]], showTick: false, theme: "primary" });
            } else {
                const count = step.eqSubType === "sum180_3" ? 3 : 2;
                for (let k = 0; k < count; k++) {
                    if (s[k * 3] && s[k * 3 + 1] && s[k * 3 + 2]) {
                        angles.push({
                            points: [s[k * 3], s[k * 3 + 1], s[k * 3 + 2]],
                            showTick: false,
                            theme: k % 2 === 1 ? "secondary" : "primary"
                        });
                    }
                }
            }
            this.onHighlightChange({ angles });
        } else if (step.kind === "triangle_relation") {
            const segments = [];
            if (s[0] && s[1]) segments.push({ points: [s[0], s[1]], theme: "primary" });
            if (s[1] && s[2]) segments.push({ points: [s[1], s[2]], theme: "primary" });
            if (s[2] && s[0]) segments.push({ points: [s[2], s[0]], theme: "primary" });
            if (s[3] && s[4]) segments.push({ points: [s[3], s[4]], theme: "secondary" });
            if (s[4] && s[5]) segments.push({ points: [s[4], s[5]], theme: "secondary" });
            if (s[5] && s[3]) segments.push({ points: [s[5], s[3]], theme: "secondary" });
            this.onHighlightChange({ segments });
        }
    }

    render() {
        const { geometry, parameter } = this.getState();
        this.container.replaceChildren();

        if (!geometry) {
            this.container.innerHTML = `<p class="placeholder-text">先に過去問を選ぶか「問題を自動生成」を押してください。</p>`;
            return;
        }

        const pointIds = Object.keys(geometry.points ?? {});

        const hint = document.createElement("div");
        hint.className = "svg-hint-bar";
        hint.textContent = "💡 黄色く光っている空欄は、左の図形の点を直接クリックしても入力できます！";
        this.container.appendChild(hint);

        // 1. ブロック追加パレット
        const palette = document.createElement("div");
        palette.className = "builder-palette";
        palette.innerHTML = `<div class="palette-title">＋ 証明ステップを追加</div>`;

        const btnRow = document.createElement("div");
        btnRow.className = "palette-buttons";

        const addButtons = [
            { label: "＋ 角が等しい (∠=∠)", action: () => this.addStep("equal_angle") },
            { label: "＋ 辺が等しい (=)", action: () => this.addStep("equal_length") },
            { label: "＋ 直角 (∠=90°)", action: () => this.addStep("right_angle") },
            { label: "＋ 平行 (∥)", action: () => this.addStep("parallel") },
            { label: "＋ 角の足し算・外角・180°", action: () => this.addStep("angle_equation", { eqSubType: "addition" }) },
            { label: "＋ 辺の足し算 (= +)", action: () => this.addStep("segment_addition") },
            { label: "★ 合同の結論 (△≡△)", action: () => this.addStep("triangle_relation", { relationType: "congruent" }), isGoal: true },
            { label: "★ 相似の結論 (△∽△)", action: () => this.addStep("triangle_relation", { relationType: "similar" }), isGoal: true }
        ];

        for (const b of addButtons) {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = `palette-btn ${b.isGoal ? "goal-btn" : ""}`;
            btn.textContent = b.label;
            btn.addEventListener("click", b.action);
            btnRow.appendChild(btn);
        }
        palette.appendChild(btnRow);
        this.container.appendChild(palette);

        // 2. 組み立て中のステップ一覧
        const list = document.createElement("div");
        list.className = "builder-steps";

        this.steps.forEach((step, idx) => {
            const evalInfo = this.gradeResult?.stepEvaluations?.[idx];
            const card = document.createElement("div");
            card.className = [
                "builder-card",
                idx === this.focusedStepIdx ? "focused" : "",
                evalInfo ? (evalInfo.ok ? "grade-ok" : "grade-ng") : ""
            ].join(" ");

            card.addEventListener("click", (e) => {
                if (e.target.closest("select, button, input, label")) return;

                if (this.focusedStepIdx !== idx) {
                    this.focusedStepIdx = idx;
                    this.focusedSlotIdx = 0;
                    this.render();
                }
                // ★必ず render() の「あと」でハイライトをかける
                this.syncHighlight();
            });



            // ヘッダー
            const header = document.createElement("div");
            header.className = "builder-card-header";
            header.innerHTML = `<span class="step-badge">ステップ (${idx + 1})</span>`;

            const actions = document.createElement("div");
            actions.className = "card-actions";
            if (idx > 0) {
                const upBtn = document.createElement("button");
                upBtn.type = "button";
                upBtn.className = "icon-btn";
                upBtn.textContent = "↑";
                upBtn.addEventListener("click", (e) => {
                    e.stopPropagation();
                    [this.steps[idx - 1], this.steps[idx]] = [this.steps[idx], this.steps[idx - 1]];
                    this.focusedStepIdx = idx - 1;
                    this.gradeResult = null;
                    this.render();
                });
                actions.appendChild(upBtn);
            }
            const delBtn = document.createElement("button");
            delBtn.type = "button";
            delBtn.className = "icon-btn danger";
            delBtn.textContent = "削除";
            delBtn.addEventListener("click", (e) => {
                e.stopPropagation();
                this.steps.splice(idx, 1);
                this.focusedStepIdx = Math.max(0, this.steps.length - 1);
                this.gradeResult = null;
                this.syncHighlight();
                this.render();
            });
            actions.appendChild(delBtn);
            header.appendChild(actions);
            card.appendChild(header);
            // スロット生成ヘルパー
            const makeSlot = (slotIdx) => {
                const sel = document.createElement("select");
                sel.className = `slot-select ${idx === this.focusedStepIdx && slotIdx === this.focusedSlotIdx ? "active-target" : ""
                    }`;
                const emptyOpt = document.createElement("option");
                emptyOpt.value = "";
                emptyOpt.textContent = "□";
                sel.appendChild(emptyOpt);

                for (const pId of pointIds) {
                    const opt = document.createElement("option");
                    opt.value = pId;
                    opt.textContent = pId;
                    if (step.slots[slotIdx] === pId) opt.selected = true;
                    sel.appendChild(opt);
                }

                // ★修正：プルダウンを開いたまま黄色枠を即座に移動させる
                sel.addEventListener("focus", (e) => {
                    e.stopPropagation();
                    this.focusedStepIdx = idx;
                    this.focusedSlotIdx = slotIdx;
                    this.container.querySelectorAll(".slot-select.active-target").forEach((el) => {
                        el.classList.remove("active-target");
                    });
                    sel.classList.add("active-target");
                    this.container.querySelectorAll(".builder-card.focused").forEach((el) => {
                        el.classList.remove("focused");
                    });
                    card.classList.add("focused");
                    this.syncHighlight();
                });

                sel.addEventListener("change", (e) => {
                    e.stopPropagation();
                    step.slots[slotIdx] = e.target.value;
                    // 入力したら次の空欄へ自動で黄色枠を進める
                    if (e.target.value && slotIdx + 1 < step.slots.length) {
                        this.focusedSlotIdx = slotIdx + 1;
                    }
                    this.gradeResult = null;
                    this.syncHighlight();
                    this.render();
                });

                return sel;
            };

            // ★追加：記号とスロットを改行させずにひとまとまりにするヘルパー
            const makeTerm = (prefix, ...slotIndices) => {
                const span = document.createElement("span");
                span.className = "term-group";
                if (prefix) span.append(prefix);
                for (const sIdx of slotIndices) {
                    span.appendChild(makeSlot(sIdx));
                }
                return span;
            };

            const makeOp = (text) => {
                const span = document.createElement("span");
                span.className = "eq-operator";
                span.textContent = text;
                return span;
            };

            const bodyRow = document.createElement("div");
            bodyRow.className = "builder-row";

            // ルール選択肢を持つ基本ブロック
            if (RULE_OPTIONS_BY_KIND[step.kind]) {
                const ruleSel = document.createElement("select");
                ruleSel.className = "rule-select";
                for (const rOpt of RULE_OPTIONS_BY_KIND[step.kind]) {
                    const opt = document.createElement("option");
                    opt.value = rOpt.value;
                    opt.textContent = rOpt.label;
                    if (step.rule === rOpt.value) opt.selected = true;
                    ruleSel.appendChild(opt);
                }
                ruleSel.addEventListener("change", (e) => {
                    step.rule = e.target.value;
                    this.gradeResult = null;
                });
                bodyRow.appendChild(ruleSel);

                if (step.kind === "equal_angle") {
                    bodyRow.append(makeTerm("∠", 0, 1, 2), makeOp("="), makeTerm("∠", 3, 4, 5));
                } else if (step.kind === "equal_length") {
                    bodyRow.append(makeTerm("", 0, 1), makeOp("="), makeTerm("", 2, 3));
                } else if (step.kind === "right_angle") {
                    bodyRow.append(makeTerm("∠", 0, 1, 2), makeOp("= 90°"));
                } else if (step.kind === "parallel") {
                    bodyRow.append(makeTerm("", 0, 1), makeOp("∥"), makeTerm("", 2, 3));
                }
                card.appendChild(bodyRow);
            } else if (step.kind === "segment_addition") {
                bodyRow.append(
                    makeOp("図より、"),
                    makeTerm("", 0, 1),
                    makeOp("="),
                    makeTerm("", 2, 3),
                    makeOp("+"),
                    makeTerm("", 4, 5)
                );
                card.appendChild(bodyRow);
            } else if (step.kind === "angle_equation") {
                const eqSel = document.createElement("select");
                eqSel.className = "rule-select";
                for (const eqOpt of ANGLE_EQ_TYPES) {
                    const opt = document.createElement("option");
                    opt.value = eqOpt.value;
                    opt.textContent = eqOpt.label;
                    if (step.eqSubType === eqOpt.value) opt.selected = true;
                    eqSel.appendChild(opt);
                }
                eqSel.addEventListener("change", (e) => {
                    step.eqSubType = e.target.value;
                    const needed = step.eqSubType === "sum180_2" ? 6 : 9;
                    step.slots = Array(needed).fill("");
                    this.focusedSlotIdx = 0;
                    this.gradeResult = null;
                    this.syncHighlight();
                    this.render();
                });
                bodyRow.appendChild(eqSel);
                card.appendChild(bodyRow);

                const eqRow = document.createElement("div");
                eqRow.className = "builder-row";
                if (step.eqSubType === "addition" || step.eqSubType === "exterior") {
                    eqRow.append(
                        makeTerm("∠", 0, 1, 2),
                        makeOp("="),
                        makeTerm("∠", 3, 4, 5),
                        makeOp("+"),
                        makeTerm("∠", 6, 7, 8)
                    );
                } else if (step.eqSubType === "sum180_3") {
                    eqRow.append(
                        makeTerm("∠", 0, 1, 2),
                        makeOp("+"),
                        makeTerm("∠", 3, 4, 5),
                        makeOp("+"),
                        makeTerm("∠", 6, 7, 8),
                        makeOp("= 180°")
                    );
                } else if (step.eqSubType === "sum180_2") {
                    eqRow.append(
                        makeTerm("∠", 0, 1, 2),
                        makeOp("+"),
                        makeTerm("∠", 3, 4, 5),
                        makeOp("= 180°")
                    );
                }
                card.appendChild(eqRow);
            } else if (step.kind === "triangle_relation") {
                bodyRow.append(
                    makeTerm("△", 0, 1, 2),
                    makeOp("と"),
                    makeTerm("△", 3, 4, 5),
                    makeOp("において、")
                );
                const condRow = document.createElement("div");
                condRow.className = "builder-row";
                const condSel = document.createElement("select");
                condSel.className = "cond-select";
                for (const cName of CONDITION_OPTIONS[step.relationType] ?? []) {
                    const opt = document.createElement("option");
                    opt.value = cName;
                    opt.textContent = cName;
                    if (step.conditionName === cName) opt.selected = true;
                    condSel.appendChild(opt);
                }
                condSel.addEventListener("change", (e) => {
                    step.conditionName = e.target.value;
                    this.gradeResult = null;
                });

                const symbol = step.relationType === "congruent" ? "≡" : "∽";
                const tri1Name = `${step.slots[0] || "□"}${step.slots[1] || "□"}${step.slots[2] || "□"}`;
                const tri2Name = `${step.slots[3] || "□"}${step.slots[4] || "□"}${step.slots[5] || "□"}`;

                condRow.append(
                    condSel,
                    makeOp(`ので、 △${tri1Name} ${symbol} △${tri2Name}`)
                );
                card.appendChild(bodyRow);
                card.appendChild(condRow);
            }

            // 前のステップ番号の引用チェックボックス
            if (idx > 0) {
                const depDiv = document.createElement("div");
                depDiv.className = "dep-checks";
                depDiv.textContent = "根拠にする番号：";
                for (let prev = 1; prev <= idx; prev++) {
                    const label = document.createElement("label");
                    label.className = "dep-chip";
                    const cb = document.createElement("input");
                    cb.type = "checkbox";
                    cb.checked = step.deps.includes(prev);
                    cb.addEventListener("change", () => {
                        if (cb.checked) {
                            if (!step.deps.includes(prev)) step.deps.push(prev);
                        } else {
                            step.deps = step.deps.filter((d) => d !== prev);
                        }
                        this.gradeResult = null;
                    });
                    label.append(cb, `${prev}`);
                    depDiv.appendChild(label);
                }
                card.appendChild(depDiv);
            }
            if (evalInfo) {
                const fb = document.createElement("div");
                fb.className = `grade - feedback ${evalInfo.ok ? "ok" : "ng"}`;
                fb.textContent = `${evalInfo.ok ? "⭕" : "❌"} ${evalInfo.message}`;
                card.appendChild(fb);
            }
            list.appendChild(card);
        });
        this.container.appendChild(list);
        // 3. 採点ボタン
        const submitBtn = document.createElement("button");
        submitBtn.type = "button";
        submitBtn.className = "grade-submit-btn";
        submitBtn.textContent = "✅ 組み立てた証明を採点する";
        submitBtn.addEventListener("click", () => {
            this.gradeResult = gradeUserProof(geometry, { P: parameter }, this.steps);
            this.render();
        });
        this.container.appendChild(submitBtn);
        // 4. 総合判定メッセージ
        if (this.gradeResult) {
            const summary = document.createElement("div");
            summary.className = `grade - summary ${this.gradeResult.isAllCorrect ? "perfect" : "needs-fix"}`;
            summary.textContent = this.gradeResult.summary;
            this.container.appendChild(summary);
        }
    }
}