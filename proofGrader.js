import {
    runInference,
    normalizeAngle,
    normalizeEqualAnglePair,
    normalizeSegment,
    normalizeEqualLength,
    normalizeLine,
    normalizeParallel,
    isPointOnLine
} from "./inference.js";

function isSameAnglePair(pair1, pair2, points) {
    return normalizeEqualAnglePair(pair1, points) === normalizeEqualAnglePair(pair2, points);
}

function isSameSegmentPair(pair1, pair2) {
    return normalizeEqualLength(pair1) === normalizeEqualLength(pair2);
}

// 半直線の方向一致判定（弧・直径の端点チェック用）
function matchesArcForAngle(ang, arcPts, points) {
    const [p1, V, p2] = ang;
    const [arcA, arcB] = arcPts;
    if (!points[p1] || !points[V] || !points[p2] || !points[arcA] || !points[arcB]) {
        return false;
    }
    const isSameRay = (rayEnd, targetPt) => {
        const dx1 = points[rayEnd].x - points[V].x;
        const dy1 = points[rayEnd].y - points[V].y;
        const dx2 = points[targetPt].x - points[V].x;
        const dy2 = points[targetPt].y - points[V].y;
        const len1 = Math.hypot(dx1, dy1);
        const len2 = Math.hypot(dx2, dy2);
        if (len1 < 1e-8 || len2 < 1e-8) return false;
        const cross = Math.abs(dx1 * dy2 - dy1 * dx2) / (len1 * len2);
        const dot = (dx1 * dx2 + dy1 * dy2) / (len1 * len2);
        return cross < 1e-5 && dot > 0.999;
    };
    return (
        (isSameRay(p1, arcA) && isSameRay(p2, arcB)) ||
        (isSameRay(p1, arcB) && isSameRay(p2, arcA))
    );
}

function hasSameVertexCorrespondence(userTri1, userTri2, refTri1, refTri2) {
    const userPairs = [
        `${userTri1[0]}-${userTri2[0]}`,
        `${userTri1[1]}-${userTri2[1]}`,
        `${userTri1[2]}-${userTri2[2]}`
    ].sort().join("|");

    const refForward = [
        `${refTri1[0]}-${refTri2[0]}`,
        `${refTri1[1]}-${refTri2[1]}`,
        `${refTri1[2]}-${refTri2[2]}`
    ].sort().join("|");

    const refBackward = [
        `${refTri2[0]}-${refTri1[0]}`,
        `${refTri2[1]}-${refTri1[1]}`,
        `${refTri2[2]}-${refTri1[2]}`
    ].sort().join("|");

    return userPairs === refForward || userPairs === refBackward;
}

function matchesRuleCategory(userRule, engineResult) {
    if (!userRule || userRule === "any") return true;
    const r = engineResult.rule ?? "";
    const s = engineResult.source ?? "";

    switch (userRule) {
        case "assumption":
            return (
                s === "condition" ||
                r.includes("構築") ||
                r.includes("等長関係") ||
                r.includes("等角関係") ||
                r.includes("平行関係") ||
                r.includes("直角")
            );
        case "common":
            return (
                r === "共通な辺" ||
                r === "共通な角" ||
                s === "common_side" ||
                s === "common_angle"
            );
        case "vertical":
            return r.includes("対頂角") || s === "vertical_angles";
        case "inscribed":
            return (
                (r.includes("円周角") || r === "円周角の定理②" || r === "円周角の定理①" || s.includes("inscribed_angle")) &&
                s !== "equal_arc_inscribed_angle" &&
                r !== "等しい弧に対する円周角"
            );
        case "equal_arc_inscribed":
            return s === "equal_arc_inscribed_angle" || r === "等しい弧に対する円周角";
        case "diameter_angle":
            return r === "直径に対する円周角" || r === "半円の弧に対する円周角";
        case "alternate_angle":
            return r === "平行線の錯角" || s === "alternate_angles";
        case "corresponding_angle":
            return r === "平行線の同位角" || s === "corresponding_angles";
        case "isosceles":
            return r === "二等辺三角形の底角" || r === "二等辺三角形になる条件";
        case "radius":
            return r === "円の半径";
        case "equation":
            return (
                r.includes("推移律") ||
                r.includes("等式の性質") ||
                r.includes("内角の和") ||
                r.includes("外角定理") ||
                r.includes("加法") ||
                r.includes("直角の等しさ") ||
                r.includes("補角")
            );
        default:
            return true;
    }
}

