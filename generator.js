import { calculatePoints, findDynamicParameter } from "./renderer.js";
import { runInference, buildProofPath } from "./inference.js";

const DIFFICULTY_CONFIG = {
    easy: { label: "簡単", minSteps: 4, maxSteps: 7, targetSteps: 6, maxAttempts: 1000 },
    normal: { label: "普通", minSteps: 8, maxSteps: 13, targetSteps: 10, maxAttempts: 2000 },
    hard: { label: "難", minSteps: 11, maxSteps: 16, targetSteps: 13, maxAttempts: 2000 },
    very_hard: { label: "超難", minSteps: 15, maxSteps: 22, targetSteps: 17, maxAttempts: 2500 }
};
// ※UI側が "super_hard" を渡してくる場合も動くようにエイリアスを追加
DIFFICULTY_CONFIG.extreme = DIFFICULTY_CONFIG.very_hard;

// ========================================
// ユーティリティ関数
// ========================================
function randomInt(min, max) {
    return Math.floor(Math.random() * (max - min + 1)) + min;
}
function pickRandom(arr) {
    return arr[Math.floor(Math.random() * arr.length)];
}
function shuffle(arr) {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
}
function hasSegment(segments, a, b) {
    return segments.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
}
function addSegment(segments, a, b) {
    if (a !== b && !hasSegment(segments, a, b)) {
        segments.push([a, b]);
    }
}

// 座標から実際の角度（ラジアン）を計算
function calcAngleRad(pts, [A, V, B]) {
    if (!pts[A] || !pts[V] || !pts[B]) return NaN;
    const a1 = Math.atan2(pts[A].y - pts[V].y, pts[A].x - pts[V].x);
    const a2 = Math.atan2(pts[B].y - pts[V].y, pts[B].x - pts[V].x);
    let diff = Math.abs(a1 - a2);
    if (diff > Math.PI) diff = 2 * Math.PI - diff;
    return diff;
}

// ========================================
// Step 1: 四角形の型（90%）または 中心Oの型（10%）＋ 1つの初期条件
// ========================================
function generateStep1Base(difficulty = "normal") {
    const useCenterO = Math.random() < 0.1;
    const points = { O: { type: "fixed", x: 250, y: 200 } };
    const segments = [];
    let baseType = "";

    if (useCenterO) {
        baseType = "center_O";
        const angleB = randomInt(165, 195);
        points.A = { type: "on_circle", circle: "circle_O", angle: randomInt(65, 105) };
        points.B = { type: "on_circle", circle: "circle_O", angle: angleB };
        points.C = { type: "opposite_on_circle", circle: "circle_O", point: "B" };
        points.D = { type: "on_circle", circle: "circle_O", angle: randomInt(15, 50) };

        addSegment(segments, "B", "C");
        addSegment(segments, "O", "A");
        addSegment(segments, "O", "D");
        addSegment(segments, "A", "C");
        addSegment(segments, "B", "D");
    } else if (
        (difficulty === "hard" && Math.random() < 0.10) ||
        ((difficulty === "very_hard" || difficulty === "extreme") && Math.random() < 0.80)
    ) {
        // ★hard専用（2026年過去問型）：初期条件を2つ（AB=AC かつ AB∥CD）重ねて、深い辺・角の連鎖を作る
        baseType = "double_condition_chord";
        points.A = { type: "on_circle", circle: "circle_O", angle: randomInt(75, 105) };
        points.B = { type: "on_circle", circle: "circle_O", angle: randomInt(195, 230) };
        // 条件1：AC = AB
        points.C = {
            type: "equal_distance_on_circle",
            circle: "circle_O",
            from: "A",
            equal_to: ["A", "B"],
            exclude_endpoint: "B"
        };
        // 条件2：CD ∥ AB（または BD ∥ AC）
        points.D = {
            type: "parallel_on_circle",
            circle: "circle_O",
            through: "C",
            parallel_to: ["A", "B"]
        };
        addSegment(segments, "A", "B");
        addSegment(segments, "A", "C");
        addSegment(segments, "B", "C");
        addSegment(segments, "C", "D");
    } else {
        const subPattern = pickRandom(["equal_chord", "parallel_chord", "angle_bisector", "equal_arc"]);
        baseType = subPattern;
        points.A = { type: "on_circle", circle: "circle_O", angle: randomInt(75, 110) };
        points.B = { type: "on_circle", circle: "circle_O", angle: randomInt(195, 235) };

        if (subPattern === "equal_chord") {
            points.C = {
                type: "equal_distance_on_circle",
                circle: "circle_O",
                from: "A",
                equal_to: ["A", "B"],
                exclude_endpoint: "B"
            };
            points.D = { type: "on_circle", circle: "circle_O", angle: randomInt(15, 55) };
            addSegment(segments, "A", "B");
            addSegment(segments, "A", "C");
            addSegment(segments, "B", "C");
        } else if (subPattern === "parallel_chord") {
            points.C = { type: "on_circle", circle: "circle_O", angle: randomInt(310, 350) };
            points.D = {
                type: "parallel_on_circle",
                circle: "circle_O",
                through: "B",
                parallel_to: ["A", "C"]
            };
            addSegment(segments, "A", "C");
            addSegment(segments, "B", "D");
            addSegment(segments, "B", "C");
        } else if (subPattern === "angle_bisector") {
            points.C = { type: "on_circle", circle: "circle_O", angle: randomInt(305, 345) };
            points.D = {
                type: "angle_bisector_on_circle",
                circle: "circle_O",
                vertex: "B",
                arms: ["A", "C"]
            };
            addSegment(segments, "A", "B");
            addSegment(segments, "B", "C");
            addSegment(segments, "B", "D");
        } else {
            points.C = { type: "on_circle", circle: "circle_O", angle: randomInt(250, 280) };
            points.D = {
                type: "equal_arc_on_circle",
                circle: "circle_O",
                from: "C",
                equal_to: ["B", "C"],
                exclude_endpoint: "B"
            };
            addSegment(segments, "B", "C");
            addSegment(segments, "C", "D");
            addSegment(segments, "A", "C");
        }
    }

    return {
        version: 1,
        baseType,
        points,
        circles: { circle_O: { center: "O", radius: 160 } },
        segments,
        display: { pointLabels: true }
    };
}

