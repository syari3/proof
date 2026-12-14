// 数値を丸数字に変換（1 -> ①, 2 -> ② ...）
function toCircledNumber(num) {
    if (num >= 1 && num <= 20) {
        return String.fromCharCode(0x2460 + num - 1);
    }
    return `(${num})`;
}

// ========================================
// 角の名前の統一・正規化ヘルパー
// ========================================

// 2つの角が「同じ角（頂点が同じで、2本の半直線の方向が一致）」か判定する
function isSameGeometricAngle(ang1, ang2, points) {
    if (!ang1 || !ang2 || ang1.length !== 3 || ang2.length !== 3) return false;

    // 頂点が違えば別の角
    if (ang1[1] !== ang2[1]) return false;

    // 文字として完全に同じ（または腕の左右逆転）なら同じ角
    if (
        (ang1[0] === ang2[0] && ang1[2] === ang2[2]) ||
        (ang1[0] === ang2[2] && ang1[2] === ang2[0])
    ) {
        return true;
    }

    // 座標データがない場合は文字一致のみで判定
    if (!points) return false;

    const V = points[ang1[1]];
    if (!V) return false;

    const getDir = (ptId) => {
        const P = points[ptId];
        if (!P) return null;
        const dx = P.x - V.x;
        const dy = P.y - V.y;
        const len = Math.hypot(dx, dy);
        if (len < 1e-8) return null;
        return { x: dx / len, y: dy / len };
    };

    const u1 = getDir(ang1[0]);
    const u2 = getDir(ang1[2]);
    const v1 = getDir(ang2[0]);
    const v2 = getDir(ang2[2]);

    if (!u1 || !u2 || !v1 || !v2) return false;

    const isSameDir = (a, b) =>
        Math.abs(a.x * b.y - a.y * b.x) < 1e-5 && a.x * b.x + a.y * b.y > 0.999;

    return (
        (isSameDir(u1, v1) && isSameDir(u2, v2)) ||
        (isSameDir(u1, v2) && isSameDir(u2, v1))
    );
}

// 証明全体で使う「角のマスター表記リスト」を構築する
function buildCanonicalAngleRegistry(proofSteps, goal, points) {
    // { canonical: ["E", "A", "G"], role: "tri1" | "tri2" | "sub_tri" | "other" }
    const registry = [];

    const register = (ang, role = "other") => {
        if (!ang || ang.length !== 3) return;
        const existing = registry.find((item) =>
            isSameGeometricAngle(item.canonical, ang, points)
        );
        if (!existing) {
            registry.push({ canonical: [...ang], role });
        }
    };

    // 1. 【最優先】ゴールの2つの三角形の内角を登録（対応順を保持）
    if (
        goal &&
        (goal.type === "congruent_triangle" || goal.type === "similar_triangle") &&
        goal.triangles?.length === 2
    ) {
        const [t1, t2] = goal.triangles;
        // △ABC なら ∠BAC, ∠ABC, ∠ACB の順
        const t1Angles = [
            [t1[1], t1[0], t1[2]],
            [t1[0], t1[1], t1[2]],
            [t1[0], t1[2], t1[1]]
        ];
        const t2Angles = [
            [t2[1], t2[0], t2[2]],
            [t2[0], t2[1], t2[2]],
            [t2[0], t2[2], t2[1]]
        ];
        t1Angles.forEach((a) => register(a, "tri1"));
        t2Angles.forEach((a) => register(a, "tri2"));
    } else if (goal && goal.type === "equal_angle" && goal.angles?.length === 2) {
        register(goal.angles[0], "tri1");
        register(goal.angles[1], "tri2");
    } else if (goal && goal.type === "equal_length" && goal.segments?.length === 2) {
        // 2辺が共通の頂点を持つ場合（例: PA と PC -> 頂点P、底角 ∠PAC と ∠PCA）
        const [s1, s2] = goal.segments;
        const common = s1.find((p) => s2.includes(p));
        if (common) {
            const b1 = s1.find((p) => p !== common);
            const b2 = s2.find((p) => p !== common);
            if (b1 && b2) {
                register([common, b1, b2], "tri1");
                register([common, b2, b1], "tri2");
            }
        }
    }

    // 2. 【第2優先】途中の三角形（外角・内角の和・二等辺三角形）の頂点を使った角を登録
    for (const step of proofSteps) {
        if (step.triangle && step.triangle.length === 3) {
            const [A, B, C] = step.triangle;
            const triAngles = [
                [B, A, C],
                [A, B, C],
                [A, C, B]
            ];
            // ステップ内に登場する角のうち、その三角形の頂点だけで構成されるものを優先登録
            const stepAngles = [
                ...(step.angles ?? []),
                ...(step.remoteAngles ?? []),
                ...(step.equalAngles ?? [])
            ];
            for (const sa of stepAngles) {
                const matched = triAngles.find((ta) =>
                    isSameGeometricAngle(ta, sa, points)
                );
                if (matched) {
                    register(matched, "sub_tri");
                }
            }
        }
    }

    // 3. 【第3優先】証明ステップに登場する残りの角を初出順に登録
    for (const step of proofSteps) {
        const textAngles = [...(step.conclusion?.matchAll(/∠([A-Z]{3})/g) ?? [])].map(
            (m) => m[1].split("")
        );
        for (const ang of textAngles) {
            register(ang, "other");
        }
    }

    return registry;
}

