import { gradeUserProof } from "./proofGrader.js";

function toCircledNumber(num) {
    if (num >= 1 && num <= 20) {
        return String.fromCharCode(0x2460 + num - 1);
    }
    return `(${num})`;
}

const RULE_OPTIONS_BY_KIND = {
    equal_angle: [
        { value: "assumption", label: "仮定より", reasonSlotCount: 0 },
        { value: "inscribed", label: "弧□□に対する円周角", reasonSlotCount: 2 },
        { value: "equal_arc_inscribed", label: "等しい弧（弧□□=弧□□）に対する円周角", reasonSlotCount: 4 },
        { value: "alternate_angle", label: "平行線の錯角", reasonSlotCount: 4, omitIfCitedKind: "parallel" },
        { value: "corresponding_angle", label: "平行線の同位角", reasonSlotCount: 4, omitIfCitedKind: "parallel" },
        { value: "vertical", label: "対頂角は等しいので", reasonSlotCount: 0 },
        { value: "common", label: "共通より", reasonSlotCount: 0 },
        { value: "isosceles", label: "二等辺三角形の底角", reasonSlotCount: 7, omitIfCitedKind: "equal_length" },
        { value: "equation", label: "前の式（推移律・引き算・和）より", reasonSlotCount: 0 }
    ],
    equal_length: [
        { value: "assumption", label: "仮定より", reasonSlotCount: 0 },
        { value: "common", label: "共通より", reasonSlotCount: 0 },
        { value: "radius", label: "円の半径はすべて等しいので", reasonSlotCount: 0 },
        { value: "isosceles", label: "2つの角が等しいので二等辺三角形", reasonSlotCount: 3 },
        { value: "equation", label: "前の式（推移律・足し算・引き算）より", reasonSlotCount: 0 }
    ],
    right_angle: [
        { value: "diameter_angle", label: "半円の弧に対する円周角", reasonSlotCount: 2 },
        { value: "assumption", label: "仮定（垂直）より", reasonSlotCount: 0 }
    ],
    parallel: [
        { value: "assumption", label: "仮定より", reasonSlotCount: 0 },
        { value: "alternate_converse", label: "錯角が等しいので", reasonSlotCount: 0 },
        { value: "corresponding_converse", label: "同位角が等しいので", reasonSlotCount: 0 },
        { value: "equation", label: "平行線の推移律より", reasonSlotCount: 0 }
    ]

};