// ========================================
// Step 2: 自由パーツ合成ビルダー（型を固定せず未知の予想問題を生成）
// ========================================
function attachTargetTriangles(baseGeo, difficulty = "normal") {
    const geo = structuredClone(baseGeo);
    const { points, segments } = geo;

    if (geo.baseType === "center_O") {
        const cPts = ["A", "B", "C", "D"];
        const [p1, p2] = shuffle(cPts);
        addSegment(segments, p1, p2);
        points.E = { type: "intersection", line1: ["O", "A"], line2: ["B", "D"] };

        if (Math.random() < 0.6) {
            points.F = {
                type: "parallel_on_circle",
                circle: "circle_O",
                through: pickRandom(["A", "C", "D"]),
                parallel_to: ["O", pickRandom(["A", "D"])]
            };
            addSegment(segments, points.F.through, "F");
            const other = pickRandom(cPts.filter(p => p !== points.F.through));
            addSegment(segments, "F", other);
            points.G = { type: "intersection", line1: ["O", "C"], line2: ["F", other] };
        }
        return geo;
    }

    // 1. 円周上の4点(A,B,C,D)にランダムに対角線・辺を追加し、交点Eを作る
    const circlePts = ["A", "B", "C", "D"];
    addSegment(segments, "A", "C");
    addSegment(segments, "B", "D");
    if (Math.random() < 0.7) addSegment(segments, "A", "D");
    if (Math.random() < 0.7) addSegment(segments, "B", "C");
    points.E = { type: "intersection", line1: ["A", "C"], line2: ["B", "D"] };

    const isVeryHard = difficulty === "very_hard" || difficulty === "super_hard" || difficulty === "extreme";
    const isHardOrAbove = difficulty === "hard" || isVeryHard;

    const step1CondCount = geo.baseType === "double_condition_chord" ? 2 : 1;
    const allowedGimmicks = (step1CondCount >= 2 && !isVeryHard)
        ? ["extension_inter"]
        : ["parallel", "extension_inter", "equal_dist_seg", "perp"];

    // 2. 補助点 F の生成
    let nextAux = "F";
    const gimmickProb = difficulty === "easy" ? 0.0 : (isHardOrAbove ? 1.0 : 0.75);
    // ★改善：超難では確実に F を作るため試行回数を 8 回に増やす
    const maxGimmickTries = isVeryHard ? 8 : (difficulty === "hard" ? 5 : 1);

    if (Math.random() < gimmickProb && segments.length >= 2) {
        for (let tryF = 0; tryF < maxGimmickTries; tryF++) {
            const backupSegments = [...segments];
            const gimmick = pickRandom(allowedGimmicks);
            if (gimmick === "parallel") {
                const refSeg = pickRandom(segments);
                const throughPt = pickRandom(["A", "B", "C", "D", "E"].filter(p => !refSeg.includes(p)));
                const targetSeg = pickRandom(segments.filter(s => s !== refSeg && !s.includes(throughPt)));
                if (throughPt && targetSeg) {
                    points.F = {
                        type: "parallel_line_intersection",
                        through: throughPt,
                        parallel_to: refSeg,
                        intersect_line: targetSeg
                    };
                    addSegment(segments, throughPt, "F");
                }
            } else if (gimmick === "extension_inter") {
                const [s1, s2] = shuffle(segments);
                if (new Set([...s1, ...s2]).size === 4) {
                    points.F = { type: "intersection", line1: s1, line2: s2 };
                    addSegment(segments, s1[0], "F");
                    addSegment(segments, s2[0], "F");
                }
            } else if (gimmick === "equal_dist_seg") {
                const targetSeg = pickRandom(segments);
                const refSeg = pickRandom(segments.filter(s => s !== targetSeg));
                const fromPt = pickRandom(targetSeg);
                const exclPt = targetSeg.find(p => p !== fromPt);
                if (refSeg && fromPt && exclPt) {
                    points.F = {
                        type: "equal_distance_on_segment",
                        line: targetSeg,
                        from: fromPt,
                        equal_to: refSeg,
                        exclude_endpoint: exclPt
                    };
                    const connectPt = pickRandom(circlePts.filter(p => !targetSeg.includes(p)));
                    if (connectPt) addSegment(segments, "F", connectPt);
                }
            } else if (gimmick === "perp") {
                const targetSeg = pickRandom(segments);
                const fromPt = pickRandom(circlePts.filter(p => !targetSeg.includes(p)));
                if (fromPt) {
                    points.F = { type: "perpendicular_projection", point: fromPt, line: targetSeg };
                    addSegment(segments, fromPt, "F");
                }
            }

            if (points.F && isValidGeometrySnapshot(geo, 0.5)) {
                nextAux = "G";
                break;
            } else {
                delete points.F;
                geo.segments.length = 0;
                geo.segments.push(...backupSegments);
            }
        }
    }

    // ★追加：超難では補助点 F が無いと15ステップ以上に届きにくいため、Fが無ければ早期に弾く
    if (isVeryHard && !points.F) {
        return null;
    }

    // 3. 動点 P を「円周上の弧（65%）」または「既存の線分上（35%）」に自由配置
    const allExistingPts = Object.keys(points).filter(id => id !== "O");
    if (Math.random() < 0.65) {
        const [arcA, arcB] = shuffle(circlePts);
        points.P = { type: "dynamic_on_arc", circle: "circle_O", arc: [arcA, arcB] };
        addSegment(segments, "P", arcA);
        addSegment(segments, "P", arcB);

        const targets = shuffle(allExistingPts.filter(p => p !== arcA && p !== arcB));
        if (targets.length > 0) {
            const tPt = targets[0];
            addSegment(segments, "P", tPt);

            const crossSeg = pickRandom(
                segments.filter(([x, y]) => x !== "P" && y !== "P" && x !== tPt && y !== tPt)
            );
            if (crossSeg) {
                points[nextAux] = { type: "intersection", line1: ["P", tPt], line2: crossSeg };
                if (!isValidGeometrySnapshot(geo, 0.3) || !isValidGeometrySnapshot(geo, 0.7)) {
                    delete points[nextAux];
                }
            }
        }
    } else {
        const hostSeg = pickRandom(segments);
        points.P = { type: "dynamic_on_segment", segment: hostSeg };
        const targetPt = pickRandom(allExistingPts.filter(p => !hostSeg.includes(p)));
        if (targetPt) {
            addSegment(segments, "P", targetPt);
            const crossSeg = pickRandom(
                segments.filter(
                    ([x, y]) =>
                        x !== "P" && y !== "P" &&
                        x !== targetPt && y !== targetPt &&
                        !(x === hostSeg[0] && y === hostSeg[1])
                )
            );
            if (crossSeg) {
                points[nextAux] = { type: "intersection", line1: ["P", targetPt], line2: crossSeg };
                if (!isValidGeometrySnapshot(geo, 0.3) || !isValidGeometrySnapshot(geo, 0.7)) {
                    delete points[nextAux];
                }
            }
        }
    }

    return geo;
}