// 指定した角（3文字配列）に対応するマスター情報を取得
function lookupCanonical(ang, registry, points) {
    return registry.find((item) =>
        isSameGeometricAngle(item.canonical, ang, points)
    );
}

// 文章内のすべての「∠XYZ」をマスター表記に置換する
function replaceAnglesInText(text, registry, points) {
    if (!text) return text;
    return text.replace(/∠([A-Z]{3})/g, (_, letters) => {
        const ang = letters.split("");
        const found = lookupCanonical(ang, registry, points);
        return found ? `∠${found.canonical.join("")}` : `∠${letters}`;
    });
}

function formatConclusionWithCanonical(step, registry, points) {
    let conclusion = replaceAnglesInText(step.conclusion, registry, points);

    if (step.type === "equal_angle" && step.angles?.length === 2) {
        const item1 = lookupCanonical(step.angles[0], registry, points);
        const item2 = lookupCanonical(step.angles[1], registry, points);

        if (item1 && item2) {
            const name1 = item1.canonical.join("");
            const name2 = item2.canonical.join("");

            // ① 右辺に tri1 が来ていて左辺が tri1 でないなら、tri1 を左へ（tri1 = ○）
            if (item2.role === "tri1" && item1.role !== "tri1") {
                conclusion = `∠${name2} = ∠${name1}`;
            }
            // ② 左辺に tri2 が来ていて右辺が tri2 でないなら、tri2 を右へ（○ = tri2）
            else if (item1.role === "tri2" && item2.role !== "tri2") {
                conclusion = `∠${name2} = ∠${name1}`;
            }
            // ③ それ以外（両方 other や sub_tri など）は元の順番のまま
            else {
                conclusion = `∠${name1} = ∠${name2}`;
            }
        }
    }

    return conclusion;
}


// ========================================
// 辺の名前の統一・正規化ヘルパー
// ========================================

function buildCanonicalSegmentRegistry(proofSteps, goal) {
    const registry = [];

    const register = (seg) => {
        if (!seg || seg.length !== 2) return;
        const key = [...seg].sort().join("");
        if (!registry.some((item) => item.key === key)) {
            registry.push({ key, canonical: seg.join("") });
        }
    };

    // 1. ゴールの辺を最優先で登録
    if (goal?.type === "equal_length" && goal.segments?.length === 2) {
        register(goal.segments[0]);
        register(goal.segments[1]);
    } else if (
        (goal?.type === "congruent_triangle" || goal?.type === "similar_triangle") &&
        goal.triangles?.length === 2
    ) {
        const [t1, t2] = goal.triangles;
        [
            [t1[0], t1[1]], [t1[1], t1[2]], [t1[0], t1[2]],
            [t2[0], t2[1]], [t2[1], t2[2]], [t2[0], t2[2]]
        ].forEach(register);
    }

    // 2. 証明ステップ内の辺を初出順に登録
    for (const step of proofSteps) {
        if (step.segments?.length === 2) {
            step.segments.forEach(register);
        }
        if (step.equalSegments?.length === 2) {
            step.equalSegments.forEach(register);
        }
    }

    return registry;
}

function replaceSegmentsInText(text, segRegistry) {
    if (!text || !segRegistry || segRegistry.length === 0) return text;
    // 単独の2文字アルファベット（∠や△や弧の直後ではないもの）を置換
    return text.replace(/(?<![A-Z∠△弧])([A-Z]{2})(?![A-Z])/g, (match) => {
        const key = match.split("").sort().join("");
        const found = segRegistry.find((item) => item.key === key);
        return found ? found.canonical : match;
    });
}