// 引用ステップからの演繹チェック（inference.js の normalizeAngle を使用）
function canDeduceAngleEqualityFromCited(targetAng1, targetAng2, citedSteps, points) {
    const kTarget1 = normalizeAngle(targetAng1, points);
    const kTarget2 = normalizeAngle(targetAng2, points);
    if (kTarget1 === kTarget2) return false;

    const adj = new Map();
    const addEdge = (a, b) => {
        if (!adj.has(a)) adj.set(a, new Set());
        if (!adj.has(b)) adj.set(b, new Set());
        adj.get(a).add(b);
        adj.get(b).add(a);
    };

    const addEqs = [];
    const sum180Eqs = [];
    const doubleEqs = [];

    for (const cs of citedSteps) {
        if (!cs) continue;
        if (cs.kind === "equal_angle") {
            addEdge(
                normalizeAngle([cs.slots[0], cs.slots[1], cs.slots[2]], points),
                normalizeAngle([cs.slots[3], cs.slots[4], cs.slots[5]], points)
            );
        } else if (cs.kind === "double_angle") {
            doubleEqs.push({
                central: normalizeAngle([cs.slots[0], cs.slots[1], cs.slots[2]], points),
                inscribed: normalizeAngle([cs.slots[3], cs.slots[4], cs.slots[5]], points)
            });
        } else if (cs.kind === "right_angle") {
            addEdge(normalizeAngle([cs.slots[0], cs.slots[1], cs.slots[2]], points), "CONST_90");
        } else if (cs.kind === "angle_equation") {
            if (cs.eqSubType === "addition" || cs.eqSubType === "exterior") {
                addEqs.push({
                    whole: normalizeAngle([cs.slots[0], cs.slots[1], cs.slots[2]], points),
                    parts: [
                        normalizeAngle([cs.slots[3], cs.slots[4], cs.slots[5]], points),
                        normalizeAngle([cs.slots[6], cs.slots[7], cs.slots[8]], points)
                    ]
                });
            } else if (cs.eqSubType === "sum180_3") {
                sum180Eqs.push([
                    normalizeAngle([cs.slots[0], cs.slots[1], cs.slots[2]], points),
                    normalizeAngle([cs.slots[3], cs.slots[4], cs.slots[5]], points),
                    normalizeAngle([cs.slots[6], cs.slots[7], cs.slots[8]], points)
                ]);
            } else if (cs.eqSubType === "sum180_2") {
                const count = Math.floor(cs.slots.length / 3);
                const terms = [];
                for (let k = 0; k < count; k++) {
                    terms.push(normalizeAngle([cs.slots[k * 3], cs.slots[k * 3 + 1], cs.slots[k * 3 + 2]], points));
                }
                sum180Eqs.push(terms);
            }
        }
    }

    const isConnected = (start, goal) => {
        if (start === goal) return true;
        if (!adj.has(start) || !adj.has(goal)) return false;
        const visited = new Set([start]);
        const queue = [start];
        while (queue.length > 0) {
            const curr = queue.shift();
            if (curr === goal) return true;
            for (const nxt of adj.get(curr) ?? []) {
                if (!visited.has(nxt)) {
                    visited.add(nxt);
                    queue.push(nxt);
                }
            }
        }
        return false;
    };

    let changed = true;
    let guard = 0;
    while (changed && guard++ < 6) {
        changed = false;

        for (let i = 0; i < addEqs.length; i++) {
            for (let j = i + 1; j < addEqs.length; j++) {
                const eq1 = addEqs[i];
                const eq2 = addEqs[j];
                const [a1, b1] = eq1.parts;
                const [a2, b2] = eq2.parts;

                if (
                    ((isConnected(a1, a2) && isConnected(b1, b2)) ||
                        (isConnected(a1, b2) && isConnected(b1, a2))) &&
                    !isConnected(eq1.whole, eq2.whole)
                ) {
                    addEdge(eq1.whole, eq2.whole);
                    changed = true;
                }

                if (isConnected(eq1.whole, eq2.whole)) {
                    if (isConnected(a1, a2) && !isConnected(b1, b2)) { addEdge(b1, b2); changed = true; }
                    if (isConnected(a1, b2) && !isConnected(b1, a2)) { addEdge(b1, a2); changed = true; }
                    if (isConnected(b1, a2) && !isConnected(a1, b2)) { addEdge(a1, b2); changed = true; }
                    if (isConnected(b1, b2) && !isConnected(a1, a2)) { addEdge(a1, a2); changed = true; }
                }
            }
        }

        for (let i = 0; i < sum180Eqs.length; i++) {
            for (let j = i + 1; j < sum180Eqs.length; j++) {
                const s1 = [...sum180Eqs[i]];
                const s2 = [...sum180Eqs[j]];
                if (s1.length !== s2.length) continue;

                for (let p = s1.length - 1; p >= 0; p--) {
                    const mIdx = s2.findIndex((k) => isConnected(s1[p], k));
                    if (mIdx !== -1) {
                        s1.splice(p, 1);
                        s2.splice(mIdx, 1);
                    }
                }
                if (s1.length === 1 && s2.length === 1 && !isConnected(s1[0], s2[0])) {
                    addEdge(s1[0], s2[0]);
                    changed = true;
                }
            }
        }

        for (let i = 0; i < doubleEqs.length; i++) {
            for (let j = i + 1; j < doubleEqs.length; j++) {
                const d1 = doubleEqs[i], d2 = doubleEqs[j];
                if (isConnected(d1.inscribed, d2.inscribed) && !isConnected(d1.central, d2.central)) {
                    addEdge(d1.central, d2.central);
                    changed = true;
                }
                if (isConnected(d1.central, d2.central) && !isConnected(d1.inscribed, d2.inscribed)) {
                    addEdge(d1.inscribed, d2.inscribed);
                    changed = true;
                }
            }
        }
    }
    return isConnected(kTarget1, kTarget2);
}