// ========================================
// 幾何学的破綻チェック
// ========================================
// ★生成中の軽量チェック（距離制限なし：論理構造を優先して拾う）
function isValidGeometrySnapshot(geo, t = 0.5, checkMinDist = false) {
    let pts;
    try {
        pts = calculatePoints(geo, { P: t });
    } catch {
        return null;
    }

    const O = pts.O;
    const radius = geo.circles.circle_O.radius;
    const entries = Object.entries(pts);

    for (const [id, pt] of entries) {
        if (!pt || Number.isNaN(pt.x) || Number.isNaN(pt.y)) return null;
        if (id !== "O" && Math.hypot(pt.x - O.x, pt.y - O.y) > radius + 5) return null;
    }

    // ★最終仕上げ時(checkMinDist === true)だけ点同士の重なりをチェックする
    if (checkMinDist) {
        const minDist = radius * 0.12;
        for (let i = 0; i < entries.length; i++) {
            for (let j = i + 1; j < entries.length; j++) {
                const [id1, p1] = entries[i];
                const [id2, p2] = entries[j];
                if (id1 === "O" || id2 === "O") continue;
                if (Math.hypot(p1.x - p2.x, p1.y - p2.y) < minDist) return null;
            }
        }
    }

    return pts;
}


// ========================================
// Step 3: 目標三角形の切り出し＆「動点Pで変化する有効な条件A'」の抽出
// ========================================
// ========================================
// Step 3: 目標三角形の切り出し＆「動点Pで変化する有効な条件A'」の抽出
// ========================================
function findValidDynamicConditions(geo, difficulty = "normal") {
    const isVeryHard = difficulty === "very_hard" || difficulty === "super_hard" || difficulty === "extreme";

    const pts1 = isValidGeometrySnapshot(geo, 0.3);
    const pts2 = isValidGeometrySnapshot(geo, 0.7);
    if (!pts1 || !pts2) return [];

    // 描画されている全三角形を抽出
    const isPointOnSeg = (A, B, P) => {
        const dx = B.x - A.x, dy = B.y - A.y;
        const lenSq = dx * dx + dy * dy;
        if (lenSq < 1e-8) return false;
        const cross = Math.abs(dx * (P.y - A.y) - dy * (P.x - A.x)) / Math.sqrt(lenSq);
        if (cross > 1e-5) return false;
        const t = ((P.x - A.x) * dx + (P.y - A.y) * dy) / lenSq;
        return t >= -1e-5 && t <= 1 + 1e-5;
    };
    const isConnected = (pts, id1, id2) => {
        const p1 = pts[id1], p2 = pts[id2];
        if (!p1 || !p2) return false;
        return geo.segments.some(([s1, s2]) => {
            const a = pts[s1], b = pts[s2];
            return a && b && isPointOnSeg(a, b, p1) && isPointOnSeg(a, b, p2);
        });
    };

    const allIds = Object.keys(pts1).filter(id => id !== "O" || geo.baseType === "center_O");
    const triangles = [];
    for (let i = 0; i < allIds.length; i++) {
        for (let j = i + 1; j < allIds.length; j++) {
            for (let k = j + 1; k < allIds.length; k++) {
                const [a, b, c] = [allIds[i], allIds[j], allIds[k]];
                const dx1 = pts1[b].x - pts1[a].x, dy1 = pts1[b].y - pts1[a].y;
                const dx2 = pts1[c].x - pts1[a].x, dy2 = pts1[c].y - pts1[a].y;
                if (Math.abs(dx1 * dy2 - dy1 * dx2) < 1e-2) continue;
                if (isConnected(pts1, a, b) && isConnected(pts1, b, c) && isConnected(pts1, c, a)) {
                    triangles.push([a, b, c]);
                }
            }
        }
    }

    if (triangles.length < 2) return [];

    // 2つの三角形が「頂点の順番に関わらず、最初から（t=0.3でも0.7でも）相似・合同か」を判定する関数
    const isAlreadySimilarAt = (pts, t1, t2) => {
        const a1 = [
            calcAngleRad(pts, [t1[1], t1[0], t1[2]]),
            calcAngleRad(pts, [t1[0], t1[1], t1[2]]),
            calcAngleRad(pts, [t1[0], t1[2], t1[1]])
        ].sort((x, y) => x - y);
        const a2 = [
            calcAngleRad(pts, [t2[1], t2[0], t2[2]]),
            calcAngleRad(pts, [t2[0], t2[1], t2[2]]),
            calcAngleRad(pts, [t2[0], t2[2], t2[1]])
        ].sort((x, y) => x - y);
        if (a1.some(Number.isNaN) || a2.some(Number.isNaN)) return true;
        return Math.abs(a1[0] - a2[0]) < 1e-4 && Math.abs(a1[1] - a2[1]) < 1e-4;
    };
    const isAlwaysSimilar = (t1, t2) => isAlreadySimilarAt(pts1, t1, t2) && isAlreadySimilarAt(pts2, t1, t2);

    // ★共通化：ある角とPに関係なく常に等しい別の角（円周角・対頂角・錯角など）を取得
    const normKey = ang => `${ang[1]}:${[ang[0], ang[2]].sort().join("")}`;
    const getParaphrasedAngles = targetAng => {
        const list = [];
        const targetKey = normKey(targetAng);
        for (const tri of triangles) {
            const cands = [
                [tri[1], tri[0], tri[2]],
                [tri[0], tri[1], tri[2]],
                [tri[0], tri[2], tri[1]]
            ];
            for (const c of cands) {
                if (normKey(c) === targetKey) continue;
                const d03 = Math.abs(calcAngleRad(pts1, targetAng) - calcAngleRad(pts1, c));
                const d07 = Math.abs(calcAngleRad(pts2, targetAng) - calcAngleRad(pts2, c));
                if (d03 < 1e-5 && d07 < 1e-5) {
                    list.push(c);
                }
            }
        }
        return list;
    };

    const isCirclePt = id => {
        const t = geo.points[id]?.type;
        return (t && t.includes("circle")) || t === "dynamic_on_arc";
    };

    const angleConds = [];
    const lengthConds = [];
    const seen = new Set();
    const getPerms = ([X, Y, Z]) => [[X, Y, Z], [X, Z, Y], [Y, X, Z], [Y, Z, X], [Z, X, Y], [Z, Y, X]];

    const dynamicPtSet = new Set(["P"]);
    for (const id of allIds) {
        if (pts1[id] && pts2[id]) {
            if (Math.hypot(pts1[id].x - pts2[id].x, pts1[id].y - pts2[id].y) > 1e-3) {
                dynamicPtSet.add(id);
            }
        }
    }

    const pTriList = triangles.filter(t => t.some(v => dynamicPtSet.has(v)));

    for (const tri1 of shuffle(pTriList)) {
        for (const rawTri2 of shuffle(triangles)) {
            if ([...tri1].sort().join("") === [...rawTri2].sort().join("")) continue;
            if (isAlwaysSimilar(tri1, rawTri2)) continue;

            if (difficulty === "hard" && [...tri1, ...rawTri2].every(id => isCirclePt(id))) {
                continue;
            }

            const sharedVertices = tri1.filter(v => rawTri2.includes(v)).length;
            if (sharedVertices >= 2 && difficulty === "hard") continue;

            for (const tri2 of getPerms(rawTri2)) {
                const angles1 = [[tri1[1], tri1[0], tri1[2]], [tri1[0], tri1[1], tri1[2]], [tri1[0], tri1[2], tri1[1]]];
                const angles2 = [[tri2[1], tri2[0], tri2[2]], [tri2[0], tri2[1], tri2[2]], [tri2[0], tri2[2], tri2[1]]];

                // 1. すでに「1組目の角」がPの位置に関係なく等しいか確認
                let matchedIdx = -1;
                for (let idx = 0; idx < 3; idx++) {
                    const d03 = Math.abs(calcAngleRad(pts1, angles1[idx]) - calcAngleRad(pts1, angles2[idx]));
                    const d07 = Math.abs(calcAngleRad(pts2, angles1[idx]) - calcAngleRad(pts2, angles2[idx]));
                    if (d03 < 1e-5 && d07 < 1e-5) {
                        matchedIdx = idx;
                        break;
                    }
                }
                if (matchedIdx === -1) continue;

                // 2. 残りの「2組目の角」を検証
                for (let remIdx = 0; remIdx < 3; remIdx++) {
                    if (remIdx === matchedIdx) continue;
                    const m1 = angles1[remIdx];
                    const m2 = angles2[remIdx];

                    const origDiff03 = calcAngleRad(pts1, m1) - calcAngleRad(pts1, m2);
                    const origDiff07 = calcAngleRad(pts2, m1) - calcAngleRad(pts2, m2);
                    if (Number.isNaN(origDiff03) || Number.isNaN(origDiff07)) continue;
                    if (Math.abs(origDiff03 - origDiff07) < 0.02) continue;

                    const para1 = getParaphrasedAngles(m1);
                    const para2 = getParaphrasedAngles(m2);

                    const twistedPairs = [
                        ...para1.flatMap(p1 => para2.map(p2 => [p1, p2])),
                        ...para1.map(p1 => [p1, m2]),
                        ...para2.map(p2 => [m1, p2]),
                        ...(difficulty === "easy" ? [[m1, m2]] : [])
                    ];

                    for (const [p1, p2] of twistedPairs) {
                        const diff03 = calcAngleRad(pts1, p1) - calcAngleRad(pts1, p2);
                        const diff07 = calcAngleRad(pts2, p1) - calcAngleRad(pts2, p2);
                        if (Number.isNaN(diff03) || Number.isNaN(diff07)) continue;
                        if (Math.abs(diff03 - diff07) < 0.02) continue;
                        if (diff03 * diff07 > 0) continue;
                        if (Math.abs(diff03) < 1e-4 && Math.abs(diff07) < 1e-4) continue;

                        const sig = `${normKey(p1)}=${normKey(p2)}`;
                        if (seen.has(sig)) continue;
                        seen.add(sig);

                        const isTwisted1 = normKey(p1) !== normKey(m1);
                        const isTwisted2 = normKey(p2) !== normKey(m2);
                        const twistCount = (isTwisted1 ? 1 : 0) + (isTwisted2 ? 1 : 0);

                        angleConds.push({
                            type: "equal_angle",
                            angle1: p1,
                            angle2: p2,
                            solve_for: "P",
                            solution: 0,
                            _targetTriangles: [tri1, tri2],
                            _kind: "angle",
                            _twistCount: twistCount
                        });
                    }
                }
            }
        }
    }

    // 合同（1辺両端角 or 2辺挟角）
    const congruenceConds = [];
    if (difficulty === "hard" || isVeryHard) {
        const segLen = (pts, p, q) => Math.hypot(pts[p].x - pts[q].x, pts[p].y - pts[q].y);

        for (const tri1 of shuffle(pTriList)) {
            for (const rawTri2 of shuffle(triangles)) {
                if ([...tri1].sort().join("") === [...rawTri2].sort().join("")) continue;
                if (isAlwaysSimilar(tri1, rawTri2)) continue;
                if ([...tri1, ...rawTri2].every(id => isCirclePt(id))) continue;

                const sharedVertices = tri1.filter(v => rawTri2.includes(v)).length;
                if (sharedVertices >= 2) continue;

                for (const tri2 of getPerms(rawTri2)) {
                    const edges1 = [[tri1[0], tri1[1]], [tri1[1], tri1[2]], [tri1[2], tri1[0]]];
                    const edges2 = [[tri2[0], tri2[1]], [tri2[1], tri2[2]], [tri2[2], tri2[0]]];

                    let eqEdgeIdx = -1;
                    for (let eIdx = 0; eIdx < 3; eIdx++) {
                        const l1_03 = segLen(pts1, ...edges1[eIdx]), l2_03 = segLen(pts1, ...edges2[eIdx]);
                        const l1_07 = segLen(pts2, ...edges1[eIdx]), l2_07 = segLen(pts2, ...edges2[eIdx]);
                        if (Math.abs(l1_03 - l2_03) < 1e-3 && Math.abs(l1_07 - l2_07) < 1e-3) {
                            eqEdgeIdx = eIdx;
                            break;
                        }
                    }
                    if (eqEdgeIdx === -1) continue;

                    const angles1 = [[tri1[1], tri1[0], tri1[2]], [tri1[0], tri1[1], tri1[2]], [tri1[0], tri1[2], tri1[1]]];
                    const angles2 = [[tri2[1], tri2[0], tri2[2]], [tri2[0], tri2[1], tri2[2]], [tri2[0], tri2[2], tri2[1]]];
                    const oppVertexIdx = (eqEdgeIdx + 2) % 3;
                    const [endA, endB] = [0, 1, 2].filter(i => i !== oppVertexIdx);
                    // ★改善：合同の端角条件でも「ひねり（言い換え角）」を生成し、超難の手数を確実に稼ぐ
                    const tryAddEndAngle = (alreadyIdx, targetIdx) => {
                        const d03_a = Math.abs(calcAngleRad(pts1, angles1[alreadyIdx]) - calcAngleRad(pts1, angles2[alreadyIdx]));
                        const d07_a = Math.abs(calcAngleRad(pts2, angles1[alreadyIdx]) - calcAngleRad(pts2, angles2[alreadyIdx]));
                        if (d03_a > 1e-5 || d07_a > 1e-5) return;
                        const m1 = angles1[targetIdx];
                        const m2 = angles2[targetIdx];
                        const origDiff03 = calcAngleRad(pts1, m1) - calcAngleRad(pts1, m2);
                        const origDiff07 = calcAngleRad(pts2, m1) - calcAngleRad(pts2, m2);
                        if (Number.isNaN(origDiff03) || Number.isNaN(origDiff07)) return;
                        if (Math.abs(origDiff03 - origDiff07) < 0.02) return;
                        const para1 = getParaphrasedAngles(m1);
                        const para2 = getParaphrasedAngles(m2);
                        const pairs = [
                            ...para1.map(p1 => [p1, m2]),
                            ...para2.map(p2 => [m1, p2]),
                            ...(!isVeryHard ? [[m1, m2]] : []) // 超難ではひねりなしの合同は手数不足になりやすいので除外
                        ];
                        for (const [p1, p2] of pairs) {
                            const diff03 = calcAngleRad(pts1, p1) - calcAngleRad(pts1, p2);
                            const diff07 = calcAngleRad(pts2, p1) - calcAngleRad(pts2, p2);
                            if (Number.isNaN(diff03) || Number.isNaN(diff07)) continue;
                            if (Math.abs(diff03 - diff07) < 0.02 || diff03 * diff07 > 0) continue;
                            const sig = `CONG_A:${normKey(p1)}=${normKey(p2)}`;
                            if (seen.has(sig)) continue;
                            seen.add(sig);
                            const isTwisted = normKey(p1) !== normKey(m1) || normKey(p2) !== normKey(m2);
                            congruenceConds.push({
                                type: "equal_angle",
                                angle1: p1,
                                angle2: p2,
                                solve_for: "P",
                                solution: 0,
                                _targetTriangles: [tri1, tri2],
                                _kind: "congruence",
                                _twistCount: isTwisted ? 1 : 0
                            });
                        }
                    };
                    tryAddEndAngle(endA, endB);
                    tryAddEndAngle(endB, endA);
                    for (const eIdx2 of [0, 1, 2]) {
                        if (eIdx2 === eqEdgeIdx) continue;
                        const sharedVIdx = [0, 1, 2].find(v => v !== (eqEdgeIdx + 2) % 3 && v !== (eIdx2 + 2) % 3);
                        if (sharedVIdx === undefined) continue;
                        const d03_ang = Math.abs(calcAngleRad(pts1, angles1[sharedVIdx]) - calcAngleRad(pts1, angles2[sharedVIdx]));
                        const d07_ang = Math.abs(calcAngleRad(pts2, angles1[sharedVIdx]) - calcAngleRad(pts2, angles2[sharedVIdx]));
                        if (d03_ang > 1e-5 || d07_ang > 1e-5) continue;
                        const seg1 = edges1[eIdx2];
                        const seg2 = edges2[eIdx2];
                        const d03_len = segLen(pts1, ...seg1) - segLen(pts1, ...seg2);
                        const d07_len = segLen(pts2, ...seg1) - segLen(pts2, ...seg2);
                        if (Math.abs(d03_len - d07_len) < 2 || d03_len * d07_len > 0) continue;
                        const sig = `CONG_L:${seg1.join("")}=${seg2.join("")}`;
                        if (seen.has(sig)) continue;
                        seen.add(sig);
                        congruenceConds.push({
                            type: "equal_length",
                            length1: seg1,
                            length2: seg2,
                            solve_for: "P",
                            solution: 0,
                            _targetTriangles: [tri1, tri2],
                            _kind: "congruence",
                            _twistCount: 0
                        });
                    }
                }
            }
        }
    }
    // 辺の等しさ条件（二等辺三角形の種）
    const dynNode = [...dynamicPtSet].find(id => id !== "P" && id !== "O") ?? null;
    const lengthProb = difficulty === "hard" || isVeryHard ? 0.8 : 0.45;
    if (dynNode && pts2[dynNode] && Math.random() < lengthProb) {
        for (const cPt of ["A", "B", "C", "D", "E"]) {
            if (!isConnected(pts1, cPt, dynNode)) continue;
            for (const otherPt of ["A", "B", "C", "D"]) {
                if (otherPt === cPt || !isConnected(pts1, cPt, otherPt)) continue;
                const d03 = Math.hypot(pts1[cPt].x - pts1[dynNode].x, pts1[cPt].y - pts1[dynNode].y) - Math.hypot(pts1[cPt].x - pts1[otherPt].x, pts1[cPt].y - pts1[otherPt].y);
                const d07 = Math.hypot(pts2[cPt].x - pts2[dynNode].x, pts2[cPt].y - pts2[dynNode].y) - Math.hypot(pts2[cPt].x - pts2[otherPt].x, pts2[cPt].y - pts2[otherPt].y);
                if (d03 * d07 <= 0 && Math.abs(d03 - d07) > 2) {
                    const isosSet = new Set([cPt, otherPt, dynNode]);
                    const candidateTris = triangles.filter(t => {
                        const isSameAsIsos = t.every(v => isosSet.has(v));
                        return !isSameAsIsos && (t.includes(dynNode) || t.includes("P") || t.includes("F") || t.includes("E"));
                    });
                    for (const t1 of shuffle(candidateTris).slice(0, 3)) {
                        for (const t2 of shuffle(candidateTris).slice(0, 3)) {
                            if ([...t1].sort().join("") === [...t2].sort().join("")) continue;
                            if (isAlwaysSimilar(t1, t2)) continue;
                            if ((difficulty === "hard" || isVeryHard) && [...t1, ...t2].every(id => isCirclePt(id))) continue;
                            lengthConds.push({
                                type: "equal_length",
                                length1: [cPt, otherPt],
                                length2: [cPt, dynNode],
                                solve_for: "P",
                                solution: 0,
                                _targetTriangles: [t1, t2],
                                _kind: "length",
                                _twistCount: 0
                            });
                        }
                    }
                }
            }
        }
    }
    // 事前ステップ数予測スコアを計算
    const allCandidates = [...congruenceConds, ...lengthConds, ...angleConds];
    const scored = allCandidates.map(c => {
        let estSteps = c._kind === "congruence" ? 11 : (c._kind === "length" ? 9 : 6);
        if (c._twistCount === 1) estSteps += 2;
        if (c._twistCount === 2) estSteps += 4;
        if (geo.baseType === "double_condition_chord") estSteps += 2;
        const involvedPts = [
            ...(c.angle1 ?? []),
            ...(c.angle2 ?? []),
            ...(c.length1 ?? []),
            ...(c.length2 ?? []),
            ...(c._targetTriangles ? c._targetTriangles.flat() : [])
        ];
        // ★改善：「E」だけの場合と、補助点「F / G」が実際に使われる場合を区別して加点
        if (involvedPts.some(id => id === "F" || id === "G")) {
            estSteps += 3;
        } else if (involvedPts.includes("E")) {
            estSteps += 1;
        }
        return { cand: c, estSteps };
    });
    // ★改善：超難(isVeryHard)は 15 ステップ以上に届く見込みが高い候補（minEst = 14）だけを厳選する
    const minEst = difficulty === "easy" ? 4 : (isVeryHard ? 14 : (difficulty === "hard" ? 10 : 9));
    const filtered = shuffle(scored)
        .filter(item => item.estSteps >= minEst)
        .sort((a, b) => (difficulty === "easy" ? a.estSteps - b.estSteps : b.estSteps - a.estSteps))
        .map(item => item.cand);
    const limit = isVeryHard ? 4 : (difficulty === "hard" ? 3 : 2);
    return filtered.slice(0, limit);
}