// ========================================
// 証明の文章フォーマット本体
// ========================================

// 証明の冒頭宣言（ゴールに応じた書き出し）を作る
function formatOpening(goal) {
    if (!goal) return "";

    if (goal.type === "congruent_triangle" || goal.type === "similar_triangle") {
        const [tri1, tri2] = goal.triangles;
        return `△${tri1.join("")} と △${tri2.join("")} において、`;
    }

    if (goal.type === "equal_length") {
        const [seg1, seg2] = goal.segments;
        const common = seg1.find((p) => seg2.includes(p));
        if (common) {
            const others = [...seg1, ...seg2].filter((p) => p !== common);
            if (others.length === 2) {
                return `△${common}${others.join("")} において、`;
            }
        }
    }

    return "";
}

// 1ステップ分の根拠と結論を模範解答の1文に整形する
function formatStepSentence(step, isLastStep, registry, points, segRegistry, goal) { // ★第5引数を追加
    const numMark = toCircledNumber(step.stepNumber);
    // ★角を置換したあと、辺も置換する
    let conclusionText = replaceSegmentsInText(
        formatConclusionWithCanonical(step, registry, points),
        segRegistry
    );

    // 前のステップ番号の引用（例: "①，②より、"）
    const deps = step.depNumbers ?? [];
    const depPrefix =
        deps.length > 0
            ? `${deps.map(toCircledNumber).join("，")}より、`
            : "";

    // 最終ステップ（合同・相似・結論の締め）
    if (isLastStep) {
        if (step.type === "congruent_triangle" || step.type === "similar_triangle") {
            const conditionPart = step.reason.split("において、")[1] ?? step.reason;
            const symbol = step.type === "congruent_triangle" ? "≡" : "∽";
            const finalConclusion =
                goal?.triangles?.length === 2
                    ? `△${goal.triangles[0].join("")} ${symbol} △${goal.triangles[1].join("")}`
                    : conclusionText;
            return `${depPrefix}${conditionPart}ので、\n${finalConclusion}`;
        }
        if (step.type === "equal_length") {
            // ★修正：source を問わず、goal.segments の順番（PA = PC）をそのまま使う
            const finalConclusion =
                goal?.segments?.length === 2
                    ? `${goal.segments[0].join("")} = ${goal.segments[1].join("")}`
                    : conclusionText;
            if (step.source === "isosceles_triangle_converse") {
                return `${depPrefix}2つの角が等しいので二等辺三角形となり、\n${finalConclusion}`;
            }
            // その他のルールで最終結論が出た場合も、結論部分だけ goal の順番に差し替える
            conclusionText = finalConclusion;
        }
    }


    // 途中ステップの言い回し変換
    let reasonText = step.reason ?? "";

    if (
        step.rule === "等角関係の推移律" ||
        step.rule === "等長関係の推移律" ||
        step.rule?.startsWith("等式の性質") ||
        step.rule === "内角の和・180°の性質"
    ) {
        reasonText = "";
    } else if (
        reasonText.includes("構築定義より") ||
        reasonText.includes("設定条件より") ||
        reasonText.includes("構築条件によって") ||
        reasonText.includes("構築条件より") ||
        reasonText.includes("等長関係の定義より")
    ) {
        reasonText = "仮定より、";
    } else if (step.rule === "平行線の錯角") {
        reasonText = "平行線の錯角は等しいので、";
    } else if (step.rule === "平行線の同位角") {
        reasonText = "平行線の同位角は等しいので、";
    } else if (step.rule === "平行線になる条件") {
        const kindWord = step.source === "corresponding_angles_converse" ? "同位角" : "錯角";
        reasonText = `${kindWord}が等しいので、`;
    } else if (step.rule === "対頂角" || reasonText.includes("対頂角")) {
        reasonText = "対頂角は等しいので、";
    } else if (step.rule === "共通な辺") {
        reasonText = "共通な辺なので、";
    } else if (step.rule === "共通な角") {
        reasonText = "共通な角なので、";
    } else if (step.rule === "円の半径") {
        reasonText = "円の半径はすべて等しいので、";
    } else if (step.rule === "直径に対する円周角") {
        reasonText = "半円の弧に対する円周角だから、";
    } else if (step.rule === "垂直による直角") { // ★追加
        reasonText = "仮定より、";
    } else if (step.rule === "線分の加法" || step.rule === "角の加法") {
        reasonText = "図より、";
    } else if (step.rule === "三角形の外角定理") {
        const triMatch = reasonText.match(/三角形([A-Z]{3})/);
        const triName = triMatch ? `△${triMatch[1]}` : "三角形";
        reasonText = `${triName}で、外角と内角の関係より、`;
    } else if (step.rule === "三角形の内角の和") {
        const triMatch = reasonText.match(/三角形([A-Z]{3})/);
        const triName = triMatch ? `△${triMatch[1]}` : "三角形";
        reasonText = `${triName}の内角の和は180°なので、`;
    } else if (step.rule === "二等辺三角形の底角") {
        const triMatch = reasonText.match(/三角形([A-Z]{3})/);
        const triName = triMatch ? `△${triMatch[1]}` : "二等辺三角形";
        reasonText = `${triName}は二等辺三角形だから、底角は等しいので、`;
    } else if (step.rule === "二等辺三角形になる条件") {
        const triMatch = reasonText.match(/三角形([A-Z]{3})/);
        const triName = triMatch ? `△${triMatch[1]}` : "三角形";
        reasonText = `${triName}の2つの角が等しいので二等辺三角形となり、`;
    } else if (step.rule === "三角形の相似条件" || step.rule === "三角形の合同条件") {
        // 途中のステップで相似・合同が出てきた場合
        const conditionPart = (step.reason.split("において、")[1] ?? step.reason).replace(/（.*?）/, "");
        const triPrefix = step.reason.includes("において、")
            ? `${step.reason.split("において、")[0]}において、`
            : "";
        reasonText = `${triPrefix}${conditionPart}ので、`;
    } else if (step.rule === "相似な図形の性質") {
        reasonText = "";
    } else if (step.rule === "合同な図形の性質") {
        reasonText = step.type === "equal_length"
            ? ""
            : "";
    } else if (step.rule === "等しい弧に対する円周角" || reasonText.includes("等しいため、それらに対する円周角")) {
        // 元の文から弧の名前を抜き出して自然につなぐ
        const arcMatches = [...reasonText.matchAll(/弧\s*([A-Z]{2})/g)].map(m => m[1]);
        if (arcMatches.length === 2) {
            reasonText = `仮定より、弧${arcMatches[0]} = 弧${arcMatches[1]} で、等しい弧に対する円周角より、`;
        } else {
            reasonText = "等しい弧に対する円周角より、";
        }
    } else if (step.rule === "円周角の定理②") { // ★追加：円周角の判定より前に置く！
        const chordMatch = reasonText.match(/弦\s*([A-Z]{2})/);
        reasonText = chordMatch
            ? `弧${chordMatch[1]}で、中心角と円周角の関係より、`
            : "中心角と円周角の関係より、";
    } else if (reasonText.includes("円周角")) {
        const chordMatch = reasonText.match(/弦\s*([A-Z]{2})/);
        if (chordMatch) {
            reasonText = `弧${chordMatch[1]}に対する円周角より、`;
        } else {
            reasonText = `${reasonText.split("より")[0]}より、`;
        }
    } else {
        reasonText = reasonText ? `${replaceAnglesInText(reasonText, registry, points)}、\n` : "";
    }

    reasonText = replaceSegmentsInText(reasonText, segRegistry);


    return `${depPrefix}${reasonText}${conclusionText}  ……${numMark}`;
}

/**
 * proofSteps と goal から模範解答の全文テキストを生成する
 */
export function formatProofText(proofSteps, goal, points = null) {
    if (!proofSteps || proofSteps.length === 0) {
        return "";
    }

    // 証明全体で使う角と辺のマスター表記リストを構築
    const registry = buildCanonicalAngleRegistry(proofSteps, goal, points);
    const segRegistry = buildCanonicalSegmentRegistry(proofSteps, goal); // ★追加

    const lines = [];
    const opening = formatOpening(goal);
    if (opening) {
        lines.push(opening);
    }

    proofSteps.forEach((step, index) => {
        const isLast = index === proofSteps.length - 1;
        // ★第5引数に segRegistry を渡す
        lines.push(formatStepSentence(step, isLast, registry, points, segRegistry, goal));
    });

    return lines.join("\n");
}