const ANGLE_EQ_TYPES = [
    { value: "addition", label: "図より（角の足し算：∠A = ∠B + ∠C）", slots: 9, reasonSlotCount: 0 },
    { value: "exterior", label: "△□□□で、外角と内角の関係より", slots: 9, reasonSlotCount: 3 },
    { value: "sum180_3", label: "△□□□の内角の和は180°なので", slots: 9, reasonSlotCount: 3 },
    { value: "sum180_2", label: "直線の作る角は180°なので", slots: 6, reasonSlotCount: 0 }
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
    // constructor にコールバックを追加
    constructor({
        container,
        svgElement,
        onHighlightChange,
        getState,
        markColors = [],
        getManualMarks = () => [],
        canUndoMark = () => false,
        canRedoMark = () => false,
        onUndoMark = () => { },
        onRedoMark = () => { },
        onPreviewMark = () => { },
        onAddManualMark = () => { },
        onEraseMarkById = () => false,
        onEraseNearPoint = () => false,
        onClearManualMarks = () => { },
        getZoomScale = () => 1,
        onPinchZoom = () => { },
        onPanViewBox = () => { }

    }) {

        this.container = container;
        this.svgElement = svgElement;
        this.onHighlightChange = onHighlightChange;
        this.getState = getState;
        this.markColors = markColors;
        this.getManualMarks = getManualMarks;
        this.onPreviewMark = onPreviewMark;
        this.onAddManualMark = onAddManualMark;
        this.onEraseMarkById = onEraseMarkById;
        this.onEraseNearPoint = onEraseNearPoint;
        this.onClearManualMarks = onClearManualMarks;
        this.canUndoMark = canUndoMark;
        this.canRedoMark = canRedoMark;
        this.onUndoMark = onUndoMark;
        this.onRedoMark = onRedoMark;
        this.getZoomScale = getZoomScale;
        this.onPinchZoom = onPinchZoom;
        this.onPanViewBox = onPanViewBox;
        this.activePointers = new Map();
        this.pinchState = null;


        // マークツールの状態（"off" | "segment" | "angle" | "arc" | "eraser"）
        this.markTool = "off";
        this.selectedMarkColor = markColors[0]?.hex ?? "#F43F5E";
        this.pendingMarkPoints = [];

        // ドラッグ操作の状態管理
        this.dragState = null; // { startId, startX, startY, currentTargetId, moved }

        this.steps = [];
        this.focusedStepIdx = 0;
        this.focusedTarget = { area: "main", index: 0 };
        this.gradeResult = null;

        this.isPaletteOpen = window.innerWidth > 860;

        this.bindSvgInteraction();
    }



    reset() {
        this.steps = [];
        this.focusedStepIdx = 0;
        this.focusedTarget = { area: "main", index: 0 };
        this.gradeResult = null;
        this.pendingMarkPoints = [];
        this.render();
    }


    exportState() {
        return {
            steps: structuredClone(this.steps),
            focusedStepIdx: this.focusedStepIdx,
            focusedTarget: structuredClone(this.focusedTarget)
        };
    }

    importState(saved) {
        if (!saved || !Array.isArray(saved.steps)) {
            this.reset();
            return;
        }
        this.steps = structuredClone(saved.steps);
        this.focusedStepIdx = Math.min(
            Math.max(0, saved.focusedStepIdx ?? 0),
            Math.max(0, this.steps.length - 1)
        );
        this.focusedTarget = saved.focusedTarget ?? { area: "main", index: 0 };
        this.gradeResult = null;
        this.pendingMarkPoints = [];
        this.render();
        this.syncHighlight();
    }

    // SVG上のマウス/タッチ座標を取得（viewBoxのズーム・パン・画面サイズ比に完全対応）
    getSvgCoords(e) {
        const ctm = this.svgElement.getScreenCTM();
        if (ctm) {
            const pt = this.svgElement.createSVGPoint();
            pt.x = e.clientX;
            pt.y = e.clientY;
            const svgPt = pt.matrixTransform(ctm.inverse());
            return { x: svgPt.x, y: svgPt.y };
        }

        // フォールバック（CTMが取得できない環境用）
        const rect = this.svgElement.getBoundingClientRect();
        const viewBox = this.svgElement.viewBox.baseVal;
        const vbX = viewBox?.x || 0;
        const vbY = viewBox?.y || 0;
        const vbW = viewBox?.width || 500;
        const vbH = viewBox?.height || 400;
        const scale = Math.min(rect.width / vbW, rect.height / vbH);
        const offsetX = (rect.width - vbW * scale) / 2;
        const offsetY = (rect.height - vbH * scale) / 2;

        return {
            x: vbX + (e.clientX - rect.left - offsetX) / scale,
            y: vbY + (e.clientY - rect.top - offsetY) / scale
        };
    }

    // 画面上の見た目の指の太さ(px)を、現在のズーム倍率に応じたSVG座標距離に変換
    getScaledDist(screenPx) {
        const scale = Math.max(1, this.getZoomScale?.() ?? 1);
        return screenPx / scale;
    }





    // 点と線分の最短距離・射影位置(t)を計算
    distToSegment(px, py, A, B) {
        const dx = B.x - A.x;
        const dy = B.y - A.y;
        const lenSq = dx * dx + dy * dy;
        if (lenSq < 1e-8) return { dist: Math.hypot(px - A.x, py - A.y), t: 0 };
        let t = ((px - A.x) * dx + (py - A.y) * dy) / lenSq;
        t = Math.max(0, Math.min(1, t));
        const projX = A.x + t * dx;
        const projY = A.y + t * dy;
        return { dist: Math.hypot(px - projX, py - projY), t };
    }

    // 図形上の「分割された最小単位の線分」をすべて列挙する
    getAtomicSegments(geometry, points) {
        const atomic = [];
        const seen = new Set();

        for (const [aId, bId] of geometry.segments ?? []) {
            const A = points[aId], B = points[bId];
            if (!A || !B) continue;
            const dx = B.x - A.x, dy = B.y - A.y;
            const lenSq = dx * dx + dy * dy;
            const len = Math.sqrt(lenSq);
            if (len < 1e-6) continue;

            // 線分AB上にあるすべての点をt順に並べる
            const onSeg = Object.entries(points)
                .filter(([, P]) => {
                    const cross = Math.abs(dx * (P.y - A.y) - dy * (P.x - A.x)) / len;
                    if (cross > 1e-4) return false;
                    const t = ((P.x - A.x) * dx + (P.y - A.y) * dy) / lenSq;
                    return t >= -1e-4 && t <= 1 + 1e-4;
                })
                .map(([id, P]) => ({
                    id,
                    t: ((P.x - A.x) * dx + (P.y - A.y) * dy) / lenSq
                }))
                .sort((p, q) => p.t - q.t);

            for (let i = 0; i < onSeg.length - 1; i++) {
                const p1 = onSeg[i].id;
                const p2 = onSeg[i + 1].id;
                if (p1 === p2) continue;
                const key = [p1, p2].sort().join("-");
                if (!seen.has(key)) {
                    seen.add(key);
                    atomic.push([p1, p2]);
                }
            }
        }
        return atomic;
    }

    findNearestAtomicSegment(x, y, geometry, points, maxScreenDist = 18) {
        const maxDist = this.getScaledDist(maxScreenDist);
        const atomics = this.getAtomicSegments(geometry, points);
        let bestSeg = null;
        let minDist = maxDist;

        for (const [p1, p2] of atomics) {
            const { dist } = this.distToSegment(x, y, points[p1], points[p2]);
            if (dist < minDist) {
                minDist = dist;
                bestSeg = [p1, p2];
            }
        }
        return bestSeg;
    }


    // 基準点 startId からドラッグ中の (curX, curY) に応じて最適な終点IDを計算
    resolveDraggedSegmentEnd(startId, curX, curY, geometry, points) {
        const S = points[startId];
        if (!S) return null;

        const vx = curX - S.x;
        const vy = curY - S.y;
        const dragDist = Math.hypot(vx, vy);
        if (dragDist < this.getScaledDist(10)) return null; // ★ ズーム倍率に連動


        const ux = vx / dragDist;
        const uy = vy / dragDist;

        // startId から伸びているすべての半直線方向と、その上の頂点リストを構築
        const rays = [];
        for (const [aId, bId] of geometry.segments ?? []) {
            const A = points[aId], B = points[bId];
            if (!A || !B) continue;
            const dx = B.x - A.x, dy = B.y - A.y;
            const len = Math.hypot(dx, dy);
            if (len < 1e-6) continue;

            // startId が直線AB上にあるか確認
            const cross = Math.abs(dx * (S.y - A.y) - dy * (S.x - A.x)) / len;
            if (cross > 1e-4) continue;

            // 線分ABの端点または内部に startId があるか
            const lenSq = len * len;
            const tS = ((S.x - A.x) * dx + (S.y - A.y) * dy) / lenSq;
            if (tS < -1e-4 || tS > 1 + 1e-4) continue;

            // 線分AB上の全点を収集
            const ptsOnSeg = Object.entries(points)
                .filter(([, P]) => {
                    const c = Math.abs(dx * (P.y - A.y) - dy * (P.x - A.x)) / len;
                    if (c > 1e-4) return false;
                    const t = ((P.x - A.x) * dx + (P.y - A.y) * dy) / lenSq;
                    return t >= -1e-4 && t <= 1 + 1e-4;
                })
                .map(([id, P]) => ({ id, P }));

            // startId から見て2方向（正方向・逆方向）に分ける
            const dir1 = { x: dx / len, y: dy / len };
            const dir2 = { x: -dx / len, y: -dy / len };

            for (const dir of [dir1, dir2]) {
                const alongPts = ptsOnSeg
                    .filter(({ id, P }) => {
                        if (id === startId) return false;
                        const d = (P.x - S.x) * dir.x + (P.y - S.y) * dir.y;
                        return d > 1e-4;
                    })
                    .map(({ id, P }) => ({
                        id,
                        dist: Math.hypot(P.x - S.x, P.y - S.y)
                    }))
                    .sort((a, b) => a.dist - b.dist);

                if (alongPts.length > 0) {
                    rays.push({ dir, points: alongPts });
                }
            }
        }

        if (rays.length === 0) return null;

        // ドラッグ方向と最も角度が近い半直線を選ぶ（許容角度：約35度以内）
        let bestRay = null;
        let bestCos = Math.cos((35 * Math.PI) / 180);

        for (const ray of rays) {
            const cos = ux * ray.dir.x + uy * ray.dir.y;
            if (cos > bestCos) {
                bestCos = cos;
                bestRay = ray;
            }
        }

        if (!bestRay) return null;

        // 基本は一番手前（最短）の頂点。ドラッグ位置がその頂点を超えたら1段階奥の頂点へ切り替える
        let chosen = bestRay.points[0];
        for (let i = 0; i < bestRay.points.length - 1; i++) {
            if (dragDist > bestRay.points[i].dist + 6) {
                chosen = bestRay.points[i + 1];
            } else {
                break;
            }
        }

        return chosen.id;
    }

    // 頂点 V から伸びているすべての半直線を角度（0〜2π）順に取得する
    getRaysFromVertex(vertexId, geometry, points) {
        const V = points[vertexId];
        if (!V) return [];

        const rawRays = [];
        for (const [aId, bId] of geometry.segments ?? []) {
            const A = points[aId], B = points[bId];
            if (!A || !B) continue;
            const dx = B.x - A.x, dy = B.y - A.y;
            const len = Math.hypot(dx, dy);
            if (len < 1e-6) continue;

            // vertexId が直線AB上にあるか
            const cross = Math.abs(dx * (V.y - A.y) - dy * (V.x - A.x)) / len;
            if (cross > 1e-4) continue;

            const lenSq = len * len;
            const tV = ((V.x - A.x) * dx + (V.y - A.y) * dy) / lenSq;
            if (tV < -1e-4 || tV > 1 + 1e-4) continue;

            // 線分AB上の他の点を収集
            const ptsOnSeg = Object.entries(points)
                .filter(([id, P]) => {
                    if (id === vertexId) return false;
                    const c = Math.abs(dx * (P.y - A.y) - dy * (P.x - A.x)) / len;
                    if (c > 1e-4) return false;
                    const t = ((P.x - A.x) * dx + (P.y - A.y) * dy) / lenSq;
                    return t >= -1e-4 && t <= 1 + 1e-4;
                })
                .map(([id, P]) => ({
                    id,
                    dist: Math.hypot(P.x - V.x, P.y - V.y),
                    angle: Math.atan2(P.y - V.y, P.x - V.x)
                }));

            for (const item of ptsOnSeg) {
                if (item.dist < 1e-4) continue;
                let normAngle = item.angle;
                if (normAngle < 0) normAngle += Math.PI * 2;
                rawRays.push({ id: item.id, angle: normAngle, dist: item.dist });
            }
        }

        // 同じ方向の半直線を統合（最も近い点を代表にする）
        const uniqueRays = [];
        for (const r of rawRays) {
            const existing = uniqueRays.find((u) => {
                let diff = Math.abs(u.angle - r.angle);
                if (diff > Math.PI) diff = Math.PI * 2 - diff;
                return diff < 1e-4;
            });
            if (!existing) {
                uniqueRays.push(r);
            } else if (r.dist < existing.dist) {
                existing.id = r.id;
                existing.dist = r.dist;
            }
        }

        return uniqueRays.sort((a, b) => a.angle - b.angle);
    }

    // 1. 頂点の近くをクリックしたとき：その方向にある一番狭い角（180°以下）を返す
    resolveClickedAngle(x, y, geometry, points) {
        let vertexId = null;
        let minDist = this.getScaledDist(45); // ★ ズーム倍率に連動
        for (const [id, pt] of Object.entries(points)) {
            const d = Math.hypot(pt.x - x, pt.y - y);
            if (d < minDist) {
                minDist = d;
                vertexId = id;
            }
        }
        if (!vertexId || minDist < this.getScaledDist(3)) return null;
        const V = points[vertexId];
        const rays = this.getRaysFromVertex(vertexId, geometry, points);
        if (rays.length < 2) return null;

        let clickAngle = Math.atan2(y - V.y, x - V.x);
        if (clickAngle < 0) clickAngle += Math.PI * 2;

        // 隣り合う半直線のペアのうち、clickAngle を挟み、かつ角度差が 180° 未満のものを探す
        const n = rays.length;
        let bestPair = null;
        let minSweep = Math.PI - 1e-4; // 180°より大きいものは無効

        for (let i = 0; i < n; i++) {
            const r1 = rays[i];
            const r2 = rays[(i + 1) % n];

            let sweep = r2.angle - r1.angle;
            if (sweep < 0) sweep += Math.PI * 2;

            let relClick = clickAngle - r1.angle;
            if (relClick < 0) relClick += Math.PI * 2;

            if (relClick >= -1e-4 && relClick <= sweep + 1e-4 && sweep < minSweep) {
                minSweep = sweep;
                bestPair = [r1.id, vertexId, r2.id];
            }
        }

        return bestPair;
    }

    // 2. 線分からドラッグしたとき：掃引した方向にある線分との角（超えたら奥の線分へ拡張）を返す
    resolveDraggedAngle(vertexId, baseRayId, curX, curY, geometry, points) {
        const V = points[vertexId];
        const B = points[baseRayId];
        if (!V || !B) return null;

        if (Math.hypot(curX - V.x, curY - V.y) < this.getScaledDist(10)) return null;

        const rays = this.getRaysFromVertex(vertexId, geometry, points);
        if (rays.length < 2) return null;

        // 基準辺の角度を求める
        let baseAngle = Math.atan2(B.y - V.y, B.x - V.x);
        if (baseAngle < 0) baseAngle += Math.PI * 2;

        // 現在のドラッグ位置の角度を求める
        let curAngle = Math.atan2(curY - V.y, curX - V.x);
        if (curAngle < 0) curAngle += Math.PI * 2;

        // baseAngle からの符号付き角度差（-π 〜 +π）
        let delta = curAngle - baseAngle;
        while (delta <= -Math.PI) delta += Math.PI * 2;
        while (delta > Math.PI) delta -= Math.PI * 2;

        const absDelta = Math.abs(delta);
        if (absDelta < (8 * Math.PI) / 180 || absDelta >= Math.PI - 1e-4) {
            return null; // 動きが小さすぎる、または180°以上は対象外
        }

        const isCCW = delta > 0; // 反時計回り（数学座標系では下向き回転）か時計回りか

        // 基準辺から回転方向に並んでいる他の半直線を近い順に並べる
        const candidates = rays
            .filter((r) => r.id !== baseRayId)
            .map((r) => {
                let sweep = isCCW ? r.angle - baseAngle : baseAngle - r.angle;
                if (sweep < 0) sweep += Math.PI * 2;
                return { id: r.id, sweep };
            })
            .filter((item) => item.sweep > 1e-4 && item.sweep < Math.PI - 1e-4)
            .sort((a, b) => a.sweep - b.sweep);

        if (candidates.length === 0) return null;

        // 基本は最も近い（最初の）線分。ドラッグ角度がその線分を超えたら1段階奥の線分に切り替える
        let chosen = candidates[0];
        const margin = (5 * Math.PI) / 180; // 境界のチャタリング防止マージン（約5度）
        for (let i = 0; i < candidates.length - 1; i++) {
            if (absDelta > candidates[i].sweep + margin) {
                chosen = candidates[i + 1];
            } else {
                break;
            }
        }

        return [baseRayId, vertexId, chosen.id];
    }

    // 円周上にあるすべての点を取得（中心Oからの距離が半径と一致する点）
    getPointsOnCircle(geometry, points) {
        const circleData = geometry.circles?.circle_O;
        const center = circleData ? points[circleData.center] : null;
        if (!center || !circleData) return [];

        const r = circleData.radius;
        const list = [];

        for (const [id, pt] of Object.entries(points)) {
            if (id === circleData.center) continue;
            const d = Math.hypot(pt.x - center.x, pt.y - center.y);
            if (Math.abs(d - r) < 1e-2) {
                let angle = Math.atan2(pt.y - center.y, pt.x - center.x);
                if (angle < 0) angle += Math.PI * 2;
                list.push({ id, angle });
            }
        }

        return list.sort((a, b) => a.angle - b.angle);
    }

    // 1. 円周上の弧をタップしたとき：その位置を挟む最短の弧（隣り合う2点）を返す
    resolveClickedArc(x, y, geometry, points) {
        const circleData = geometry.circles?.circle_O;
        const center = circleData ? points[circleData.center] : null;
        if (!center || !circleData) return null;

        const r = circleData.radius;
        const distFromCenter = Math.hypot(x - center.x, y - center.y);
        // 円周線からの距離判定もズーム倍率に連動
        if (Math.abs(distFromCenter - r) > this.getScaledDist(22)) return null;

        const circlePts = this.getPointsOnCircle(geometry, points);
        if (circlePts.length < 2) return null;

        let clickAngle = Math.atan2(y - center.y, x - center.x);
        if (clickAngle < 0) clickAngle += Math.PI * 2;

        const n = circlePts.length;
        for (let i = 0; i < n; i++) {
            const p1 = circlePts[i];
            const p2 = circlePts[(i + 1) % n];

            let sweep = p2.angle - p1.angle;
            if (sweep <= 0) sweep += Math.PI * 2;

            let relClick = clickAngle - p1.angle;
            if (relClick < 0) relClick += Math.PI * 2;

            // 隣り合う2点の間にクリック位置があり、かつ半円（180°）未満の弧であれば採用
            if (relClick >= -1e-4 && relClick <= sweep + 1e-4 && sweep < Math.PI - 1e-4) {
                return [p1.id, p2.id];
            }
        }

        return null;
    }

    // 2. 円周上の点 startId からドラッグしたとき：移動方向にある円周上の点（超えたら奥の点へ拡張）を返す
    resolveDraggedArcEnd(startId, curX, curY, geometry, points) {
        const circleData = geometry.circles?.circle_O;
        const center = circleData ? points[circleData.center] : null;
        const S = points[startId];
        if (!center || !circleData || !S) return null;
        if (Math.hypot(curX - S.x, curY - S.y) < this.getScaledDist(12)) return null; // ★ ズーム倍率に連動


        const circlePts = this.getPointsOnCircle(geometry, points);
        if (circlePts.length < 2) return null;

        let startAngle = Math.atan2(S.y - center.y, S.x - center.x);
        if (startAngle < 0) startAngle += Math.PI * 2;

        let curAngle = Math.atan2(curY - center.y, curX - center.x);
        if (curAngle < 0) curAngle += Math.PI * 2;

        // 開始点から現在のカーソル位置までの符号付き中心角（-π 〜 +π）
        let delta = curAngle - startAngle;
        while (delta <= -Math.PI) delta += Math.PI * 2;
        while (delta > Math.PI) delta -= Math.PI * 2;

        const absDelta = Math.abs(delta);
        if (absDelta < (8 * Math.PI) / 180 || absDelta >= Math.PI - 1e-4) {
            return null;
        }

        const isCCW = delta > 0;

        // 回転方向に並んでいる他の円周上の点を近い順に並べる
        const candidates = circlePts
            .filter((p) => p.id !== startId)
            .map((p) => {
                let sweep = isCCW ? p.angle - startAngle : startAngle - p.angle;
                if (sweep < 0) sweep += Math.PI * 2;
                return { id: p.id, sweep };
            })
            .filter((item) => item.sweep > 1e-4 && item.sweep < Math.PI - 1e-4)
            .sort((a, b) => a.sweep - b.sweep);

        if (candidates.length === 0) return null;

        // 基本は最も手前の点。ドラッグ角度がその点を超えたら1段階奥の点へ切り替える
        let chosen = candidates[0];
        const margin = (5 * Math.PI) / 180;
        for (let i = 0; i < candidates.length - 1; i++) {
            if (absDelta > candidates[i].sweep + margin) {
                chosen = candidates[i + 1];
            } else {
                break;
            }
        }

        return chosen.id;
    }

    // 座標 (x, y) に触れている手動マークを上から（新しい順に）探す
    findHitManualMark(x, y, geometry, points) {
        const marks = this.getManualMarks();
        const circleData = geometry.circles?.circle_O;
        const center = circleData ? points[circleData.center] : null;

        for (let i = marks.length - 1; i >= 0; i--) {
            const m = marks[i];

            // 1. 辺マークの判定（線分との距離が 16px 以内）
            if (m.type === "segment" || m.type === "parallel1" || m.type === "parallel2") {
                const A = points[m.points[0]];
                const B = points[m.points[1]];
                if (!A || !B) continue;
                const { dist } = this.distToSegment(x, y, A, B);
                if (dist < this.getScaledDist(16)) return m; // ★ ズーム倍率に連動
            }

            // 2. 角マークの判定（扇形の半径 30px 以内 かつ 2辺の間の角度内）
            else if (m.type === "angle") {
                const A = points[m.points[0]];
                const V = points[m.points[1]];
                const C = points[m.points[2]];
                if (!A || !V || !C) continue;

                const distFromV = Math.hypot(x - V.x, y - V.y);
                if (distFromV > 24 + this.getScaledDist(10)) continue;
                const angleA = Math.atan2(A.y - V.y, A.x - V.x);
                const angleC = Math.atan2(C.y - V.y, C.x - V.x);
                let delta = angleC - angleA;
                while (delta <= -Math.PI) delta += Math.PI * 2;
                while (delta > Math.PI) delta -= Math.PI * 2;

                const clickAngle = Math.atan2(y - V.y, x - V.x);
                let rel = clickAngle - angleA;
                while (rel <= -Math.PI) rel += Math.PI * 2;
                while (rel > Math.PI) rel -= Math.PI * 2;

                const margin = (8 * Math.PI) / 180;
                if (delta >= 0) {
                    if (rel >= -margin && rel <= delta + margin) return m;
                } else {
                    if (rel <= margin && rel >= delta - margin) return m;
                }
            }

            // 3. 弧マークの判定（円周半径 ±18px 以内 かつ 弧の角度範囲内）
            else if (m.type === "arc" && center && circleData) {
                const A = points[m.points[0]];
                const B = points[m.points[1]];
                if (!A || !B) continue;

                const r = circleData.radius;
                const distFromCenter = Math.hypot(x - center.x, y - center.y);
                if (Math.abs(distFromCenter - r) > this.getScaledDist(18)) continue;

                const a1 = Math.atan2(A.y - center.y, A.x - center.x);
                const a2 = Math.atan2(B.y - center.y, B.x - center.x);
                let delta = a2 - a1;
                while (delta <= -Math.PI) delta += Math.PI * 2;
                while (delta > Math.PI) delta -= Math.PI * 2;

                const clickAngle = Math.atan2(y - center.y, x - center.x);
                let rel = clickAngle - a1;
                while (rel <= -Math.PI) rel += Math.PI * 2;
                while (rel > Math.PI) rel -= Math.PI * 2;

                const margin = (6 * Math.PI) / 180;
                if (delta >= 0) {
                    if (rel >= -margin && rel <= delta + margin) return m;
                } else {
                    if (rel <= margin && rel >= delta - margin) return m;
                }
            }
        }

        return null;
    }




    bindSvgInteraction() {
        this.svgElement.style.touchAction = "none";

        // ズーム倍率に応じてヒット判定の許容半径を自動調整（拡大するほど精密に選べる）
        const getScaledDist = (basePx) => basePx / Math.max(1, this.getZoomScale());

        const findNearestPoint = (x, y, points, baseMaxDist = 24) => {
            const maxDist = getScaledDist(baseMaxDist);
            let nearestId = null;
            let minDist = maxDist;
            for (const [id, pt] of Object.entries(points)) {
                const d = Math.hypot(pt.x - x, pt.y - y);
                if (d < minDist) {
                    minDist = d;
                    nearestId = id;
                }
            }
            return nearestId;
        };

        const isLineLikeTool = (tool) =>
            tool === "segment" || tool === "parallel1" || tool === "parallel2";

        const getPinchMetrics = () => {
            const pts = [...this.activePointers.values()];
            if (pts.length < 2) return null;
            const [p1, p2] = pts;
            const dist = Math.hypot(p2.clientX - p1.clientX, p2.clientY - p1.clientY);
            const midClient = {
                clientX: (p1.clientX + p2.clientX) / 2,
                clientY: (p1.clientY + p2.clientY) / 2
            };
            const midSvg = this.getSvgCoords(midClient);
            return { dist, midClient, midSvg };
        };

        // 1. 押し始め（Pointer Down）
        this.svgElement.addEventListener("pointerdown", (e) => {
            const { geometry, points } = this.getState();
            if (!geometry || !points) return;

            this.svgElement.setPointerCapture?.(e.pointerId);
            this.activePointers.set(e.pointerId, { clientX: e.clientX, clientY: e.clientY });

            // ★ 2本目の指が触れたらピンチ操作モードに即切り替え（1本目の誤描画をキャンセル）
            if (this.activePointers.size === 2) {
                this.dragState = null;
                this.onPreviewMark(null);
                const metrics = getPinchMetrics();
                if (metrics && metrics.dist > 5) {
                    this.pinchState = {
                        lastDist: metrics.dist,
                        lastMidClient: metrics.midClient
                    };
                }
                return;
            }
            if (this.activePointers.size > 2) return;

            const { x, y } = this.getSvgCoords(e);
            const nearestPt = findNearestPoint(x, y, points, 24);

            // (A) 辺・平行記号モード：頂点の上から押し始めた場合
            if (isLineLikeTool(this.markTool) && nearestPt) {
                this.dragState = {
                    mode: this.markTool,
                    startId: nearestPt,
                    startX: x,
                    startY: y,
                    currentTarget: null,
                    moved: false
                };
                return;
            }

            // (B) 角モード：線分の上から押し始めた場合
            if (this.markTool === "angle") {
                const clickedSeg = this.findNearestAtomicSegment(x, y, geometry, points, 18);
                if (clickedSeg) {
                    const [p1, p2] = clickedSeg;
                    const d1 = Math.hypot(points[p1].x - x, points[p1].y - y);
                    const d2 = Math.hypot(points[p2].x - x, points[p2].y - y);
                    const vertexId = d1 <= d2 ? p1 : p2;
                    const baseRayId = d1 <= d2 ? p2 : p1;

                    this.dragState = {
                        mode: "angle",
                        vertexId,
                        baseRayId,
                        startX: x,
                        startY: y,
                        currentTarget: null,
                        moved: false
                    };
                    return;
                }
            }

            // (C) 弧モード：円周上の頂点から押し始めた場合
            if (this.markTool === "arc" && nearestPt) {
                const circlePts = this.getPointsOnCircle(geometry, points);
                if (circlePts.some((p) => p.id === nearestPt)) {
                    this.dragState = {
                        mode: "arc",
                        startId: nearestPt,
                        startX: x,
                        startY: y,
                        currentTarget: null,
                        moved: false
                    };
                    return;
                }
            }

            // (D) 消しゴムモード
            if (this.markTool === "eraser") {
                this.dragState = {
                    mode: "eraser",
                    startX: x,
                    startY: y,
                    moved: false
                };
                const hit = this.findHitManualMark(x, y, geometry, points);
                if (hit) {
                    this.onEraseMarkById(hit.id);
                    this.render();
                }
                return;
            }

            // (E) 拡大中（1.0倍より大きい）＆メモOFFのときは1本指ドラッグで画面移動（パン）準備
            if (this.markTool === "off" && this.getZoomScale() > 1.01) {
                this.dragState = {
                    mode: "pan",
                    startClientX: e.clientX,
                    startClientY: e.clientY,
                    lastClientX: e.clientX,
                    lastClientY: e.clientY,
                    moved: false
                };
            }
        });

        // 2. ドラッグ中（Pointer Move）
        this.svgElement.addEventListener("pointermove", (e) => {
            if (this.activePointers.has(e.pointerId)) {
                this.activePointers.set(e.pointerId, { clientX: e.clientX, clientY: e.clientY });
            }

            // ★ 2本指ピンチズーム＆同時スライド処理
            if (this.activePointers.size === 2 && this.pinchState) {
                const metrics = getPinchMetrics();
                if (!metrics || metrics.dist < 5) return;

                // 2本指の中点移動分をパン
                const prevSvg = this.getSvgCoords(this.pinchState.lastMidClient);
                const currSvg = metrics.midSvg;
                this.onPanViewBox(prevSvg.x - currSvg.x, prevSvg.y - currSvg.y);

                // 2本指の距離変化分でズーム
                const factor = metrics.dist / this.pinchState.lastDist;
                if (Math.abs(factor - 1) > 0.005) {
                    const updatedMidSvg = this.getSvgCoords(metrics.midClient);
                    this.onPinchZoom(factor, updatedMidSvg.x, updatedMidSvg.y);
                }

                this.pinchState.lastDist = metrics.dist;
                this.pinchState.lastMidClient = metrics.midClient;
                return;
            }

            if (!this.dragState) return;
            const { geometry, points } = this.getState();
            if (!geometry || !points) return;

            // 1本指パン処理
            if (this.dragState.mode === "pan") {
                const moveDist = Math.hypot(
                    e.clientX - this.dragState.startClientX,
                    e.clientY - this.dragState.startClientY
                );
                if (moveDist > 6) this.dragState.moved = true;
                if (this.dragState.moved) {
                    const prevSvg = this.getSvgCoords({
                        clientX: this.dragState.lastClientX,
                        clientY: this.dragState.lastClientY
                    });
                    const currSvg = this.getSvgCoords(e);
                    this.onPanViewBox(prevSvg.x - currSvg.x, prevSvg.y - currSvg.y);
                    this.dragState.lastClientX = e.clientX;
                    this.dragState.lastClientY = e.clientY;
                }
                return;
            }

            const { x, y } = this.getSvgCoords(e);
            if (Math.hypot(x - this.dragState.startX, y - this.dragState.startY) > getScaledDist(8)) {
                this.dragState.moved = true;
            }

            if (!this.dragState.moved) return;

            if (isLineLikeTool(this.dragState.mode) && isLineLikeTool(this.markTool)) {
                const targetId = this.resolveDraggedSegmentEnd(
                    this.dragState.startId,
                    x,
                    y,
                    geometry,
                    points
                );
                if (targetId !== this.dragState.currentTarget) {
                    this.dragState.currentTarget = targetId;
                    this.onPreviewMark(
                        targetId
                            ? {
                                type: this.markTool,
                                points: [this.dragState.startId, targetId],
                                color: this.selectedMarkColor
                            }
                            : null
                    );
                }
            } else if (this.dragState.mode === "angle" && this.markTool === "angle") {
                const anglePts = this.resolveDraggedAngle(
                    this.dragState.vertexId,
                    this.dragState.baseRayId,
                    x,
                    y,
                    geometry,
                    points
                );
                const prevKey = this.dragState.currentTarget?.join("-") ?? "";
                const nextKey = anglePts?.join("-") ?? "";
                if (prevKey !== nextKey) {
                    this.dragState.currentTarget = anglePts;
                    this.onPreviewMark(
                        anglePts
                            ? {
                                type: "angle",
                                points: anglePts,
                                color: this.selectedMarkColor
                            }
                            : null
                    );
                }
            } else if (this.dragState.mode === "arc" && this.markTool === "arc") {
                const targetId = this.resolveDraggedArcEnd(
                    this.dragState.startId,
                    x,
                    y,
                    geometry,
                    points
                );
                if (targetId !== this.dragState.currentTarget) {
                    this.dragState.currentTarget = targetId;
                    this.onPreviewMark(
                        targetId
                            ? {
                                type: "arc",
                                points: [this.dragState.startId, targetId],
                                color: this.selectedMarkColor
                            }
                            : null
                    );
                }
            } else if (this.dragState.mode === "eraser" && this.markTool === "eraser") {
                const hit = this.findHitManualMark(x, y, geometry, points);
                if (hit) {
                    this.onEraseMarkById(hit.id);
                    this.render();
                }
            }
        });
        // 3. 離したとき・キャンセル時（Pointer Up / Cancel）
        const handlePointerEnd = (e) => {
            this.activePointers.delete(e.pointerId);
            if (this.activePointers.size < 2) {
                this.pinchState = null;
            }
            const { geometry, points } = this.getState();
            if (!geometry || !points) return;
            const { x, y } = this.getSvgCoords(e);
            if (this.dragState) {
                const { mode, startId, currentTarget, moved } = this.dragState;
                this.dragState = null;
                this.onPreviewMark(null);
                if (mode === "pan") {
                    // ドラッグ移動していた場合はタップ入力を発生させない
                    if (moved) return;
                } else if (mode === "eraser") {
                    this.render();
                    return;
                } else if (moved) {
                    if (isLineLikeTool(mode) && currentTarget && currentTarget !== startId) {
                        this.onAddManualMark({
                            type: mode,
                            points: [startId, currentTarget],
                            color: this.selectedMarkColor
                        });
                    } else if (mode === "angle" && currentTarget) {
                        this.onAddManualMark({
                            type: "angle",
                            points: currentTarget,
                            color: this.selectedMarkColor
                        });
                    } else if (mode === "arc" && currentTarget && currentTarget !== startId) {
                        this.onAddManualMark({
                            type: "arc",
                            points: [startId, currentTarget],
                            color: this.selectedMarkColor
                        });
                    }
                    this.render();
                    return;
                }
            }
            // ピンチ操作直後の指離しではタップ判定しない
            if (this.activePointers.size > 0) return;
            const nearestId = findNearestPoint(x, y, points, 24);
            // (B) 図形マーク（メモ）モードのタップ処理
            if (this.markTool !== "off") {
                if (this.markTool === "eraser") {
                    const hit = this.findHitManualMark(x, y, geometry, points);
                    if (hit) {
                        this.onEraseMarkById(hit.id);
                    } else if (nearestId) {
                        this.onEraseNearPoint(nearestId);
                    }
                    this.render();
                    return;
                }
                if (isLineLikeTool(this.markTool)) {
                    const clickedSeg = this.findNearestAtomicSegment(x, y, geometry, points, 18);
                    if (clickedSeg) {
                        this.pendingMarkPoints = [];
                        this.onAddManualMark({
                            type: this.markTool,
                            points: clickedSeg,
                            color: this.selectedMarkColor
                        });
                        this.render();
                        return;
                    }
                    if (nearestId) {
                        this.pendingMarkPoints.push(nearestId);
                        if (this.pendingMarkPoints.length >= 2) {
                            const pts = [...this.pendingMarkPoints];
                            this.pendingMarkPoints = [];
                            if (pts[0] !== pts[1]) {
                                this.onAddManualMark({
                                    type: this.markTool,
                                    points: pts,
                                    color: this.selectedMarkColor
                                });
                            }
                        }
                        this.render();
                    }
                    return;
                }
                if (this.markTool === "angle") {
                    const detectedAngle = this.resolveClickedAngle(x, y, geometry, points);
                    if (detectedAngle) {
                        this.pendingMarkPoints = [];
                        this.onAddManualMark({
                            type: "angle",
                            points: detectedAngle,
                            color: this.selectedMarkColor
                        });
                        this.render();
                        return;
                    }
                    return;
                }
                if (this.markTool === "arc") {
                    const clickedArc = this.resolveClickedArc(x, y, geometry, points);
                    if (clickedArc) {
                        this.pendingMarkPoints = [];
                        this.onAddManualMark({
                            type: "arc",
                            points: clickedArc,
                            color: this.selectedMarkColor
                        });
                        this.render();
                        return;
                    }
                    if (nearestId) {
                        const circlePts = this.getPointsOnCircle(geometry, points);
                        if (circlePts.some((p) => p.id === nearestId)) {
                            this.pendingMarkPoints.push(nearestId);
                            if (this.pendingMarkPoints.length >= 2) {
                                const pts = [...this.pendingMarkPoints];
                                this.pendingMarkPoints = [];
                                if (pts[0] !== pts[1]) {
                                    this.onAddManualMark({
                                        type: "arc",
                                        points: pts,
                                        color: this.selectedMarkColor
                                    });
                                }
                            }
                            this.render();
                        }
                    }
                    return;
                }
            }
            // (C) 通常の証明空欄入力モード
            if (!nearestId || this.steps.length === 0) return;
            const step = this.steps[this.focusedStepIdx];
            if (!step) return;
            const targetArr = this.focusedTarget.area === "reason" ? step.reasonSlots : step.slots;
            if (!targetArr || targetArr.length === 0) return;
            targetArr[this.focusedTarget.index] = nearestId;
            this.gradeResult = null;
            if (this.focusedTarget.index + 1 < targetArr.length) {
                this.focusedTarget.index++;
            } else if (this.focusedTarget.area === "reason" && step.slots.length > 0) {
                this.focusedTarget = { area: "main", index: 0 };
            }
            this.render();
            this.syncHighlight();
        };
        this.svgElement.addEventListener("pointerup", handlePointerEnd);
        this.svgElement.addEventListener("pointercancel", handlePointerEnd);
        // PCマウスホイールでのズームにも対応（任意で便利）
        this.svgElement.addEventListener("wheel", (e) => {
            e.preventDefault();
            const svgPt = this.getSvgCoords(e);
            const factor = e.deltaY < 0 ? 1.15 : 0.87;
            this.onPinchZoom(factor, svgPt.x, svgPt.y);
        }, { passive: false });
        // キーボードショートカット（Ctrl+Z / Cmd+Z で元に戻す、Ctrl+Y / Ctrl+Shift+Z でやり直す）
        document.addEventListener("keydown", (e) => {
            if (e.target.closest("input, select, textarea")) return;
            if (!(e.ctrlKey || e.metaKey)) return;
            if (e.key.toLowerCase() === "z" && !e.shiftKey) {
                if (this.canUndoMark()) {
                    e.preventDefault();
                    this.onUndoMark();
                }
            } else if (e.key.toLowerCase() === "y" || (e.key.toLowerCase() === "z" && e.shiftKey)) {
                if (this.canRedoMark()) {
                    e.preventDefault();
                    this.onRedoMark();
                }
            }
        });
    }



    addStep(kind, options = {}) {
        const relationType = options.relationType ?? "congruent";
        const eqSubType = options.eqSubType ?? "addition";
        const declMode = options.declMode ?? "pair"; // "pair" | "single"

        let slotCount = 6;
        if (kind === "declaration") slotCount = declMode === "pair" ? 6 : 3;
        else if (kind === "equal_length" || kind === "parallel") slotCount = 4;
        else if (kind === "right_angle") slotCount = 3;
        else if (kind === "angle_equation") {
            slotCount = eqSubType === "sum180_2" ? 6 : 9;
        } else if (kind === "double_angle") slotCount = 6;

        const defaultRuleOpt = RULE_OPTIONS_BY_KIND[kind]?.[0];
        const defaultRule = defaultRuleOpt?.value ?? "";
        const reasonSlotCount =
            kind === "angle_equation"
                ? (ANGLE_EQ_TYPES.find((t) => t.value === eqSubType)?.reasonSlotCount ?? 0)
                : kind === "double_angle"
                    ? 2
                    : (defaultRuleOpt?.reasonSlotCount ?? 0);

        const newStep = {
            kind,
            declMode,
            rule: defaultRule,
            relationType,
            eqSubType,
            conditionName: CONDITION_OPTIONS[relationType]?.[0] ?? "",
            slots: Array(slotCount).fill(""),
            reasonSlots: Array(reasonSlotCount).fill(""),
            deps: []
        };

        this.steps.push(newStep);
        this.focusedStepIdx = this.steps.length - 1;
        this.focusedTarget =
            reasonSlotCount > 0 ? { area: "reason", index: 0 } : { area: "main", index: 0 };
        this.gradeResult = null;

        this.markTool = "off";
        this.pendingMarkPoints = [];
        this.onPreviewMark(null);

        if (window.innerWidth <= 860) {
            this.isPaletteOpen = false;
        }

        this.render();
        this.syncHighlight();

        // ★追加：新しく追加されたカードの位置へ自動スクロール（固定図形の下に隠れないよう補正）
        requestAnimationFrame(() => {
            const cards = this.container.querySelectorAll(".builder-card");
            const newCard = cards[cards.length - 1];
            if (!newCard) return;

            let topOffset = 12;
            if (window.innerWidth <= 860) {
                const leftPane = document.querySelector(".left-pane");
                if (leftPane) {
                    topOffset += leftPane.getBoundingClientRect().height;
                }
            } else {
                const header = document.querySelector(".app-header");
                if (header) {
                    topOffset += header.getBoundingClientRect().height;
                }
            }

            const cardTop = newCard.getBoundingClientRect().top + window.scrollY;
            window.scrollTo({
                top: Math.max(0, cardTop - topOffset),
                behavior: "smooth"
            });
        });
    }


    // このステップで根拠スロットを省略できるか判定（前のステップを引用している場合）
    isReasonOmitted(step) {
        const ruleOpt = RULE_OPTIONS_BY_KIND[step.kind]?.find((r) => r.value === step.rule);
        if (!ruleOpt?.omitIfCitedKind) return false;
        return (step.deps ?? []).some((d) => {
            const targetStep = this.steps[d - 1];
            return targetStep && targetStep.kind === ruleOpt.omitIfCitedKind;
        });
    }

    // 各ステップに割り振る丸数字のマップ（宣言ブロックには丸数字を振らない）
    getCircledNumberMap() {
        const map = new Map();
        let count = 1;
        this.steps.forEach((step, idx) => {
            if (step.kind !== "declaration") {
                map.set(idx + 1, count++);
            }
        });
        return map;
    }

    syncHighlight() {
        const step = this.steps[this.focusedStepIdx];
        if (!step) {
            this.onHighlightChange(null);
            return;
        }

        const s = step.slots;
        const rs = step.reasonSlots ?? [];
        const segments = [];
        const angles = [];
        const arcs = [];
        let rightAngles = [];

        // 根拠スロットのハイライト（弧や平行線・二等辺など）
        // 根拠スロットのハイライト（弧や平行線・二等辺など）
        if ((step.rule === "inscribed" || step.kind === "double_angle") && rs[0] && rs[1]) {
            arcs.push({ circle: "circle_O", points: [rs[0], rs[1]], theme: "primary" });
        } else if (step.rule === "equal_arc_inscribed") {
            if (rs[0] && rs[1]) arcs.push({ circle: "circle_O", points: [rs[0], rs[1]], theme: "primary" });
            if (rs[2] && rs[3]) arcs.push({ circle: "circle_O", points: [rs[2], rs[3]], theme: "secondary" });
        } else if (step.rule === "alternate_angle" || step.rule === "corresponding_angle") {
            if (!this.isReasonOmitted(step)) {
                if (rs[0] && rs[1]) segments.push({ points: [rs[0], rs[1]], theme: "primary" });
                if (rs[2] && rs[3]) segments.push({ points: [rs[2], rs[3]], theme: "secondary" });
            }
        } else if (step.rule === "isosceles") {
            if (rs[0] && rs[1]) segments.push({ points: [rs[0], rs[1]], theme: "primary" });
            if (rs[1] && rs[2]) segments.push({ points: [rs[1], rs[2]], theme: "primary" });
            if (rs[2] && rs[0]) segments.push({ points: [rs[2], rs[0]], theme: "primary" });
            if (step.kind === "equal_angle" && !this.isReasonOmitted(step)) {
                if (rs[3] && rs[4]) segments.push({ points: [rs[3], rs[4]], theme: "secondary" });
                if (rs[5] && rs[6]) segments.push({ points: [rs[5], rs[6]], theme: "secondary" });
            }
        }




        // 結論スロットのハイライト
        if (step.kind === "equal_angle") {
            if (s[0] && s[1] && s[2]) {
                angles.push({ points: [s[0], s[1], s[2]], showTick: true, theme: "primary" });
            }
            if (s[3] && s[4] && s[5]) {
                angles.push({ points: [s[3], s[4], s[5]], showTick: true, theme: "secondary" });
            }
        } else if (step.kind === "double_angle") {
            if (s[0] && s[1] && s[2]) {
                angles.push({ points: [s[0], s[1], s[2]], showTick: false, theme: "primary" });
            }
            if (s[3] && s[4] && s[5]) {
                angles.push({ points: [s[3], s[4], s[5]], showTick: false, theme: "secondary" });
            }
        } else if (step.kind === "right_angle") {
            if (s[0] && s[1] && s[2]) rightAngles = [{ points: [s[0], s[1], s[2]] }];
        } else if (step.kind === "equal_length" || step.kind === "parallel") {
            // 二等辺三角形の逆で辺が等しいことを示すときは、三角形(primary)と区別して両方とも2つ目の色(secondary)にする
            if (step.kind === "equal_length" && step.rule === "isosceles") {
                if (s[0] && s[1]) segments.push({ points: [s[0], s[1]], theme: "secondary" });
                if (s[2] && s[3]) segments.push({ points: [s[2], s[3]], theme: "secondary" });
            } else {
                if (s[0] && s[1]) segments.push({ points: [s[0], s[1]], theme: "primary" });
                if (s[2] && s[3]) segments.push({ points: [s[2], s[3]], theme: "secondary" });
            }
        }
        else if (step.kind === "segment_addition") {
            if (s[2] && s[3]) segments.push({ points: [s[2], s[3]], theme: "primary" });
            if (s[4] && s[5]) segments.push({ points: [s[4], s[5]], theme: "secondary" });
        } else if (step.kind === "angle_equation") {
            if (step.eqSubType === "addition" || step.eqSubType === "exterior") {
                if (s[0] && s[1] && s[2]) angles.push({ points: [s[0], s[1], s[2]], showTick: false, theme: "secondary" });
                if (s[3] && s[4] && s[5]) angles.push({ points: [s[3], s[4], s[5]], showTick: false, theme: "primary" });
                if (s[6] && s[7] && s[8]) angles.push({ points: [s[6], s[7], s[8]], showTick: false, theme: "primary" });
            } else {
                const count = Math.floor(s.length / 3);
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
        } else if (step.kind === "triangle_relation" || step.kind === "declaration") {
            if (s[0] && s[1]) segments.push({ points: [s[0], s[1]], theme: "primary" });
            if (s[1] && s[2]) segments.push({ points: [s[1], s[2]], theme: "primary" });
            if (s[2] && s[0]) segments.push({ points: [s[2], s[0]], theme: "primary" });
            if (s[3] && s[4]) segments.push({ points: [s[3], s[4]], theme: "secondary" });
            if (s[4] && s[5]) segments.push({ points: [s[4], s[5]], theme: "secondary" });
            if (s[5] && s[3]) segments.push({ points: [s[5], s[3]], theme: "secondary" });
        }

        this.onHighlightChange({ segments, angles, arcs, rightAngles });
    }

    // 組み立てたステップからPDF模範解答風の記述文章をリアルタイム生成
    generateLiveProofText() {
        if (this.steps.length === 0) return "（上のボタンからブロックを追加すると、ここに記述式の清書がリアルタイムで表示されます）";

        const circledMap = this.getCircledNumberMap();
        const fmt = (val) => val || "□";
        const lines = [];

        this.steps.forEach((step, idx) => {
            const rawNum = idx + 1;
            const cNum = circledMap.get(rawNum);
            const rawCircles = ["①", "②", "③", "④", "⑤", "⑥", "⑦", "⑧", "⑨", "⑩", "⑪", "⑫", "⑬", "⑭", "⑮", "⑯", "⑰", "⑱", "⑲", "⑳"];
            const getPureCircle = (n) => rawCircles[n - 1] ?? `${n}`;

            const numSuffix = cNum ? ` ……${getPureCircle(cNum)}` : "";

            const citedCircled = (step.deps ?? [])
                .map((d) => circledMap.get(d))
                .filter(Boolean)
                .map(getPureCircle);
            const depPrefix = citedCircled.length > 0 ? `${citedCircled.join("，")} より、` : "";
            const s = step.slots.map(fmt);
            const rs = (step.reasonSlots ?? []).map(fmt);
            const omitted = this.isReasonOmitted(step);
            if (step.kind === "declaration") {
                if (step.declMode === "pair") {
                    lines.push(`△${s[0]}${s[1]}${s[2]} と △${s[3]}${s[4]}${s[5]} において、`);
                } else {
                    lines.push(`△${s[0]}${s[1]}${s[2]} において、`);
                }
                return;
            }
            if (step.kind === "equal_angle") {
                const eq = `∠${s[0]}${s[1]}${s[2]} = ∠${s[3]}${s[4]}${s[5]}`;
                let reason = "";
                if (step.rule === "assumption") {
                    reason = "仮定より、";
                } else if (step.rule === "inscribed") {
                    reason = `弧${rs[0]}${rs[1]} で円周角の定理より、`;
                } else if (step.rule === "equal_arc_inscribed") {
                    reason = `仮定より、弧${rs[0]}${rs[1]} = 弧${rs[2]}${rs[3]} で、等しい弧に対する円周角は等しいので、`;
                } else if (step.rule === "alternate_angle") {
                    reason = omitted
                        ? "錯角は等しいので、"
                        : `仮定より、${rs[0]}${rs[1]} ∥ ${rs[2]}${rs[3]} で錯角は等しいので、`;
                } else if (step.rule === "corresponding_angle") {
                    reason = omitted
                        ? "同位角は等しいので、"
                        : `仮定より、${rs[0]}${rs[1]} ∥ ${rs[2]}${rs[3]} で同位角は等しいので、`;
                } else if (step.rule === "vertical") {
                    reason = "対頂角は等しいので、";
                } else if (step.rule === "common") {
                    reason = "共通な角より、";
                } else if (step.rule === "isosceles") {
                    if (omitted) {
                        lines.push(`${depPrefix}△${rs[0]}${rs[1]}${rs[2]} は二等辺三角形だから、底角より、\n${eq}${numSuffix}`);
                    } else {
                        lines.push(`仮定より、△${rs[0]}${rs[1]}${rs[2]} は ${rs[3]}${rs[4]} = ${rs[5]}${rs[6]} の二等辺三角形だから、底角は等しいので、\n${eq}${numSuffix}`);
                    }
                    return;
                }
                lines.push(`${depPrefix}${reason}${eq}${numSuffix}`);
            } else if (step.kind === "double_angle") {
                lines.push(`${depPrefix}弧${rs[0]}${rs[1]} で円周角の定理より、\n∠${s[0]}${s[1]}${s[2]} = 2∠${s[3]}${s[4]}${s[5]}${numSuffix}`);
            } else if (step.kind === "equal_length") {
                const eq = `${s[0]}${s[1]} = ${s[2]}${s[3]}`;
                let reason = "";
                if (step.rule === "assumption") reason = "仮定より、";
                else if (step.rule === "common") reason = "共通な辺より、";
                else if (step.rule === "radius") reason = "半径は等しいので、";
                else if (step.rule === "isosceles") {
                    lines.push(`${depPrefix}2つの角が等しいので △${rs[0]}${rs[1]}${rs[2]} は二等辺三角形となるから、\n${eq}${numSuffix}`);
                    return;
                }

                lines.push(`${depPrefix}${reason}${eq}${numSuffix}`);
            } else if (step.kind === "right_angle") {
                const eq = `∠${s[0]}${s[1]}${s[2]} = 90°`;
                const reason =
                    step.rule === "diameter_angle"
                        ? `${rs[0]}${rs[1]} は直径だから、半円の弧に対する円周角より、`
                        : "仮定より、";
                lines.push(`${depPrefix}${reason}${eq}${numSuffix}`);
            } else if (step.kind === "parallel") {
                const eq = `${s[0]}${s[1]} ∥ ${s[2]}${s[3]}`;
                let reason = "";
                if (step.rule === "assumption") reason = "仮定より、";
                else if (step.rule === "alternate_converse") reason = "錯角が等しいので、";
                else if (step.rule === "corresponding_converse") reason = "同位角が等しいので、";
                lines.push(`${depPrefix}${reason}${eq}${numSuffix}`);

            } else if (step.kind === "segment_addition") {
                lines.push(`図より、${s[0]}${s[1]} = ${s[2]}${s[3]} + ${s[4]}${s[5]}${numSuffix}`);
            } else if (step.kind === "angle_equation") {
                if (step.eqSubType === "addition") {
                    lines.push(`図より、∠${s[0]}${s[1]}${s[2]} = ∠${s[3]}${s[4]}${s[5]} + ∠${s[6]}${s[7]}${s[8]}${numSuffix}`);
                } else if (step.eqSubType === "exterior") {
                    lines.push(`△${rs[0]}${rs[1]}${rs[2]} で外角の性質より、\n∠${s[0]}${s[1]}${s[2]} = ∠${s[3]}${s[4]}${s[5]} + ∠${s[6]}${s[7]}${s[8]}${numSuffix}`);
                } else if (step.eqSubType === "sum180_3") {
                    lines.push(`△${rs[0]}${rs[1]}${rs[2]} で内角の和は180°なので、\n∠${s[0]}${s[1]}${s[2]} + ∠${s[3]}${s[4]}${s[5]} + ∠${s[6]}${s[7]}${s[8]} = 180°${numSuffix}`);
                } else {
                    const count = Math.floor(s.length / 3);
                    const terms = [];
                    for (let k = 0; k < count; k++) {
                        terms.push(`∠${s[k * 3]}${s[k * 3 + 1]}${s[k * 3 + 2]}`);
                    }
                    lines.push(`直線より、${terms.join(" + ")} = 180°${numSuffix}`);
                }

            } else if (step.kind === "triangle_relation") {
                const symbol = step.relationType === "congruent" ? "≡" : "∽";
                const isLast = idx === this.steps.length - 1;
                const suffix = isLast ? "" : numSuffix;
                lines.push(`${depPrefix}${step.conditionName}ので、\n△${s[0]}${s[1]}${s[2]} ${symbol} △${s[3]}${s[4]}${s[5]}${suffix}`);
            }
        });
        return lines.join("\n");
    }

    render() {
        // ★追加：DOM再構築でページ高さが一瞬縮んで上部へ飛ばされるのを防ぐため、現在のスクロール位置を保存
        const savedScrollX = window.scrollX;
        const savedScrollY = window.scrollY;

        const { geometry, parameter } = this.getState();
        this.container.replaceChildren();
        if (!geometry) {
            this.container.innerHTML = `<p class="placeholder-text">先に過去問を選ぶか「問題を自動生成」を押してください。</p>`;
            return;
        }
        const pointIds = Object.keys(geometry.points ?? {});
        const circledMap = this.getCircledNumberMap();
        const hint = document.createElement("div");
        hint.className = "svg-hint-bar";
        hint.textContent = "💡 黄色い空欄は左の図形の点を直接クリックして入力できます（先に平行や辺を書くと後の理由を省略できます）";
        this.container.appendChild(hint);
        
                // ★ 図形メモ（マーキング）ツールバー（スッキリ2段構成）
        const isMarkActive = this.markTool !== "off";
        const markBar = document.createElement("div");
        markBar.className = `mark-toolbar ${isMarkActive ? "is-active" : ""}`;

        // 1段目：モード切替（証明入力 / 図形メモ） ＋ 履歴操作（戻す・やり直す・全消去）
        const topRow = document.createElement("div");
        topRow.className = "mark-top-row";

        const modeSwitch = document.createElement("div");
        modeSwitch.className = "mark-mode-switch";

        const inputModeBtn = document.createElement("button");
        inputModeBtn.type = "button";
        inputModeBtn.className = `mark-switch-btn ${!isMarkActive ? "active" : ""}`;
        inputModeBtn.textContent = "✏️ 証明入力";
        inputModeBtn.addEventListener("click", () => {
            this.markTool = "off";
            this.pendingMarkPoints = [];
            this.onPreviewMark(null);
            this.render();
        });

        const drawModeBtn = document.createElement("button");
        drawModeBtn.type = "button";
        drawModeBtn.className = `mark-switch-btn ${isMarkActive ? "active" : ""}`;
        drawModeBtn.textContent = "🖍️ 図形メモ";
        drawModeBtn.addEventListener("click", () => {
            if (this.markTool === "off") {
                this.markTool = "segment";
            }
            this.pendingMarkPoints = [];
            this.render();
        });

        modeSwitch.append(inputModeBtn, drawModeBtn);
        topRow.appendChild(modeSwitch);

        // 右側：戻す・やり直す・全消去（コンパクトなアイコンボタン）
        const historyGroup = document.createElement("div");
        historyGroup.className = "mark-history-group";

        const undoBtn = document.createElement("button");
        undoBtn.type = "button";
        undoBtn.className = "mark-icon-btn";
        undoBtn.title = "元に戻す";
        undoBtn.textContent = "↩";
        undoBtn.disabled = !this.canUndoMark();
        undoBtn.addEventListener("click", () => {
            this.pendingMarkPoints = [];
            this.onUndoMark();
        });

        const redoBtn = document.createElement("button");
        redoBtn.type = "button";
        redoBtn.className = "mark-icon-btn";
        redoBtn.title = "やり直す";
        redoBtn.textContent = "↪";
        redoBtn.disabled = !this.canRedoMark();
        redoBtn.addEventListener("click", () => {
            this.pendingMarkPoints = [];
            this.onRedoMark();
        });

        const clearBtn = document.createElement("button");
        clearBtn.type = "button";
        clearBtn.className = "mark-icon-btn danger";
        clearBtn.title = "メモをすべて消去";
        clearBtn.textContent = "全消去";
        clearBtn.addEventListener("click", () => {
            this.pendingMarkPoints = [];
            this.onClearManualMarks();
            this.render();
        });

        historyGroup.append(undoBtn, redoBtn, clearBtn);
        topRow.appendChild(historyGroup);
        markBar.appendChild(topRow);

        // 2段目：図形メモONのときだけ「ペン種類」と「色」をスマートに表示
        if (isMarkActive) {
            const subPanel = document.createElement("div");
            subPanel.className = "mark-sub-panel";

            const penRow = document.createElement("div");
            penRow.className = "mark-pen-row";
            const tools = [
                { id: "segment", label: "辺" },
                { id: "parallel1", label: "平行>" },
                { id: "parallel2", label: "平行>>" },
                { id: "angle", label: "角" },
                { id: "arc", label: "弧" },
                { id: "eraser", label: "消す" }
            ];
            for (const t of tools) {
                const btn = document.createElement("button");
                btn.type = "button";
                btn.className = `mark-pen-btn ${this.markTool === t.id ? "active" : ""} ${t.id === "eraser" ? "eraser" : ""}`;
                btn.textContent = t.label;
                btn.addEventListener("click", () => {
                    this.markTool = t.id;
                    this.pendingMarkPoints = [];
                    this.render();
                });
                penRow.appendChild(btn);
            }
            subPanel.appendChild(penRow);

            const colorRow = document.createElement("div");
            colorRow.className = "mark-color-row";
            for (const c of this.markColors) {
                const swatch = document.createElement("button");
                swatch.type = "button";
                swatch.className = `color-swatch ${this.selectedMarkColor === c.hex ? "selected" : ""}`;
                swatch.style.backgroundColor = c.hex;
                swatch.title = c.label;
                swatch.addEventListener("click", () => {
                    this.selectedMarkColor = c.hex;
                    if (this.markTool === "eraser") {
                        this.markTool = "segment";
                    }
                    this.pendingMarkPoints = [];
                    this.render();
                });
                colorRow.appendChild(swatch);
            }
            subPanel.appendChild(colorRow);

            markBar.appendChild(subPanel);
        }

        this.container.appendChild(markBar);


        // 1. ブロック追加パレット（スマホでは折りたたみ可能）
        const isMobile = window.innerWidth <= 860;
        const showPaletteBody = !isMobile || this.isPaletteOpen || this.steps.length === 0;

        const palette = document.createElement("div");
        palette.className = `builder-palette ${showPaletteBody ? "is-open" : "is-collapsed"}`;

        const paletteHeader = document.createElement("button");
        paletteHeader.type = "button";
        paletteHeader.className = "palette-toggle-header";
        paletteHeader.innerHTML = `
            <span>＋ 証明ステップを追加</span>
            <span class="palette-toggle-icon">${showPaletteBody ? "▲ 閉じる" : "▼ 開く"}</span>
        `;
        paletteHeader.addEventListener("click", () => {
            this.isPaletteOpen = !showPaletteBody;
            this.render();
        });
        palette.appendChild(paletteHeader);

        if (showPaletteBody) {
            const btnRow = document.createElement("div");
            btnRow.className = "palette-buttons";
            const addButtons = [
                { label: "対象宣言 (△と△)", action: () => this.addStep("declaration", { declMode: "pair" }) },
                { label: "角が等しい (∠=∠)", action: () => this.addStep("equal_angle") },
                { label: "辺が等しい (=)", action: () => this.addStep("equal_length") },
                { label: "直角 (∠=90°)", action: () => this.addStep("right_angle") },
                { label: "平行 (∥)", action: () => this.addStep("parallel") },
                { label: "角の和・外角・180°", action: () => this.addStep("angle_equation", { eqSubType: "addition" }) },
                { label: "中心角 = 2×円周角", action: () => this.addStep("double_angle") },
                { label: "辺の足し算 (= +)", action: () => this.addStep("segment_addition") },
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
        }
        this.container.appendChild(palette);

        // 2. 組み立て中のステップ一覧
        const list = document.createElement("div");
        list.className = "builder-steps";
        this.steps.forEach((step, idx) => {
            const evalInfo = this.gradeResult?.stepEvaluations?.[idx];
            const cNum = circledMap.get(idx + 1);
            const card = document.createElement("div");
            card.className = [
                "builder-card",
                step.kind === "declaration" ? "declaration-card" : "",
                idx === this.focusedStepIdx ? "focused" : "",
                evalInfo ? (evalInfo.ok ? "grade-ok" : "grade-ng") : ""
            ].join(" ");
            card.addEventListener("click", (e) => {
                if (e.target.closest("select, button, input, label")) return;
                if (this.focusedStepIdx !== idx) {
                    this.focusedStepIdx = idx;
                    this.focusedTarget =
                        step.reasonSlots?.length > 0 && !this.isReasonOmitted(step)
                            ? { area: "reason", index: 0 }
                            : { area: "main", index: 0 };
                    this.render();
                }
                this.syncHighlight();
            });
            // ヘッダー
            const header = document.createElement("div");
            header.className = "builder-card-header";
            const badgeTitle =
                step.kind === "declaration"
                    ? "【対象宣言】"
                    : `ステップ ${cNum ? toCircledNumber(cNum) : `(${idx + 1})`}`;
            header.innerHTML = `<span class="step-badge">${badgeTitle}</span>`;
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
                    this.syncHighlight();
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
                this.render();
                this.syncHighlight();
            });
            actions.appendChild(delBtn);
            header.appendChild(actions);
            card.appendChild(header);
            // スロット生成ヘルパー（area: "main" | "reason"）
            const makeSlot = (slotIdx, area = "main") => {
                const targetArr = area === "reason" ? step.reasonSlots : step.slots;
                const isTarget =
                    idx === this.focusedStepIdx &&
                    this.focusedTarget.area === area &&
                    this.focusedTarget.index === slotIdx;
                const sel = document.createElement("select");
                sel.className = `slot-select ${isTarget ? "active-target" : ""}`;
                const emptyOpt = document.createElement("option");
                emptyOpt.value = "";
                emptyOpt.textContent = "□";
                sel.appendChild(emptyOpt);
                for (const pId of pointIds) {
                    const opt = document.createElement("option");
                    opt.value = pId;
                    opt.textContent = pId;
                    if (targetArr[slotIdx] === pId) opt.selected = true;
                    sel.appendChild(opt);
                }
                sel.addEventListener("focus", (e) => {
                    e.stopPropagation();
                    this.focusedStepIdx = idx;
                    this.focusedTarget = { area, index: slotIdx };

                    // ★任意：空欄（□）にフォーカスしたときも自動で証明入力モードへ戻す
                    if (this.markTool !== "off") {
                        this.markTool = "off";
                        this.pendingMarkPoints = [];
                        this.onPreviewMark(null);
                        this.render();
                        return;
                    }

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
                    targetArr[slotIdx] = e.target.value;
                    if (e.target.value) {
                        if (slotIdx + 1 < targetArr.length) {
                            this.focusedTarget = { area, index: slotIdx + 1 };
                        } else if (area === "reason" && step.slots.length > 0) {
                            this.focusedTarget = { area: "main", index: 0 };
                        }
                    }
                    this.gradeResult = null;
                    this.render();
                    this.syncHighlight();
                });
                return sel;
            };
            const makeTerm = (prefix, slotIndices, area = "main") => {
                const span = document.createElement("span");
                span.className = "term-group";
                if (prefix) span.append(prefix);
                for (const sIdx of slotIndices) {
                    span.appendChild(makeSlot(sIdx, area));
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
            if (step.kind === "declaration") {
                const modeSel = document.createElement("select");
                modeSel.className = "rule-select";
                modeSel.innerHTML = `<option value="pair" ${step.declMode === "pair" ? "selected" : ""}>2つの三角形（△と△において）</option> <option value="single" ${step.declMode === "single" ? "selected" : ""}>1つの三角形（△において）</option>`;
                modeSel.addEventListener("change", (e) => {
                    step.declMode = e.target.value;
                    step.slots = Array(step.declMode === "pair" ? 6 : 3).fill("");
                    this.focusedTarget = { area: "main", index: 0 };
                    this.render();
                    this.syncHighlight();
                });
                bodyRow.appendChild(modeSel);
                if (step.declMode === "pair") {
                    bodyRow.append(makeTerm("△", [0, 1, 2]), makeOp("と"), makeTerm("△", [3, 4, 5]), makeOp("において、"));
                } else {
                    bodyRow.append(makeTerm("△", [0, 1, 2]), makeOp("において、"));
                }
                card.appendChild(bodyRow);
            } else if (RULE_OPTIONS_BY_KIND[step.kind]) {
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
                    const rOpt = RULE_OPTIONS_BY_KIND[step.kind].find((r) => r.value === step.rule);
                    step.reasonSlots = Array(rOpt?.reasonSlotCount ?? 0).fill("");
                    this.focusedTarget =
                        step.reasonSlots.length > 0 && !this.isReasonOmitted(step)
                            ? { area: "reason", index: 0 }
                            : { area: "main", index: 0 };
                    this.gradeResult = null;
                    this.render();
                    this.syncHighlight();
                });
                bodyRow.appendChild(ruleSel);
                // 根拠の点スロット（省略可能な場合はバッジ表示）
                const omitted = this.isReasonOmitted(step);
                if (step.reasonSlots?.length > 0) {
                    const detailBox = document.createElement("span");
                    detailBox.className = "reason-detail-box";

                    if (step.rule === "isosceles" && step.kind === "equal_angle") {
                        detailBox.append(makeTerm("△", [0, 1, 2], "reason"), "は");
                        if (omitted) {
                            const badge = document.createElement("span");
                            badge.className = "omitted-badge";
                            badge.textContent = "✓ 前の番号で辺を証明済みのため辺省略OK";
                            detailBox.append(badge, "の二等辺三角形だから、底角より");
                        } else {
                            detailBox.append(
                                makeTerm("", [3, 4], "reason"),
                                makeOp("="),
                                makeTerm("", [5, 6], "reason"),
                                "の二等辺三角形だから、底角より"
                            );
                        }
                        bodyRow.appendChild(detailBox);
                    } else if (step.rule === "isosceles" && step.kind === "equal_length") {
                        detailBox.append("2つの角が等しいので", makeTerm("△", [0, 1, 2], "reason"), "は二等辺三角形となるから");
                        bodyRow.appendChild(detailBox);
                    } else if (omitted) {
                        const badge = document.createElement("span");
                        badge.className = "omitted-badge";
                        badge.textContent = "✓ 前の番号で宣言済みのため根拠の線分省略OK";
                        bodyRow.appendChild(badge);
                    } else {
                        if (step.rule === "inscribed") {
                            detailBox.append(makeTerm("弧", [0, 1], "reason"), "で円周角の定理より");
                        } else if (step.rule === "equal_arc_inscribed") {
                            detailBox.append(
                                makeTerm("弧", [0, 1], "reason"),
                                makeOp("="),
                                makeTerm("弧", [2, 3], "reason"),
                                "より"
                            );
                        } else if (step.rule === "alternate_angle" || step.rule === "corresponding_angle") {
                            detailBox.append(makeTerm("", [0, 1], "reason"), makeOp("∥"), makeTerm("", [2, 3], "reason"), "より");
                        } else if (step.rule === "diameter_angle") {
                            detailBox.append("直径", makeTerm("", [0, 1], "reason"), "より");
                        }
                        bodyRow.appendChild(detailBox);
                    }
                }

                const eqRow = document.createElement("div");
                eqRow.className = "builder-row";
                if (step.kind === "equal_angle") {
                    eqRow.append(makeTerm("∠", [0, 1, 2]), makeOp("="), makeTerm("∠", [3, 4, 5]));
                } else if (step.kind === "equal_length") {
                    eqRow.append(makeTerm("", [0, 1]), makeOp("="), makeTerm("", [2, 3]));
                } else if (step.kind === "right_angle") {
                    eqRow.append(makeTerm("∠", [0, 1, 2]), makeOp("= 90°"));
                } else if (step.kind === "parallel") {
                    eqRow.append(makeTerm("", [0, 1]), makeOp("∥"), makeTerm("", [2, 3]));
                }
                card.appendChild(bodyRow);
                card.appendChild(eqRow);
            } else if (step.kind === "segment_addition") {
                bodyRow.append(
                    makeOp("図より、"),
                    makeTerm("", [0, 1]),
                    makeOp("="),
                    makeTerm("", [2, 3]),
                    makeOp("+"),
                    makeTerm("", [4, 5])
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
                    const found = ANGLE_EQ_TYPES.find((t) => t.value === step.eqSubType);
                    step.slots = Array(found?.slots ?? 9).fill("");
                    step.reasonSlots = Array(found?.reasonSlotCount ?? 0).fill("");
                    this.focusedTarget =
                        step.reasonSlots.length > 0 ? { area: "reason", index: 0 } : { area: "main", index: 0 };
                    this.gradeResult = null;
                    this.render();
                    this.syncHighlight();
                });
                bodyRow.appendChild(eqSel);
                if (step.reasonSlots?.length === 3) {
                    const detailBox = document.createElement("span");
                    detailBox.className = "reason-detail-box";
                    detailBox.append(makeTerm("△", [0, 1, 2], "reason"), "で");
                    bodyRow.appendChild(detailBox);
                }
                card.appendChild(bodyRow);
                const eqRow = document.createElement("div");
                eqRow.className = "builder-row";
                if (step.eqSubType === "addition" || step.eqSubType === "exterior") {
                    eqRow.append(
                        makeTerm("∠", [0, 1, 2]),
                        makeOp("="),
                        makeTerm("∠", [3, 4, 5]),
                        makeOp("+"),
                        makeTerm("∠", [6, 7, 8])
                    );
                } else if (step.eqSubType === "sum180_3") {
                    eqRow.append(
                        makeTerm("∠", [0, 1, 2]),
                        makeOp("+"),
                        makeTerm("∠", [3, 4, 5]),
                        makeOp("+"),
                        makeTerm("∠", [6, 7, 8]),
                        makeOp("= 180°")
                    );
                } else if (step.eqSubType === "sum180_2") {
                    const count = Math.floor(step.slots.length / 3);
                    for (let k = 0; k < count; k++) {
                        if (k > 0) eqRow.append(makeOp("+"));
                        eqRow.append(makeTerm("∠", [k * 3, k * 3 + 1, k * 3 + 2]));
                    }
                    eqRow.append(makeOp("= 180°"));

                    // 角を増減するボタン
                    const addAngBtn = document.createElement("button");
                    addAngBtn.type = "button";
                    addAngBtn.className = "icon-btn";
                    addAngBtn.textContent = "＋角";
                    addAngBtn.addEventListener("click", (e) => {
                        e.stopPropagation();
                        const oldLen = step.slots.length;
                        step.slots.push("", "", "");
                        this.focusedStepIdx = idx;
                        this.focusedTarget = { area: "main", index: oldLen };
                        this.gradeResult = null;
                        this.render();
                        this.syncHighlight();
                    });
                    eqRow.appendChild(addAngBtn);

                    if (count > 2) {
                        const remAngBtn = document.createElement("button");
                        remAngBtn.type = "button";
                        remAngBtn.className = "icon-btn danger";
                        remAngBtn.textContent = "－";
                        remAngBtn.addEventListener("click", (e) => {
                            e.stopPropagation();
                            step.slots.splice(-3, 3);
                            this.focusedTarget = { area: "main", index: 0 };
                            this.gradeResult = null;
                            this.render();
                            this.syncHighlight();
                        });
                        eqRow.appendChild(remAngBtn);
                    }
                }

                card.appendChild(eqRow);
            } else if (step.kind === "double_angle") {
                const detailBox = document.createElement("span");
                detailBox.className = "reason-detail-box";
                detailBox.append(makeTerm("弧", [0, 1], "reason"), "で円周角の定理より");
                bodyRow.appendChild(detailBox);

                const eqRow = document.createElement("div");
                eqRow.className = "builder-row";
                eqRow.append(makeTerm("∠", [0, 1, 2]), makeOp("= 2"), makeTerm("∠", [3, 4, 5]));
                card.appendChild(bodyRow);
                card.appendChild(eqRow);

            } else if (step.kind === "triangle_relation") {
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
                    this.render();
                });
                const symbol = step.relationType === "congruent" ? "≡" : "∽";
                bodyRow.append(condSel, makeOp("ので、"));
                const conclRow = document.createElement("div");
                conclRow.className = "builder-row";
                conclRow.append(makeTerm("△", [0, 1, 2]), makeOp(symbol), makeTerm("△", [3, 4, 5]));
                card.appendChild(bodyRow);
                card.appendChild(conclRow);
            }
            // 前のステップ番号の引用チェックボックス（宣言ブロック以外で、前に番号付きステップがあるとき）
            if (idx > 0 && step.kind !== "declaration") {
                const prevNumbered = [];
                for (let p = 1; p <= idx; p++) {
                    const c = circledMap.get(p);
                    if (c) prevNumbered.push({ rawIdx: p, circled: c });
                }
                if (prevNumbered.length > 0) {
                    const depDiv = document.createElement("div");
                    depDiv.className = "dep-checks";
                    depDiv.textContent = "根拠にする番号：";
                    for (const item of prevNumbered) {
                        const label = document.createElement("label");
                        label.className = "dep-chip";
                        const cb = document.createElement("input");
                        cb.type = "checkbox";
                        cb.checked = step.deps.includes(item.rawIdx);
                        cb.addEventListener("change", () => {
                            if (cb.checked) {
                                if (!step.deps.includes(item.rawIdx)) step.deps.push(item.rawIdx);
                            } else {
                                step.deps = step.deps.filter((d) => d !== item.rawIdx);
                            }
                            this.gradeResult = null;
                            this.render();
                            this.syncHighlight();
                        });
                        label.append(cb, toCircledNumber(item.circled));
                        depDiv.appendChild(label);
                    }
                    card.appendChild(depDiv);
                }
            }
            if (evalInfo) {
                const fb = document.createElement("div");
                fb.className = `grade-feedback ${evalInfo.ok ? "ok" : "ng"}`;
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
            this.syncHighlight();
        });
        this.container.appendChild(submitBtn);
        // 4. 総合判定メッセージ
        if (this.gradeResult) {
            const summary = document.createElement("div");
            summary.className = `grade-summary ${this.gradeResult.isAllCorrect ? "perfect" : "needs-fix"}`;
            summary.textContent = this.gradeResult.summary;
            this.container.appendChild(summary);
        }
        // 5. リアルタイム清書プレビュー（PDFの模範解答スタイル）
        const previewBox = document.createElement("div");
        previewBox.className = "live-proof-preview";
        previewBox.innerHTML = `<div class="live-proof-title"><span>📝 現在の証明（清書プレビュー）</span></div>`;
        const previewBody = document.createElement("div");
        previewBody.className = "live-proof-body";
        previewBody.textContent = this.generateLiveProofText();
        previewBox.appendChild(previewBody);
        this.container.appendChild(previewBox);

        // ★追加：保存しておいたスクロール位置を即座に復元（ブラウザの自動スクロール防止）
        window.scrollTo(savedScrollX, savedScrollY);
    }
}