// ========================================
// Step 4 & 5: 条件の実装・検証・不要線分の枝刈り
// ========================================
function cleanupUnusedPointsAndSegments(geo, proofSteps) {
    // 1. 補助点（E, F, G...）が「本当に必要か」を厳密に判定する
    // 単に線分上に乗っているだけ（normalizeRayの短縮表記で巻き込まれただけ）の点は除外する
    const coreIds = new Set(["O", "A", "B", "C", "P"]);
    const essentialIds = new Set(coreIds);

    // ゴール・動点条件・他の点の定義に「直接」使われている点
    const directRefs = [
        JSON.stringify(geo.goal ?? {}),
        JSON.stringify(geo.condition ?? {})
    ].join(" ");

    for (const id of Object.keys(geo.points)) {
        if (coreIds.has(id)) continue;
        // ゴールや条件に直接登場するなら必須
        if (directRefs.includes(`"${id}"`)) {
            essentialIds.add(id);
            continue;
        }
        // 証明ステップの中で「頂点（角の真ん中）」または「交点・平行線の主体」として使われているか
        const isTrulyUsedInProof = proofSteps.some(step => {
            // 角の頂点（3文字の真ん中）として使われているか（例：∠CFE の F）
            if (step.angles?.some(([, vertex]) => vertex === id)) return true;
            if (step.angle?.[1] === id) return true;
            // 平行線や交点の構築定義そのものが証明理由に使われているか（例：「F の構築定義より」）
            if (step.reason?.includes(`${id} の構築`) || step.reason?.includes(`${id} で交わる`)) return true;
            // 目標の三角形の頂点になっているか
            if (step.triangles?.flat().includes(id)) return true;
            return false;
        });

        if (isTrulyUsedInProof) {
            essentialIds.add(id);
        }
    }

    // ★追加：残すことが決まった点(essentialIds)の定義に必要な「親点」も連鎖的にすべて残す
    let addedParent = true;
    while (addedParent) {
        addedParent = false;
        for (const id of [...essentialIds]) {
            const pData = geo.points[id];
            if (!pData) continue;
            // 定義オブジェクト内の文字列から他の点IDを参照していれば追加
            const refs = JSON.stringify(pData);
            for (const otherId of Object.keys(geo.points)) {
                if (!essentialIds.has(otherId) && refs.includes(`"${otherId}"`)) {
                    essentialIds.add(otherId);
                    addedParent = true;
                }
            }
        }
    }


    // 2. 使われていない補助点（例：宙ぶらりんな F）を削除し、残った補助点を E, F, G... にリネーム
    const auxIds = Object.keys(geo.points).filter(id => !essentialIds.has(id) ? false : !["O", "A", "B", "C", "D", "P"].includes(id));
    const renameMap = new Map();
    // ★変更後：Dが消えていればDから、Dが残っていればEから順に詰める
    const targetNames = essentialIds.has("D")
        ? ["E", "F", "G", "H"]
        : ["D", "E", "F", "G", "H"];
    auxIds.forEach((oldId, idx) => {
        if (targetNames[idx] && targetNames[idx] !== oldId) {
            renameMap.set(oldId, targetNames[idx]);
        }
    });

    // まず不要な点を除外したオブジェクトを作成
    const filteredPoints = {};
    for (const [id, data] of Object.entries(geo.points)) {
        if (essentialIds.has(id)) {
            filteredPoints[id] = data;
        }
    }

    // JSON文字列置換で一括リネーム（points, segments, condition, goal の参照をすべて同期）
    let cleanedGeo = { ...geo, points: filteredPoints };
    if (renameMap.size > 0) {
        let jsonStr = JSON.stringify(cleanedGeo);
        // 一時プレースホルダー経由で安全に置換（E->F と F->G が衝突しないように）
        for (const [oldId, newId] of renameMap.entries()) {
            jsonStr = jsonStr.replaceAll(`"${oldId}"`, `"__TMP_${newId}__"`);
        }
        for (const [, newId] of renameMap.entries()) {
            jsonStr = jsonStr.replaceAll(`"__TMP_${newId}__"`, `"${newId}"`);
        }
        cleanedGeo = JSON.parse(jsonStr);
    }

    // 3. 不要な線分の枝刈り（リネーム後の状態で判定）
    const postUsedText = [
        ...proofSteps.map(s => {
            let text = `${s.conclusion} ${s.reason}`;
            for (const [oldId, newId] of renameMap.entries()) {
                text = text.replaceAll(oldId, `__TMP_${newId}__`);
            }
            for (const [, newId] of renameMap.entries()) {
                text = text.replaceAll(`__TMP_${newId}__`, newId);
            }
            return text;
        }),
        JSON.stringify(cleanedGeo.condition ?? {}),
        JSON.stringify(cleanedGeo.points ?? {})
    ].join(" ");

    const goalPts = cleanedGeo.goal?.triangles
        ? cleanedGeo.goal.triangles.flat()
        : cleanedGeo.goal?.segments?.flat() ?? [];

    const validPtSet = new Set(Object.keys(cleanedGeo.points));

    cleanedGeo.segments = cleanedGeo.segments.filter(([a, b]) => {
        if (!validPtSet.has(a) || !validPtSet.has(b)) return false;
        if (goalPts.includes(a) && goalPts.includes(b)) return true;
        if (postUsedText.includes(`${a}${b}`) || postUsedText.includes(`${b}${a}`)) return true;

        const isParentLine = Object.values(cleanedGeo.points).some(p => {
            const lines = [p.line, p.line1, p.line2, p.parallel_to, p.intersect_line].filter(Boolean);
            return lines.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
        });
        return isParentLine;
    });

    return cleanedGeo;
}
export async function generateTargetDrivenProblem(difficulty = "normal", onProgress = null) {
    const config = DIFFICULTY_CONFIG[difficulty] ?? DIFFICULTY_CONFIG.normal;
    let bestFallback = null;
    const isVeryHard = difficulty === "very_hard" || difficulty === "extreme" || difficulty === "super_hard";
    const isHardOrAbove = difficulty === "hard" || isVeryHard;

    // 原因調査用の統計カウンター
    const stats = {
        totalAttempts: 0,
        fail_step2_snapshot: 0,
        fail_step3_noCandidates: 0,
        totalCandidatesTested: 0,
        tested_congruence: 0,
        noGoals_congruence: 0,
        tested_angle: 0,
        noGoals_angle: 0,
        tested_length: 0,
        noGoals_length: 0,
        fail_step4_findParam: 0,
        fail_step4_snapshotT: 0,
        fail_step4_noGoals: 0,
        fail_step4_noCondUsed: 0,
        fail_step4_stepCount: 0
    };

    for (let attempt = 1; attempt <= config.maxAttempts; attempt++) {
        // ★追加：10回ごとに一瞬だけブラウザに描画の時間を譲り、進捗を画面に伝える
        if (attempt % 10 === 0) {
            if (onProgress) onProgress(attempt, config.maxAttempts);
            await new Promise(resolve => setTimeout(resolve, 0));
        }
        
        stats.totalAttempts++;
        const baseGeo = generateStep1Base(difficulty);
        const targetGeo = attachTargetTriangles(baseGeo, difficulty);

        if (!targetGeo || !isValidGeometrySnapshot(targetGeo, 0.5)) {
            stats.fail_step2_snapshot++;
            continue;
        }

        const candidates = findValidDynamicConditions(targetGeo, difficulty);
        if (candidates.length === 0) {
            stats.fail_step3_noCandidates++;
            continue;
        }

        for (const cond of candidates) {
            stats.totalCandidatesTested++;
            const kind = cond._kind ?? "angle";
            stats[`tested_${kind}`]++;

            const targetTris = cond._targetTriangles;
            const cleanCond = { ...cond };
            delete cleanCond._targetTriangles;
            delete cleanCond._kind;
            delete cleanCond._twistCount;

            const candidateGeo = { ...targetGeo, condition: cleanCond };

            let t;
            try {
                t = findDynamicParameter(candidateGeo);
                if (t < 0.1 || t > 0.9) {
                    stats.fail_step4_findParam++;
                    continue;
                }
            } catch {
                stats.fail_step4_findParam++;
                continue;
            }

            if (!isValidGeometrySnapshot(candidateGeo, t)) {
                stats.fail_step4_snapshotT++;
                continue;
            }

            let inferenceResult;
            try {
                inferenceResult = runInference(candidateGeo, { P: t });
            } catch {
                stats.fail_step4_snapshotT++;
                continue;
            }

            const { points, results } = inferenceResult;

            const targetKey = targetTris
                ? targetTris.map(tri => [...tri].sort().join("")).sort().join("=")
                : null;

            const isCirclePoint = id => {
                const ptType = candidateGeo.points[id]?.type;
                return (ptType && ptType.includes("circle")) || ptType === "dynamic_on_arc";
            };

            const pLinkedPts = new Set(["P"]);
            for (const [id, def] of Object.entries(candidateGeo.points)) {
                if (JSON.stringify(def).includes('"P"')) pLinkedPts.add(id);
            }

            // 基本条件（Pに連動する点を含む、単調な図形を除外）を満たす全ゴール候補を抽出
            const validGoals = results.filter(r => {
                if (r.type !== "congruent_triangle" && r.type !== "similar_triangle") return false;
                const allTriPts = r.triangles.flat();
                if (!allTriPts.some(id => pLinkedPts.has(id))) return false;

                if (isHardOrAbove) {
                    const [t1, t2] = r.triangles;
                    // 1. 円周上の点だけの単調パターンを禁止
                    if ([...t1, ...t2].every(id => isCirclePoint(id))) return false;
                    // 2. 共通辺（2頂点共有）で折り返す単調な合同を完全禁止
                    if (r.type === "congruent_triangle") {
                        const shared = t1.filter(v => t2.includes(v)).length;
                        if (shared >= 2) return false;
                    }
                }
                return true;
            });

            // ★追加：t=0.3 と t=0.7 の時点で最初から相似・合同なペアを見抜くヘルパー
            const pts03 = isValidGeometrySnapshot(candidateGeo, 0.3);
            const pts07 = isValidGeometrySnapshot(candidateGeo, 0.7);
            const isAlreadySimilar = ([t1, t2]) => {
                if (!pts03 || !pts07) return false;
                const getSortedAngles = (pts, tri) => [
                    calcAngleRad(pts, [tri[1], tri[0], tri[2]]),
                    calcAngleRad(pts, [tri[0], tri[1], tri[2]]),
                    calcAngleRad(pts, [tri[0], tri[2], tri[1]])
                ].sort((a, b) => a - b);
                const a1_03 = getSortedAngles(pts03, t1), a2_03 = getSortedAngles(pts03, t2);
                const a1_07 = getSortedAngles(pts07, t1), a2_07 = getSortedAngles(pts07, t2);
                const sim03 = Math.abs(a1_03[0] - a2_03[0]) < 1e-4 && Math.abs(a1_03[1] - a2_03[1]) < 1e-4;
                const sim07 = Math.abs(a1_07[0] - a2_07[0]) < 1e-4 && Math.abs(a1_07[1] - a2_07[1]) < 1e-4;
                return sim03 && sim07;
            };

            // ★改善：狙っていた targetTris を先頭に置きつつ、難・超難では「2段目の連鎖ゴール（最初から相似なものは除外）」も後ろに並べて救済する
            let orderedGoals = [];
            if (targetKey) {
                const primary = validGoals.filter(r => {
                    const rKey = r.triangles.map(tri => [...tri].sort().join("")).sort().join("=");
                    return rKey === targetKey;
                });
                const secondary = isHardOrAbove
                    ? validGoals.filter(r => {
                          const rKey = r.triangles.map(tri => [...tri].sort().join("")).sort().join("=");
                          return rKey !== targetKey && !isAlreadySimilar(r.triangles);
                      }).slice(0, 5)
                    : [];
                orderedGoals = [...primary, ...secondary];
            } else {
                orderedGoals = validGoals.filter(r => !isAlreadySimilar(r.triangles));
            }

            if (orderedGoals.length === 0) {
                stats.fail_step4_noGoals++;
                stats[`noGoals_${kind}`]++;
                continue;
            }

            for (const goalFact of orderedGoals) {
                const goal = { type: goalFact.type, triangles: goalFact.triangles };
                const proofSteps = buildProofPath(results, goal, points);
                if (!proofSteps) continue;

                if (!proofSteps.some(s => s.source === "condition" || s.reason?.includes("設定条件") || s.reason?.includes("構築条件"))) {
                    stats.fail_step4_noCondUsed++;
                    continue;
                }

                // ステップ数チェック
                if (proofSteps.length < config.minSteps || proofSteps.length > config.maxSteps) {
                    stats.fail_step4_stepCount++;
                    continue;
                }

                const finalGeo = cleanupUnusedPointsAndSegments({ ...candidateGeo, goal }, proofSteps);

                // 完成した問題に対して、点同士が離れて見やすくなるように角度を微調整する
                let bestGeo = finalGeo;
                let bestT = t;
                let layoutOk = Boolean(isValidGeometrySnapshot(bestGeo, bestT, true));

                if (!layoutOk) {
                    const angleKeys = Object.keys(bestGeo.points).filter(
                        k => typeof bestGeo.points[k]?.angle === "number"
                    );
                    for (let retry = 0; retry < 15; retry++) {
                        const tweaked = structuredClone(bestGeo);
                        for (const k of angleKeys) {
                            tweaked.points[k].angle = (tweaked.points[k].angle + randomInt(-45, 45) + 360) % 360;
                        }
                        try {
                            const newT = findDynamicParameter(tweaked);
                            if (newT >= 0.1 && newT <= 0.9 && isValidGeometrySnapshot(tweaked, newT, true)) {
                                bestGeo = tweaked;
                                bestT = newT;
                                layoutOk = true;
                                break;
                            }
                        } catch {
                            // 角度変更で交点が崩れたら次の角度を試す
                        }
                    }
                }

                if (!layoutOk) continue;

                // ぼっち点チェック
                const connectedPts = new Set(bestGeo.segments.flat());
                const hasIsolatedPoint = Object.keys(bestGeo.points).some(
                    id => id !== "O" && !connectedPts.has(id)
                );
                if (hasIsolatedPoint) continue;

                // ★追加：お掃除後の図形で再推論し、もし線分を消しすぎて失敗したら元の線分を復元して救済する！
                const verifyGeo = (targetGeometry, paramT) => {
                    try {
                        const inf = runInference(targetGeometry, { P: paramT });
                        const gFact = inf.results.find(r => {
                            if (r.type !== targetGeometry.goal.type) return false;
                            const rKey = r.triangles.map(tri => [...tri].sort().join("")).sort().join("=");
                            const gKey = targetGeometry.goal.triangles.map(tri => [...tri].sort().join("")).sort().join("=");
                            return rKey === gKey;
                        });
                        if (!gFact) return null;
                        const steps = buildProofPath(inf.results, targetGeometry.goal, inf.points);
                        if (!steps) return null;
                        if (!steps.some(s => s.source === "condition" || s.reason?.includes("設定条件") || s.reason?.includes("構築条件"))) {
                            return null;
                        }
                        return { steps, conclusion: gFact.conclusion };
                    } catch {
                        return null;
                    }
                };

                // まずはスッキリさせたお掃除後の図形でテスト
                let verified = verifyGeo(bestGeo, bestT);

                // もし失敗、またはステップ数が範囲外になってしまったら、残っている点同士の「元の線分」を復元して再テスト！
                if (!verified || verified.steps.length < config.minSteps || verified.steps.length > config.maxSteps) {
                    const validIds = new Set(Object.keys(bestGeo.points));
                    // ※リネーム前の元の線分を復元するため、リネームが発生していない場合のみ安全に復元
                    const restoredSegments = candidateGeo.segments.filter(([a, b]) => validIds.has(a) && validIds.has(b));
                    if (restoredSegments.length > bestGeo.segments.length) {
                        const restoredGeo = { ...bestGeo, segments: restoredSegments };
                        const retryVerified = verifyGeo(restoredGeo, bestT);
                        if (retryVerified && retryVerified.steps.length >= config.minSteps && retryVerified.steps.length <= config.maxSteps) {
                            bestGeo = restoredGeo;
                            verified = retryVerified;
                        }
                    }
                }

                if (!verified) continue;

                if (verified.steps.length < config.minSteps || verified.steps.length > config.maxSteps) {
                    stats.fail_step4_stepCount++;
                    continue;
                }

                const problemObj = {
                    attempt,
                    t: bestT,
                    difficultyLabel: config.label,
                    geometry: bestGeo,
                    goalConclusion: verified.conclusion,
                    stepCount: verified.steps.length,
                    proofSteps: verified.steps
                };

                // 目標のステップ数に収まっていれば即リターン！
                if (verified.steps.length >= config.minSteps && verified.steps.length <= config.maxSteps) {
                    console.log("【成功時の統計】", stats);
                    return problemObj;
                }

                // もし範囲外だった場合は統計を増やし、万が一の近似解（bestFallback）として保存しておく
                stats.fail_step4_stepCount++;
                if (verified.steps.length >= 4) {
                    if (
                        !bestFallback ||
                        Math.abs(verified.steps.length - config.targetSteps) <
                        Math.abs(bestFallback.stepCount - config.targetSteps)
                    ) {
                        bestFallback = problemObj;
                    }
                }
            }
        }
    }

    console.warn("【生成失敗：原因の内訳】");
    console.table(stats);

    if (bestFallback) {
        return { ...bestFallback, difficultyLabel: `${config.label}（近似）` };
    }
    return null;
}

