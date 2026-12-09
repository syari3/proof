import { runInference } from "./inference.js";

function normalizeAngleSimple(ang, points) {
    const [A, V, B] = ang;
    if (!points[A] || !points[V] || !points[B]) return `${V}:${[A, B].sort().join("")}`;

    const getDirKey = (PId) => {
        const dx = points[PId].x - points[V].x;
        const dy = points[PId].y - points[V].y;
        const len = Math.hypot(dx, dy);
        if (len < 1e-8) return PId;
        return `${Math.round((dx / len) * 1e5)},${Math.round((dy / len) * 1e5)}`;
    };
    return `${V}|${[getDirKey(A), getDirKey(B)].sort().join("|")}`;
}

function isSameAnglePair(pair1, pair2, points) {
    const k1a = normalizeAngleSimple(pair1[0], points);
    const k1b = normalizeAngleSimple(pair1[1], points);
    const k2a = normalizeAngleSimple(pair2[0], points);
    const k2b = normalizeAngleSimple(pair2[1], points);
    return (k1a === k2a && k1b === k2b) || (k1a === k2b && k1b === k2a);
}

function isSameSegmentPair(pair1, pair2) {
    const s1a = [...pair1[0]].sort().join("");
    const s1b = [...pair1[1]].sort().join("");
    const s2a = [...pair2[0]].sort().join("");
    const s2b = [...pair2[1]].sort().join("");
    return (s1a === s2a && s1b === s2b) || (s1a === s2b && s1b === s2a);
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
            return r === "共通な辺" || r === "共通な角";
        case "vertical":
            return r === "対頂角";
        case "inscribed":
            return r.includes("円周角") || r === "円周角の定理②" || r === "円周角の定理①" || s.includues("inscribed_angle"); 
        case "diameter_angle":
            return r === "直径に対する円周角";
        case "parallel_angle":
            return r === "平行線の錯角" || r === "平行線の同位角";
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

export function gradeUserProof(geometry, dynamicValues, userSteps) {
    const { points, results } = runInference(geometry, dynamicValues);
    const stepEvaluations = [];
    const validStepIndices = new Set();

    if (!userSteps || userSteps.length === 0) {
        return {
            isAllCorrect: false,
            summary: "証明ブロックがまだ1つもありません。ブロックを追加して組み立ててみましょう！",
            stepEvaluations: []
        };
    }

    userSteps.forEach((step, idx) => {
        const stepNum = idx + 1;

        // 1. 未入力スロットのチェック
        if (step.slots.some((v) => !v)) {
            stepEvaluations.push({
                stepNum,
                ok: false,
                message: "空欄（□）がすべて埋まっていません。"
            });
            return;
        }

        // 2. 引用番号（deps）が自分より前の正しいステップを指しているか
        const invalidDep = (step.deps ?? []).find(
            (d) => d >= stepNum || !validStepIndices.has(d)
        );
        if (invalidDep !== undefined) {
            stepEvaluations.push({
                stepNum,
                ok: false,
                message: `引用している (${invalidDep}) が自分より後ろにあるか、正しく証明できていません。`
            });
            return;
        }

        // 3. 種類ごとの真偽判定
        if (step.kind === "equal_angle") {
            const ang1 = [step.slots[0], step.slots[1], step.slots[2]];
            const ang2 = [step.slots[3], step.slots[4], step.slots[5]];

            if (normalizeAngleSimple(ang1, points) === normalizeAngleSimple(ang2, points)) {
                stepEvaluations.push({
                    stepNum,
                    ok: false,
                    message: "まったく同じ角同士を比較しています。"
                });
                return;
            }

            const matchedFacts = results.filter(
                (r) => r.type === "equal_angle" && isSameAnglePair(r.angles, [ang1, ang2], points)
            );

            if (matchedFacts.length === 0) {
                stepEvaluations.push({
                    stepNum,
                    ok: false,
                    message: `この図形では ∠${ang1.join("")} = ∠${ang2.join("")} は成り立ちません。`
                });
                return;
            }

            const ruleOk = matchedFacts.some((f) => matchesRuleCategory(step.rule, f));
            if (!ruleOk) {
                stepEvaluations.push({
                    stepNum,
                    ok: false,
                    message: `角は等しいですが、根拠（理由）が違います。（ヒント：${matchedFacts[0].rule}）`
                });
                return;
            }

            if (step.rule === "equation" && (step.deps?.length ?? 0) < 1) {
                stepEvaluations.push({
                    stepNum,
                    ok: false,
                    message: "前の式を使うときは、根拠となる前の番号にチェックを入れてください。"
                });
                return;
            }

            validStepIndices.add(stepNum);
            stepEvaluations.push({
                stepNum,
                ok: true,
                message: `OK！ ∠${ang1.join("")} = ∠${ang2.join("")} は正しく導けています。`
            });
        } else if (step.kind === "equal_length") {
            const seg1 = [step.slots[0], step.slots[1]];
            const seg2 = [step.slots[2], step.slots[3]];

            if ([...seg1].sort().join("") === [...seg2].sort().join("")) {
                stepEvaluations.push({
                    stepNum,
                    ok: false,
                    message: "まったく同じ辺同士を比較しています。"
                });
                return;
            }

            const matchedFacts = results.filter(
                (r) => r.type === "equal_length" && isSameSegmentPair(r.segments, [seg1, seg2])
            );

            if (matchedFacts.length === 0) {
                stepEvaluations.push({
                    stepNum,
                    ok: false,
                    message: `この図形では ${seg1.join("")} = ${seg2.join("")} は成り立ちません。`
                });
                return;
            }

            const ruleOk = matchedFacts.some((f) => matchesRuleCategory(step.rule, f));
            if (!ruleOk) {
                stepEvaluations.push({
                    stepNum,
                    ok: false,
                    message: `辺の長さは等しいですが、根拠（理由）が違います。（ヒント：${matchedFacts[0].rule}）`
                });
                return;
            }

            validStepIndices.add(stepNum);
            stepEvaluations.push({
                stepNum,
                ok: true,
                message: `OK！ ${seg1.join("")} = ${seg2.join("")} は正しく導けています。`
            });
        } else if (step.kind === "right_angle") {
            const ang = [step.slots[0], step.slots[1], step.slots[2]];
            const targetKey = normalizeAngleSimple(ang, points);

            const matchedFacts = results.filter(
                (r) => r.type === "right_angle" && normalizeAngleSimple(r.angle, points) === targetKey
            );

            if (matchedFacts.length === 0) {
                stepEvaluations.push({
                    stepNum,
                    ok: false,
                    message: `この図形では ∠${ang.join("")} = 90° は成り立ちません。`
                });
                return;
            }

            const ruleOk = matchedFacts.some((f) => matchesRuleCategory(step.rule, f));
            if (!ruleOk) {
                stepEvaluations.push({
                    stepNum,
                    ok: false,
                    message: `直角ですが、理由が違います。（ヒント：${matchedFacts[0].rule}）`
                });
                return;
            }

            validStepIndices.add(stepNum);
            stepEvaluations.push({
                stepNum,
                ok: true,
                message: `OK！ ∠${ang.join("")} = 90° は正しく導けています。`
            });
        } else if (step.kind === "parallel") {
            const l1 = [step.slots[0], step.slots[1]];
            const l2 = [step.slots[2], step.slots[3]];

            if ([...l1].sort().join("") === [...l2].sort().join("")) {
                stepEvaluations.push({
                    stepNum,
                    ok: false,
                    message: "同じ直線同士を指定しています。"
                });
                return;
            }

            // 方向ベクトルの外積が0かつ推論エンジンのparallel事実と一致するか確認
            const pA = points[l1[0]], pB = points[l1[1]];
            const pC = points[l2[0]], pD = points[l2[1]];
            const cross = (pB.x - pA.x) * (pD.y - pC.y) - (pB.y - pA.y) * (pD.x - pC.x);
            const lenProduct = Math.hypot(pB.x - pA.x, pB.y - pA.y) * Math.hypot(pD.x - pC.x, pD.y - pC.y);

            const hasParallelFact = results.some((r) => r.type === "parallel");
            if (!hasParallelFact || lenProduct < 1e-8 || Math.abs(cross) / lenProduct > 1e-5) {
                stepEvaluations.push({
                    stepNum,
                    ok: false,
                    message: `この図形では ${l1.join("")} ∥ ${l2.join("")} は成り立ちません。`
                });
                return;
            }

            validStepIndices.add(stepNum);
            stepEvaluations.push({
                stepNum,
                ok: true,
                message: `OK！ ${l1.join("")} ∥ ${l2.join("")} は正しく導けています。`
            });
        } else if (step.kind === "segment_addition") {
            // whole = part1 + part2 (slots: [w1, w2, p1a, p1b, p2a, p2b])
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
                stepEvaluations.push({
                    stepNum,
                    ok: false,
                    message: `図より ${whole.join("")} = ${part1.join("")} + ${part2.join("")} という線分の足し算は成り立ちません。`
                });
                return;
            }

            validStepIndices.add(stepNum);
            stepEvaluations.push({
                stepNum,
                ok: true,
                message: `OK！ 線分の足し算（${whole.join("")} = ${part1.join("")} + ${part2.join("")}）は正しいです。`
            });
        } else if (step.kind === "angle_equation") {
            const subType = step.eqSubType; // "addition" | "exterior" | "sum180_3" | "sum180_2"

            if (subType === "addition" || subType === "exterior") {
                // whole = part1 + part2 (slots: 0..2 = whole, 3..5 = part1, 6..8 = part2)
                const whole = [step.slots[0], step.slots[1], step.slots[2]];
                const p1 = [step.slots[3], step.slots[4], step.slots[5]];
                const p2 = [step.slots[6], step.slots[7], step.slots[8]];

                const wKey = normalizeAngleSimple(whole, points);
                const pKeys = [normalizeAngleSimple(p1, points), normalizeAngleSimple(p2, points)].sort().join("+");
                const targetType = subType === "addition" ? "angle_addition" : "triangle_exterior_angle_sum";
                const matched = results.find((r) => {
                    if (r.type !== targetType) return false;
                    if (subType === "addition") {
                        const rw = normalizeAngleSimple(r.angles.at(-1), points);
                        const rp = r.angles.slice(0, -1).map((a) => normalizeAngleSimple(a, points)).sort().join("+");
                        return rw === wKey && rp === pKeys;
                    } else {
                        const rw = normalizeAngleSimple(r.exteriorAngle, points);
                        const rp = r.remoteAngles.map((a) => normalizeAngleSimple(a, points)).sort().join("+");
                        return rw === wKey && rp === pKeys;
                    }
                });
                if (!matched) {
                    const label = subType === "addition" ? "角の足し算" : "三角形の外角定理";
                    stepEvaluations.push({
                        stepNum,
                        ok: false,
                        message: `${label}として ∠${whole.join("")} = ∠${p1.join("")} + ∠${p2.join("")} は成り立ちません。`
                    });
                    return;
                }
                validStepIndices.add(stepNum);
                stepEvaluations.push({
                    stepNum,
                    ok: true,
                    message: `OK！ ∠${whole.join("")} = ∠${p1.join("")} + ∠${p2.join("")} は正しく導けています。`
                });
            } else if (subType === "sum180_3" || subType === "sum180_2") {
                const count = subType === "sum180_3" ? 3 : 2;
                const userAngs = [];
                for (let k = 0; k < count; k++) {
                    userAngs.push([step.slots[k * 3], step.slots[k * 3 + 1], step.slots[k * 3 + 2]]);
                }
                const userKeys = userAngs.map((a) => normalizeAngleSimple(a, points)).sort().join("+");
                const targetType = subType === "sum180_3" ? "triangle_angle_sum" : "straight_angle_sum";
                const matched = results.find((r) => {
                    if (r.type !== targetType || r.angles.length !== count) return false;
                    const rKeys = r.angles.map((a) => normalizeAngleSimple(a, points)).sort().join("+");
                    return rKeys === userKeys;
                });
                if (!matched) {
                    const label = subType === "sum180_3" ? "三角形の内角の和" : "一直線の角（補角）";
                    stepEvaluations.push({
                        stepNum,
                        ok: false,
                        message: `${label}の和が180°になる組み合わせと一致しません。`
                    });
                    return;
                }
                validStepIndices.add(stepNum);
                stepEvaluations.push({
                    stepNum,
                    ok: true,
                    message: `OK！ 180°の関係式が正しく導けています。`
                });
            }
        } else if (step.kind === "triangle_relation") {
            const tri1 = [step.slots[0], step.slots[1], step.slots[2]];
            const tri2 = [step.slots[3], step.slots[4], step.slots[5]];
            const targetType =
                step.relationType === "congruent" ? "congruent_triangle" : "similar_triangle";
            const matchedFact = results.find((r) => {
                if (r.type !== targetType) return false;
                const [rt1, rt2] = r.triangles;
                const forward =
                    rt1.join("") === tri1.join("") && rt2.join("") === tri2.join("");
                const backward =
                    rt1.join("") === tri2.join("") && rt2.join("") === tri1.join("");
                return forward || backward;
            });
            if (!matchedFact) {
                stepEvaluations.push({
                    stepNum,
                    ok: false,
                    message: `△${tri1.join("")} と △${tri2.join("")} の関係が成り立たないか、頂点の対応順がずれています。`
                });
                return;
            }
            if (!matchedFact.reason.includes(step.conditionName)) {
                stepEvaluations.push({
                    stepNum,
                    ok: false,
                    message: `三角形の関係は正しいですが、条件が違います。（ヒント：${matchedFact.reason.split("において、")[1] ?? ""}）`
                });
                return;
            }
            const requiredDeps = targetType === "similar_triangle" && step.conditionName.includes("2組の角") ? 2 : 3;
            if ((step.deps?.length ?? 0) < requiredDeps) {
                stepEvaluations.push({
                    stepNum,
                    ok: false,
                    message: `条件を満たすために必要な根拠（前の番号）を ${requiredDeps}つ チェックしてください。`
                });
                return;
            }
            validStepIndices.add(stepNum);
            stepEvaluations.push({
                stepNum,
                ok: true,
                message: `OK！ ${matchedFact.conclusion} が正しく証明されました。`
            });
        }
    });
    // 4. 全体のゴール達成チェック（三角形の合同・相似 ＆ 辺の長さ・角の等しさに対応）
    const allStepsOk = stepEvaluations.every((e) => e.ok);
    const lastStep = userSteps.at(-1);
    let goalReached = false;
    if (allStepsOk && geometry.goal && lastStep) {
        const g = geometry.goal;
        if (
            (g.type === "congruent_triangle" || g.type === "similar_triangle") &&
            lastStep.kind === "triangle_relation"
        ) {
            const gType =
                lastStep.relationType === "congruent" ? "congruent_triangle" : "similar_triangle";
            if (g.type === gType) {
                const t1 = [lastStep.slots[0], lastStep.slots[1], lastStep.slots[2]].join("");
                const t2 = [lastStep.slots[3], lastStep.slots[4], lastStep.slots[5]].join("");
                const gt1 = g.triangles[0].join("");
                const gt2 = g.triangles[1].join("");
                goalReached = (t1 === gt1 && t2 === gt2) || (t1 === gt2 && t2 === gt1);
            }
        } else if (g.type === "equal_length" && lastStep.kind === "equal_length") {
            const seg1 = [lastStep.slots[0], lastStep.slots[1]];
            const seg2 = [lastStep.slots[2], lastStep.slots[3]];
            goalReached = isSameSegmentPair([seg1, seg2], g.segments);
        } else if (g.type === "equal_angle" && lastStep.kind === "equal_angle") {
            const ang1 = [lastStep.slots[0], lastStep.slots[1], lastStep.slots[2]];
            const ang2 = [lastStep.slots[3], lastStep.slots[4], lastStep.slots[5]];
            goalReached = isSameAnglePair([ang1, ang2], g.angles, points);
        }
    }
    if (allStepsOk && goalReached) {
        return {
            isAllCorrect: true,
            summary: "🎉 完全正解です！論理のつながりも結論もバッチリです。",
            stepEvaluations
        };
    }
    if (allStepsOk && !goalReached) {
        return {
            isAllCorrect: false,
            summary: "途中までのステップはすべて正しいですが、まだ証明目標（ゴール）に到達していません。",
            stepEvaluations
        };
    }
    return {
        isAllCorrect: false,
        summary: "赤い枠（❌）のステップを見直して、もう一度「採点する」を押してみましょう。",
        stepEvaluations
    };
}