function canDeduceSegmentEqualityFromCited(targetSeg1, targetSeg2, citedSteps) {
    const norm = (s) => [...s].sort().join("");
    const kTarget1 = norm(targetSeg1);
    const kTarget2 = norm(targetSeg2);
    if (kTarget1 === kTarget2) return false;
    const adj = new Map();
    const addEdge = (a, b) => {
        if (!adj.has(a)) adj.set(a, new Set());
        if (!adj.has(b)) adj.set(b, new Set());
        adj.get(a).add(b);
        adj.get(b).add(a);
    };
    const addEqs = [];
    for (const cs of citedSteps) {
        if (!cs) continue;
        if (cs.kind === "equal_length") {
            addEdge(norm([cs.slots[0], cs.slots[1]]), norm([cs.slots[2], cs.slots[3]]));
        } else if (cs.kind === "segment_addition") {
            addEqs.push({
                whole: norm([cs.slots[0], cs.slots[1]]),
                parts: [norm([cs.slots[2], cs.slots[3]]), norm([cs.slots[4], cs.slots[5]])]
            });
        }
    }
    const isConnected = (start, goal) => {
        if (start === goal) return true;
        if (!adj.has(start) || !adj.has(goal)) return false;
        const visited = new Set([start]);
        const queue = [start];
        while (queue.length > 0) {
            const curr = queue.shift();
            if (curr === goal) return true;
            for (const nxt of adj.get(curr) ?? []) {
                if (!visited.has(nxt)) {
                    visited.add(nxt);
                    queue.push(nxt);
                }
            }
        }
        return false;
    };
    let changed = true;
    let guard = 0;
    while (changed && guard++ < 6) {
        changed = false;
        for (let i = 0; i < addEqs.length; i++) {
            for (let j = i + 1; j < addEqs.length; j++) {
                const eq1 = addEqs[i], eq2 = addEqs[j];
                const [a1, b1] = eq1.parts, [a2, b2] = eq2.parts;
                if (
                    ((isConnected(a1, a2) && isConnected(b1, b2)) ||
                        (isConnected(a1, b2) && isConnected(b1, a2))) &&
                    !isConnected(eq1.whole, eq2.whole)
                ) {
                    addEdge(eq1.whole, eq2.whole);
                    changed = true;
                }
                if (isConnected(eq1.whole, eq2.whole)) {
                    if (isConnected(a1, a2) && !isConnected(b1, b2)) { addEdge(b1, b2); changed = true; }
                    if (isConnected(a1, b2) && !isConnected(b1, a2)) { addEdge(b1, a2); changed = true; }
                    if (isConnected(b1, a2) && !isConnected(a1, b2)) { addEdge(a1, b2); changed = true; }
                    if (isConnected(b1, b2) && !isConnected(a1, a2)) { addEdge(a1, a2); changed = true; }
                }
            }
        }
    }
    return isConnected(kTarget1, kTarget2);
}
function verifyTriangleConditionFromCited(tri1, tri2, conditionName, citedSteps, points) {
    const [A, B, C] = tri1;
    const [D, E, F] = tri2;
    const sides1 = [[A, B], [B, C], [C, A]];
    const sides2 = [[D, E], [E, F], [F, D]];
    const angles1 = [[B, A, C], [A, B, C], [A, C, B]];
    const angles2 = [[E, D, F], [D, E, F], [D, F, E]];
    const hasSideEq = (idx) => {
        const s1 = sides1[idx], s2 = sides2[idx];
        return citedSteps.some(
            (cs) =>
                cs?.kind === "equal_length" &&
                isSameSegmentPair([[cs.slots[0], cs.slots[1]], [cs.slots[2], cs.slots[3]]], [s1, s2])
        );
    };
    const hasAngleEq = (idx) => {
        const a1 = angles1[idx], a2 = angles2[idx];
        const k1 = normalizeAngle(a1, points);
        const k2 = normalizeAngle(a2, points);
        if (k1 === k2) {
            return citedSteps.some(
                (cs) =>
                    cs?.kind === "equal_angle" &&
                    isSameAnglePair([[cs.slots[0], cs.slots[1], cs.slots[2]], [cs.slots[3], cs.slots[4], cs.slots[5]]], [a1, a2], points)
            );
        }
        const r1 = citedSteps.some((cs) => cs?.kind === "right_angle" && normalizeAngle([cs.slots[0], cs.slots[1], cs.slots[2]], points) === k1);
        const r2 = citedSteps.some((cs) => cs?.kind === "right_angle" && normalizeAngle([cs.slots[0], cs.slots[1], cs.slots[2]], points) === k2);
        if (r1 && r2) return true;
        return citedSteps.some(
            (cs) =>
                cs?.kind === "equal_angle" &&
                isSameAnglePair([[cs.slots[0], cs.slots[1], cs.slots[2]], [cs.slots[3], cs.slots[4], cs.slots[5]]], [a1, a2], points)
        );
    };
    const hasRightAt = (idx) => {
        const k1 = normalizeAngle(angles1[idx], points);
        const k2 = normalizeAngle(angles2[idx], points);
        const r1 = citedSteps.some((cs) => cs?.kind === "right_angle" && normalizeAngle([cs.slots[0], cs.slots[1], cs.slots[2]], points) === k1);
        const r2 = citedSteps.some((cs) => cs?.kind === "right_angle" && normalizeAngle([cs.slots[0], cs.slots[1], cs.slots[2]], points) === k2);
        return r1 && r2;
    };
    if (conditionName === "3組の辺がそれぞれ等しい") {
        return hasSideEq(0) && hasSideEq(1) && hasSideEq(2);
    }
    if (conditionName === "2組の辺とその間の角がそれぞれ等しい") {
        return (
            (hasSideEq(0) && hasSideEq(2) && hasAngleEq(0)) ||
            (hasSideEq(0) && hasSideEq(1) && hasAngleEq(1)) ||
            (hasSideEq(1) && hasSideEq(2) && hasAngleEq(2))
        );
    }
    if (conditionName === "1組の辺とその両端の角がそれぞれ等しい") {
        return (
            (hasSideEq(0) && hasAngleEq(0) && hasAngleEq(1)) ||
            (hasSideEq(1) && hasAngleEq(1) && hasAngleEq(2)) ||
            (hasSideEq(2) && hasAngleEq(2) && hasAngleEq(0))
        );
    }
    if (conditionName === "直角三角形の斜辺と他の1辺がそれぞれ等しい") {
        for (let k = 0; k < 3; k++) {
            if (hasRightAt(k)) {
                const hyp = (k + 1) % 3;
                const leg1 = k, leg2 = (k + 2) % 3;
                if (hasSideEq(hyp) && (hasSideEq(leg1) || hasSideEq(leg2))) return true;
            }
        }
        return false;
    }
    if (conditionName === "直角三角形の斜辺と1つの鋭角がそれぞれ等しい") {
        for (let k = 0; k < 3; k++) {
            if (hasRightAt(k)) {
                const hyp = (k + 1) % 3;
                const ac1 = (k + 1) % 3, ac2 = (k + 2) % 3;
                if (hasSideEq(hyp) && (hasAngleEq(ac1) || hasAngleEq(ac2))) return true;
            }
        }
        return false;
    }
    if (conditionName === "2組の角がそれぞれ等しい") {
        const eqCount = [0, 1, 2].filter(hasAngleEq).length;
        return eqCount >= 2;
    }
    if (conditionName === "2組の辺の比とその間の角がそれぞれ等しい") {
        return (
            (hasSideEq(0) && hasSideEq(2) && hasAngleEq(0)) ||
            (hasSideEq(0) && hasSideEq(1) && hasAngleEq(1)) ||
            (hasSideEq(1) && hasSideEq(2) && hasAngleEq(2))
        );
    }
    return true;
}
export function gradeUserProof(geometry, dynamicValues, userSteps) {
    const { points, results } = runInference(geometry, dynamicValues);
    const stepEvaluations = [];
    const validStepMap = new Map();
    if (!userSteps || userSteps.length === 0) {
        return {
            isAllCorrect: false,
            summary: "証明ブロックがまだ1つもありません。ブロックを追加して組み立ててみましょう！",
            stepEvaluations: []
        };
    }
    userSteps.forEach((step, idx) => {
        const stepNum = idx + 1;
        // 0. 宣言ブロック
        if (step.kind === "declaration") {
            if (step.slots.some((v) => !v)) {
                stepEvaluations.push({ stepNum, ok: false, message: "宣言する三角形の頂点（□）をすべて選んでください。" });
                return;
            }
            const tri1 = [step.slots[0], step.slots[1], step.slots[2]];
            if (new Set(tri1).size < 3 || isPointOnLine(points[tri1[0]], points[tri1[1]], points[tri1[2]])) {
                stepEvaluations.push({ stepNum, ok: false, message: `△${tri1.join("")} は三角形になっていません。` });
                return;
            }
            if (step.declMode === "pair") {
                const tri2 = [step.slots[3], step.slots[4], step.slots[5]];
                if (new Set(tri2).size < 3 || isPointOnLine(points[tri2[0]], points[tri2[1]], points[tri2[2]])) {
                    stepEvaluations.push({ stepNum, ok: false, message: `△${tri2.join("")} は三角形になっていません。` });
                    return;
                }
                if ([...tri1].sort().join("") === [...tri2].sort().join("")) {
                    stepEvaluations.push({ stepNum, ok: false, message: "まったく同じ三角形を2つ並べています。" });
                    return;
                }
            }
            validStepMap.set(stepNum, step);
            stepEvaluations.push({ stepNum, ok: true, message: "OK！ 対象の宣言ができています。" });
            return;
        }
        // 1. 未入力チェック
        if (step.slots.some((v) => !v)) {
            stepEvaluations.push({ stepNum, ok: false, message: "空欄（□）がすべて埋まっていません。" });
            return;
        }
        // 2. 引用番号チェック
        const invalidDep = (step.deps ?? []).find((d) => d >= stepNum || !validStepMap.has(d));
        if (invalidDep !== undefined) {
            stepEvaluations.push({ stepNum, ok: false, message: `引用している (${invalidDep}) が自分より後ろにあるか、正しく証明できていません。` });
            return;
        }
        const citedSteps = (step.deps ?? []).map((d) => validStepMap.get(d));
        // 3. 種類ごとの判定（inference.js の results と完全照合）
        if (step.kind === "equal_angle") {
            const ang1 = [step.slots[0], step.slots[1], step.slots[2]];
            const ang2 = [step.slots[3], step.slots[4], step.slots[5]];
            const isSameAng = normalizeAngle(ang1, points) === normalizeAngle(ang2, points);

            if (isSameAng) {
                if (step.rule === "common") {
                    validStepMap.set(stepNum, step);
                    stepEvaluations.push({
                        stepNum,
                        ok: true,
                        message: `OK！ 共通な角として ∠${ang1.join("")} = ∠${ang2.join("")} が成り立ちます。`
                    });
                } else {
                    stepEvaluations.push({
                        stepNum,
                        ok: false,
                        message: "まったく同じ角同士を比較しています（共通な角の場合は理由で「共通より」を選んでください）。"
                    });
                }
                return;
            }

             if (step.rule === "equation") {
                if (citedSteps.length < 1 || !canDeduceAngleEqualityFromCited(ang1, ang2, citedSteps, points)) {
                    stepEvaluations.push({
                        stepNum,
                        ok: false,
                        message: `チェックを入れた根拠だけでは ∠${ang1.join("")} = ∠${ang2.join("")} を導けません。`
                    });
                    return;
                }
                validStepMap.set(stepNum, step);
                stepEvaluations.push({
                    stepNum,
                    ok: true,
                    message: `OK！ ∠${ang1.join("")} = ∠${ang2.join("")} は正しく導けています。`
                });
                return;
            }

            const matchedFacts = results.filter(
                (r) => r.type === "equal_angle" && isSameAnglePair(r.angles, [ang1, ang2], points)
            );
            if (matchedFacts.length === 0) {
                stepEvaluations.push({ stepNum, ok: false, message: `この図形では ∠${ang1.join("")} = ∠${ang2.join("")} は成り立ちません。` });
                return;
            }
            const ruleMatchedFacts = matchedFacts.filter((f) => matchesRuleCategory(step.rule, f));
            if (ruleMatchedFacts.length === 0) {
                stepEvaluations.push({ stepNum, ok: false, message: `角は等しいですが、根拠（理由）が違います。` });
                return;
            }
            const rSlots = step.reasonSlots ?? [];
            // (A-1) 円周角の定理：inference.js の fact.arc と照合
            if (step.rule === "inscribed") {
                if (rSlots.length === 2 && rSlots.every(Boolean)) {
                    const userArcKey = [...rSlots].sort().join("");
                    const arcOk = ruleMatchedFacts.some(
                        (f) => f.arc && [...f.arc].sort().join("") === userArcKey
                    );
                    if (!arcOk) {
                        stepEvaluations.push({ stepNum, ok: false, message: `弧 ${rSlots.join("")} に対する円周角になっていません。` });
                        return;
                    }
                } else if (citedSteps.length === 0) {
                    stepEvaluations.push({ stepNum, ok: false, message: `どの弧に対する円周角か（弧 □□）を入力してください。` });
                    return;
                }
            }
            // (A-2) 等しい弧に対する円周角：inference.js の fact.arcs と照合
            if (step.rule === "equal_arc_inscribed") {
                if (rSlots.length < 4 || rSlots.some((v) => !v)) {
                    stepEvaluations.push({ stepNum, ok: false, message: `等しい2つの弧（弧${rSlots[0]}${rSlots[1]} = 弧${rSlots[2]}${rSlots[3]}）をすべて入力してください。` });
                    return;
                }
                const userArcPairKey = normalizeEqualLength([[rSlots[0], rSlots[1]], [rSlots[2], rSlots[3]]]);
                const arcsOk = ruleMatchedFacts.some(
                    (f) => f.arcs && normalizeEqualLength(f.arcs) === userArcPairKey
                );
                if (!arcsOk) {
                    stepEvaluations.push({ stepNum, ok: false, message: `入力された弧（弧${rSlots[0]}${rSlots[1]} と 弧${rSlots[2]}${rSlots[3]}）が一致しません。` });
                    return;
                }
            }
            // (B) 平行線の錯角・同位角：inference.js の normalizeParallel で直線一致を検証
            if (step.rule === "alternate_angle" || step.rule === "corresponding_angle") {
                const kindLabel = step.rule === "alternate_angle" ? "錯角" : "同位角";
                const citedParallelSteps = citedSteps.filter((cs) => cs?.kind === "parallel");
                let candidateLinePairs = [];
                if (citedParallelSteps.length > 0) {
                    candidateLinePairs = citedParallelSteps.map((cs) => [
                        [cs.slots[0], cs.slots[1]],
                        [cs.slots[2], cs.slots[3]]
                    ]);
                } else {
                    if (rSlots.length < 4 || rSlots.some((v) => !v)) {
                        stepEvaluations.push({ stepNum, ok: false, message: "平行になる2直線（□□ ∥ □□）を入力するか、前の平行ステップの番号にチェックを入れてください。" });
                        return;
                    }
                    candidateLinePairs = [[[rSlots[0], rSlots[1]], [rSlots[2], rSlots[3]]]];
                }
                const parallelOk = ruleMatchedFacts.some((f) => {
                    if (!f.parallelSegments) return false;
                    const factParKey = normalizeParallel(f.parallelSegments, points);
                    return candidateLinePairs.some((pair) => normalizeParallel(pair, points) === factParKey);
                });
                if (!parallelOk) {
                    stepEvaluations.push({ stepNum, ok: false, message: `指定（または引用）された平行線の「${kindLabel}」の位置関係になっていません。` });
                    return;
                }
            }
            // (C) 二等辺三角形の底角：inference.js の fact.triangle / fact.equalSegments と照合
            if (step.rule === "isosceles") {
                if (rSlots.length < 3 || !rSlots[0] || !rSlots[1] || !rSlots[2]) {
                    stepEvaluations.push({ stepNum, ok: false, message: `どの三角形（△${rSlots[0]}${rSlots[1]}${rSlots[2]}）が二等辺三角形なのかを入力してください。` });
                    return;
                }
                const userTriKey = [rSlots[0], rSlots[1], rSlots[2]].sort().join("");
                const matchedTriFacts = ruleMatchedFacts.filter(
                    (f) => f.triangle && [...f.triangle].sort().join("") === userTriKey
                );
                if (matchedTriFacts.length === 0) {
                    stepEvaluations.push({ stepNum, ok: false, message: `△${rSlots.slice(0, 3).join("")} の底角として正しく指定されていません。` });
                    return;
                }
                const citedEqualLenSteps = citedSteps.filter((cs) => cs?.kind === "equal_length");
                if (citedEqualLenSteps.length > 0) {
                    const sideOk = matchedTriFacts.some((f) =>
                        f.equalSegments && citedEqualLenSteps.some((cs) =>
                            isSameSegmentPair([[cs.slots[0], cs.slots[1]], [cs.slots[2], cs.slots[3]]], f.equalSegments)
                        )
                    );
                    if (!sideOk) {
                        stepEvaluations.push({ stepNum, ok: false, message: `引用した辺の等式と △${rSlots.slice(0, 3).join("")} の等しい2辺が一致しません。` });
                        return;
                    }
                } else {
                    if (rSlots.length < 7 || rSlots.slice(3, 7).some((v) => !v)) {
                        stepEvaluations.push({ stepNum, ok: false, message: `二等辺三角形の等しい2辺を入力するか、前の辺のステップ番号にチェックを入れてください。` });
                        return;
                    }
                    const userSegPair = [[rSlots[3], rSlots[4]], [rSlots[5], rSlots[6]]];
                    const sideOk = matchedTriFacts.some(
                        (f) => f.equalSegments && isSameSegmentPair(userSegPair, f.equalSegments)
                    );
                    if (!sideOk) {
                        stepEvaluations.push({ stepNum, ok: false, message: `根拠に書いた2辺が二等辺三角形の等しい2辺と一致しません。` });
                        return;
                    }
                }
            }
            validStepMap.set(stepNum, step);
            stepEvaluations.push({ stepNum, ok: true, message: `OK！ ∠${ang1.join("")} = ∠${ang2.join("")} は正しく導けています。` });
        } else if (step.kind === "equal_length") {
            const seg1 = [step.slots[0], step.slots[1]];
            const seg2 = [step.slots[2], step.slots[3]];
            const isSameSeg = [...seg1].sort().join("") === [...seg2].sort().join("");

            if (isSameSeg) {
                if (step.rule === "common") {
                    // 図形上に実際に描かれている線分かどうかも念のため確認
                    const isDrawn = results.some(
                        (r) =>
                            r.type === "segment_addition" ||
                            (r.type === "equal_length" && isSameSegmentPair(r.segments, [seg1, seg2]))
                    ) || (geometry.segments ?? []).some(
                        ([a, b]) => [a, b].sort().join("") === [...seg1].sort().join("")
                    );

                    if (!isDrawn) {
                        stepEvaluations.push({
                            stepNum,
                            ok: false,
                            message: `この図形には辺 ${seg1.join("")} が描かれていません。`
                        });
                        return;
                    }

                    validStepMap.set(stepNum, step);
                    stepEvaluations.push({
                        stepNum,
                        ok: true,
                        message: `OK！ 共通な辺として ${seg1.join("")} = ${seg2.join("")} が成り立ちます。`
                    });
                } else {
                    stepEvaluations.push({
                        stepNum,
                        ok: false,
                        message: "まったく同じ辺同士を比較しています（共通な辺の場合は理由で「共通より」を選んでください）。"
                    });
                }
                return;
            }
            if (step.rule === "equation") {
                if (citedSteps.length < 1 || !canDeduceSegmentEqualityFromCited(seg1, seg2, citedSteps)) {
                    stepEvaluations.push({
                        stepNum,
                        ok: false,
                        message: `チェックを入れた根拠だけでは ${seg1.join("")} = ${seg2.join("")} を導けません。`
                    });
                    return;
                }
                validStepMap.set(stepNum, step);
                stepEvaluations.push({
                    stepNum,
                    ok: true,
                    message: `OK！ ${seg1.join("")} = ${seg2.join("")} は正しく導けています。`
                });
                return;
            }

            const matchedFacts = results.filter(
                (r) => r.type === "equal_length" && isSameSegmentPair(r.segments, [seg1, seg2])
            );
            if (matchedFacts.length === 0) {
                stepEvaluations.push({ stepNum, ok: false, message: `この図形では ${seg1.join("")} = ${seg2.join("")} は成り立ちません。` });
                return;
            }
            const ruleMatchedFacts = matchedFacts.filter((f) => matchesRuleCategory(step.rule, f));
            if (ruleMatchedFacts.length === 0) {
                stepEvaluations.push({ stepNum, ok: false, message: `辺の長さは等しいですが、根拠（理由）が違います。` });
                return;
            }
            if (step.rule === "isosceles") {
                const rSlots = step.reasonSlots ?? [];
                if (rSlots.length < 3 || !rSlots[0] || !rSlots[1] || !rSlots[2]) {
                    stepEvaluations.push({ stepNum, ok: false, message: `どの三角形（△${rSlots[0]}${rSlots[1]}${rSlots[2]}）が二等辺三角形になるのかを入力してください。` });
                    return;
                }
                const userTriKey = [rSlots[0], rSlots[1], rSlots[2]].sort().join("");
                const matchedTriFacts = ruleMatchedFacts.filter(
                    (f) => f.triangle && [...f.triangle].sort().join("") === userTriKey
                );
                if (matchedTriFacts.length === 0) {
                    stepEvaluations.push({ stepNum, ok: false, message: `${seg1.join("")} = ${seg2.join("")} を導く三角形は △${rSlots.join("")} ではありません。` });
                    return;
                }
                const hasValidBaseAngles = matchedTriFacts.some((f) =>
                    f.equalAngles && citedSteps.some((cs) =>
                        cs?.kind === "equal_angle" &&
                        isSameAnglePair(f.equalAngles, [[cs.slots[0], cs.slots[1], cs.slots[2]], [cs.slots[3], cs.slots[4], cs.slots[5]]], points)
                    )
                );
                if (!hasValidBaseAngles) {
                    stepEvaluations.push({ stepNum, ok: false, message: `2つの底角が等しいという根拠番号にチェックを入れてください。` });
                    return;
                }
            }
            validStepMap.set(stepNum, step);
            stepEvaluations.push({ stepNum, ok: true, message: `OK！ ${seg1.join("")} = ${seg2.join("")} は正しく導けています。` });
        } else if (step.kind === "right_angle") {
            const ang = [step.slots[0], step.slots[1], step.slots[2]];
            const targetKey = normalizeAngle(ang, points);
            const matchedFacts = results.filter(
                (r) => r.type === "right_angle" && normalizeAngle(r.angle, points) === targetKey
            );
            if (matchedFacts.length === 0) {
                stepEvaluations.push({ stepNum, ok: false, message: `この図形では ∠${ang.join("")} = 90° は成り立ちません。` });
                return;
            }
            if (!matchedFacts.some((f) => matchesRuleCategory(step.rule, f))) {
                stepEvaluations.push({ stepNum, ok: false, message: `直角ですが、理由が違います。` });
                return;
            }
            const rSlots = step.reasonSlots ?? [];
            if (step.rule === "diameter_angle") {
                if (rSlots.length < 2 || !rSlots[0] || !rSlots[1]) {
                    stepEvaluations.push({ stepNum, ok: false, message: `どの直径に対する円周角か（直径 ${rSlots[0]}${rSlots[1]}）を入力してください。` });
                    return;
                }
                if (!matchesArcForAngle(ang, [rSlots[0], rSlots[1]], points)) {
                    stepEvaluations.push({ stepNum, ok: false, message: `直径 ${rSlots.join("")} に対する円周角になっていません。` });
                    return;
                }
            }
            validStepMap.set(stepNum, step);
            stepEvaluations.push({ stepNum, ok: true, message: `OK！ ∠${ang.join("")} = 90° は正しく導けています。` });
        } else if (step.kind === "parallel") {
            const l1 = [step.slots[0], step.slots[1]];
            const l2 = [step.slots[2], step.slots[3]];
            const targetParKey = normalizeParallel([l1, l2], points);
            const matchedFacts = results.filter(
                (r) => r.type === "parallel" && normalizeParallel(r.lines, points) === targetParKey
            );
            if (matchedFacts.length === 0) {
                stepEvaluations.push({ stepNum, ok: false, message: `この図形では ${l1.join("")} ∥ ${l2.join("")} は成り立ちません。` });
                return;
            }
            if (step.rule === "equation") {
                if (citedSteps.filter((cs) => cs?.kind === "parallel").length < 2) {
                    stepEvaluations.push({ stepNum, ok: false, message: `平行線の推移律を使うときは、根拠となる2つの平行ステップにチェックを入れてください。` });
                    return;
                }
            }
            if (step.rule === "alternate_converse" || step.rule === "corresponding_converse") {
                const expectedSource = step.rule === "alternate_converse" ? "alternate_angles_converse" : "corresponding_angles_converse";
                const kindLabel = step.rule === "alternate_converse" ? "錯角" : "同位角";
                const citedAngleSteps = citedSteps.filter((cs) => cs?.kind === "equal_angle");
                const converseOk = matchedFacts.some(
                    (f) =>
                        f.source === expectedSource &&
                        f.equalAngles &&
                        citedAngleSteps.some((cs) =>
                            isSameAnglePair(f.equalAngles, [[cs.slots[0], cs.slots[1], cs.slots[2]], [cs.slots[3], cs.slots[4], cs.slots[5]]], points)
                        )
                );
                if (!converseOk) {
                    stepEvaluations.push({ stepNum, ok: false, message: `${kindLabel}が等しいという正しい根拠の番号にチェックを入れてください。` });
                    return;
                }
            }
            validStepMap.set(stepNum, step);
            stepEvaluations.push({ stepNum, ok: true, message: `OK！ ${l1.join("")} ∥ ${l2.join("")} は正しく導けています。` });
        } else if (step.kind === "segment_addition") {
            const whole = [step.slots[0], step.slots[1]];
            const part1 = [step.slots[2], step.slots[3]];
            const part2 = [step.slots[4], step.slots[5]];
            const wholeKey = [...whole].sort().join("");
            const partsKeys = [[...part1].sort().join(""), [...part2].sort().join("")].sort().join("+");
            const matched = results.find((r) => {
                if (r.type !== "segment_addition" || !r.equation || r.equation.parts.length !== 2) return false;
                const rw = [...r.equation.whole].sort().join("");
                const rp = r.equation.parts.map((p) => [...p].sort().join("")).sort().join("+");
                return rw === wholeKey && rp === partsKeys;
            });
            if (!matched) {
                stepEvaluations.push({ stepNum, ok: false, message: `図より ${whole.join("")} = ${part1.join("")} + ${part2.join("")} は成り立ちません。` });
                return;
            }
            validStepMap.set(stepNum, step);
            stepEvaluations.push({ stepNum, ok: true, message: `OK！ 線分の足し算は正しいです。` });
        } else if (step.kind === "angle_equation") {
            const subType = step.eqSubType;
            const rSlots = step.reasonSlots ?? [];
            if (subType === "addition" || subType === "exterior") {
                const whole = [step.slots[0], step.slots[1], step.slots[2]];
                const p1 = [step.slots[3], step.slots[4], step.slots[5]];
                const p2 = [step.slots[6], step.slots[7], step.slots[8]];
                const wKey = normalizeAngle(whole, points);
                const pKeys = [normalizeAngle(p1, points), normalizeAngle(p2, points)].sort().join("+");
                const targetType = subType === "addition" ? "angle_addition" : "triangle_exterior_angle_sum";
                const matchedList = results.filter((r) => {
                    if (r.type !== targetType) return false;
                    if (subType === "addition") {
                        const rw = normalizeAngle(r.angles.at(-1), points);
                        const rp = r.angles.slice(0, -1).map((a) => normalizeAngle(a, points)).sort().join("+");
                        return rw === wKey && rp === pKeys;
                    } else {
                        const rw = normalizeAngle(r.exteriorAngle, points);
                        const rp = r.remoteAngles.map((a) => normalizeAngle(a, points)).sort().join("+");
                        return rw === wKey && rp === pKeys;
                    }
                });
                if (matchedList.length === 0) {
                    const label = subType === "addition" ? "角の足し算" : "三角形の外角定理";
                    stepEvaluations.push({ stepNum, ok: false, message: `${label}として ∠${whole.join("")} = ∠${p1.join("")} + ∠${p2.join("")} は成り立ちません。` });
                    return;
                }
                if (subType === "exterior") {
                    if (rSlots.length < 3 || rSlots.some((v) => !v)) {
                        stepEvaluations.push({ stepNum, ok: false, message: `どの三角形（△${rSlots.join("")}）の外角なのかを入力してください。` });
                        return;
                    }
                    const userTriKey = [...rSlots].sort().join("");
                    if (!matchedList.some((r) => [...r.triangle].sort().join("") === userTriKey)) {
                        stepEvaluations.push({ stepNum, ok: false, message: `式の関係は合っていますが、△${rSlots.join("")} の外角ではありません。` });
                        return;
                    }
                }
                validStepMap.set(stepNum, step);
                stepEvaluations.push({ stepNum, ok: true, message: `OK！ ∠${whole.join("")} = ∠${p1.join("")} + ∠${p2.join("")} は正しく導けています。` });
            } else if (subType === "sum180_3" || subType === "sum180_2") {
                const count = subType === "sum180_3" ? 3 : Math.floor(step.slots.length / 3);
                const userAngs = [];
                for (let k = 0; k < count; k++) {
                    userAngs.push([step.slots[k * 3], step.slots[k * 3 + 1], step.slots[k * 3 + 2]]);
                }
                const userKeys = userAngs.map((a) => normalizeAngle(a, points)).sort().join("+");
                const targetType = subType === "sum180_3" ? "triangle_angle_sum" : "straight_angle_sum";
                const matchedList = results.filter((r) => {
                    if (r.type !== targetType || r.angles.length !== count) return false;
                    const rKeys = r.angles.map((a) => normalizeAngle(a, points)).sort().join("+");
                    return rKeys === userKeys;
                });
                if (matchedList.length === 0) {
                    const label = subType === "sum180_3" ? "三角形の内角の和" : "一直線の角（補角）";
                    stepEvaluations.push({ stepNum, ok: false, message: `${label}の和が180°になる組み合わせと一致しません。` });
                    return;
                }
                if (subType === "sum180_3") {
                    if (rSlots.length < 3 || rSlots.some((v) => !v)) {
                        stepEvaluations.push({ stepNum, ok: false, message: `どの三角形（△${rSlots.join("")}）の内角の和なのかを入力してください。` });
                        return;
                    }
                    const userTriKey = [...rSlots].sort().join("");
                    if (!matchedList.some((r) => [...r.triangle].sort().join("") === userTriKey)) {
                        stepEvaluations.push({ stepNum, ok: false, message: `足している3つの角が △${rSlots.join("")} の内角と一致しません。` });
                        return;
                    }
                }
                validStepMap.set(stepNum, step);
                stepEvaluations.push({ stepNum, ok: true, message: `OK！ 180°の関係式が正しく導けています。` });
            }
        } else if (step.kind === "triangle_relation") {
            const tri1 = [step.slots[0], step.slots[1], step.slots[2]];
            const tri2 = [step.slots[3], step.slots[4], step.slots[5]];
            const targetType = step.relationType === "congruent" ? "congruent_triangle" : "similar_triangle";
            const matchedFact = results.find((r) => {
                if (r.type !== targetType) return false;
                return hasSameVertexCorrespondence(tri1, tri2, r.triangles[0], r.triangles[1]);
            });
            if (!matchedFact) {
                stepEvaluations.push({ stepNum, ok: false, message: `△${tri1.join("")} と △${tri2.join("")} の関係が成り立たないか、対応する頂点がずれています。` });
                return;
            }
            if (!matchedFact.reason.includes(step.conditionName)) {
                stepEvaluations.push({ stepNum, ok: false, message: `三角形の関係は正しいですが、条件が違います。` });
                return;
            }
            
            if (!verifyTriangleConditionFromCited(tri1, tri2, step.conditionName, citedSteps, points)) {
                stepEvaluations.push({
                    stepNum,
                    ok: false,
                    message: `「${step.conditionName}」を使うために必要な辺や角の番号にすべてチェックが入っていないか、条件が成り立っていません。`
                });
                return;
            }

            const symbol = step.relationType === "congruent" ? "≡" : "∽";
            validStepMap.set(stepNum, step);
            stepEvaluations.push({ stepNum, ok: true, message: `OK！ △${tri1.join("")} ${symbol} △${tri2.join("")} は正しく導けています。` });
        } else if (step.kind === "double_angle") {
            const central = [step.slots[0], step.slots[1], step.slots[2]];
            const inscribed = [step.slots[3], step.slots[4], step.slots[5]];
            const rSlots = step.reasonSlots ?? [];
            if (rSlots.length < 2 || !rSlots[0] || !rSlots[1]) {
                stepEvaluations.push({ stepNum, ok: false, message: `どの弧の円周角と中心角なのかを入力してください。` });
                return;
            }
            const cKey = normalizeAngle(central, points);
            const iKey = normalizeAngle(inscribed, points);
            const userChordKey = [...rSlots].sort().join("");
            const matched = results.find(
                (r) =>
                    r.type === "angle_relation" &&
                    r.angles?.length === 2 &&
                    normalizeAngle(r.angles[0], points) === cKey &&
                    normalizeAngle(r.angles[1], points) === iKey &&
                    r.chord && [...r.chord].sort().join("") === userChordKey
            );
            if (!matched) {
                stepEvaluations.push({ stepNum, ok: false, message: `弧 ${rSlots.join("")} に対する中心角・円周角の関係として正しくありません。` });
                return;
            }
            validStepMap.set(stepNum, step);
            stepEvaluations.push({ stepNum, ok: true, message: `OK！ ∠${central.join("")} = 2∠${inscribed.join("")} は正しく導けています。` });
        }
    });
    // 4. 全体のゴール達成チェック
    const allStepsOk = stepEvaluations.every((e) => e.ok);
    const lastStep = userSteps.at(-1);
    let goalReached = false;
    let goalOrderMismatch = false;
    if (allStepsOk && geometry.goal && lastStep) {
        const g = geometry.goal;
        if ((g.type === "congruent_triangle" || g.type === "similar_triangle") && lastStep.kind === "triangle_relation") {
            const gType = lastStep.relationType === "congruent" ? "congruent_triangle" : "similar_triangle";
            if (g.type === gType) {
                const tri1 = [lastStep.slots[0], lastStep.slots[1], lastStep.slots[2]];
                const tri2 = [lastStep.slots[3], lastStep.slots[4], lastStep.slots[5]];
                const t1 = tri1.join(""), t2 = tri2.join("");
                const gt1 = g.triangles[0].join(""), gt2 = g.triangles[1].join("");
                if ((t1 === gt1 && t2 === gt2) || (t1 === gt2 && t2 === gt1)) {
                    goalReached = true;
                } else if (hasSameVertexCorrespondence(tri1, tri2, g.triangles[0], g.triangles[1])) {
                    goalOrderMismatch = true;
                }
            }
        } else if (g.type === "equal_length" && lastStep.kind === "equal_length") {
            goalReached = isSameSegmentPair([[lastStep.slots[0], lastStep.slots[1]], [lastStep.slots[2], lastStep.slots[3]]], g.segments);
        } else if (g.type === "equal_angle" && lastStep.kind === "equal_angle") {
            goalReached = isSameAnglePair([[lastStep.slots[0], lastStep.slots[1], lastStep.slots[2]], [lastStep.slots[3], lastStep.slots[4], lastStep.slots[5]]], g.angles, points);
        }
    }
    if (allStepsOk && goalReached) {
        return { isAllCorrect: true, summary: `🎉 完全正解です！論理のつながりも結論もバッチリです。`, stepEvaluations };
    }
    if (allStepsOk && goalOrderMismatch) {
        const symbol = geometry.goal.type === "congruent_triangle" ? "≡" : "∽";
        const expected = `△${geometry.goal.triangles[0].join("")} ${symbol} △${geometry.goal.triangles[1].join("")}`;
        return { isAllCorrect: false, summary: `⚠️ 惜しい！対応関係は合っていますが、最後の結論は問題文の表記（${expected}）に合わせて書きましょう。`, stepEvaluations };
    }
    if (allStepsOk && !goalReached) {
        return { isAllCorrect: false, summary: `途中までのステップはすべて正しいですが、まだ証明目標（ゴール）に到達していません。`, stepEvaluations };
    }
    return { isAllCorrect: false, summary: `赤い枠（❌）のステップを見直して、もう一度「採点する」を押してみましょう。`, stepEvaluations };
}