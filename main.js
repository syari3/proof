import {
  renderGeometry,
  findDynamicParameter,
  calculatePoints
} from "./renderer.js";
import { runInference } from "./inference.js";
import { generateTargetDrivenProblem } from "./generator.js";
import { formatProofText } from "./proofFormatter.js";
import { ProofBuilderController } from "./proofBuilder.js";




const svg = document.getElementById("canvas");
const yearSelect = document.getElementById("yearSelect");

const dynamicPointControls = document.getElementById(
  "dynamicPointControls"
);
const pointSlider = document.getElementById("pointSlider");
const pointValue = document.getElementById("pointValue");

const fitConditionButton = document.getElementById(
  "fitConditionButton"
);

const startInferenceButton = document.getElementById(
  "startInferenceButton"
);

const inferenceResults = document.getElementById(
  "inferenceResults"
);

let currentGeometry = null;
let activeHighlightSegments = null;
let activeHighlightArcs = null;
let activeHighlightAngles = null;
let activeHighlightRightAngles = null;
let activeHighlightParallelLines = null;
let activeHighlightEqualSegments = null;

let manualMarks = []; // { id, type: "segment"|"angle"|"arc", points: [...], color }
let previewMark = null; // ★追加：ドラッグ中のリアルタイムプレビュー用
let markUndoStack = []; // ★追加：元に戻す用の履歴配列
let markRedoStack = []; // ★追加：やり直す用の履歴配列

// ★追加：図形のズーム・パン（viewBox）管理
const BASE_VIEWBOX = { x: 0, y: 0, w: 500, h: 400 };
let viewBoxState = { ...BASE_VIEWBOX };
let zoomResetBtn = null;

function applyViewBox() {
  const scale = BASE_VIEWBOX.w / viewBoxState.w;

  // ★ 100%（等倍）のときは必ず初期位置 (0, 0) の中央にピタッと戻す
  if (scale <= 1.001) {
    viewBoxState = { ...BASE_VIEWBOX };
  } else {
    // 拡大中のみ、図形が画面外へ行きすぎないよう移動範囲を制限
    const minX = -viewBoxState.w * 0.3;
    const maxX = BASE_VIEWBOX.w - viewBoxState.w * 0.7;
    const minY = -viewBoxState.h * 0.3;
    const maxY = BASE_VIEWBOX.h - viewBoxState.h * 0.7;
    viewBoxState.x = Math.max(minX, Math.min(maxX, viewBoxState.x));
    viewBoxState.y = Math.max(minY, Math.min(maxY, viewBoxState.y));
  }

  svg.setAttribute(
    "viewBox",
    `${viewBoxState.x.toFixed(2)} ${viewBoxState.y.toFixed(2)} ${viewBoxState.w.toFixed(2)} ${viewBoxState.h.toFixed(2)}`
  );

  if (zoomResetBtn) {
    const currentScale = BASE_VIEWBOX.w / viewBoxState.w;
    const isZoomed = currentScale > 1.01;
    zoomResetBtn.textContent = `${Math.round(currentScale * 100)}%`;
    zoomResetBtn.disabled = !isZoomed;
    zoomResetBtn.parentElement?.classList.toggle("is-zoomed", isZoomed);
  }
}

function zoomAt(factor, centerX = BASE_VIEWBOX.w / 2, centerY = BASE_VIEWBOX.h / 2) {
  const currentScale = BASE_VIEWBOX.w / viewBoxState.w;
  const nextScale = Math.max(1.0, Math.min(3.5, currentScale * factor));

  // ★ 100%に戻ったら位置も完全に初期状態へリセット
  if (nextScale <= 1.001) {
    resetZoom();
    return;
  }

  const nextW = BASE_VIEWBOX.w / nextScale;
  const nextH = BASE_VIEWBOX.h / nextScale;

  const ratioX = (centerX - viewBoxState.x) / viewBoxState.w;
  const ratioY = (centerY - viewBoxState.y) / viewBoxState.h;

  viewBoxState.x = centerX - ratioX * nextW;
  viewBoxState.y = centerY - ratioY * nextH;
  viewBoxState.w = nextW;
  viewBoxState.h = nextH;
  applyViewBox();
}



function panViewBox(dx, dy) {
  viewBoxState.x += dx;
  viewBoxState.y += dy;
  applyViewBox();
}

function resetZoom() {
  viewBoxState = { ...BASE_VIEWBOX };
  applyViewBox();
}

function setupZoomControls() {
  const wrapper = svg.parentElement;
  if (!wrapper || wrapper.querySelector(".zoom-controls")) return;

  const bar = document.createElement("div");
  bar.className = "zoom-controls";

  const outBtn = document.createElement("button");
  outBtn.type = "button";
  outBtn.className = "zoom-btn";
  outBtn.title = "縮小";
  outBtn.textContent = "－";
  outBtn.addEventListener("click", () => zoomAt(0.8));

  zoomResetBtn = document.createElement("button");
  zoomResetBtn.type = "button";
  zoomResetBtn.className = "zoom-btn reset-btn";
  zoomResetBtn.title = "元のサイズに戻す";
  zoomResetBtn.textContent = "100%";
  zoomResetBtn.disabled = true;
  zoomResetBtn.addEventListener("click", resetZoom);

  const inBtn = document.createElement("button");
  inBtn.type = "button";
  inBtn.className = "zoom-btn";
  inBtn.title = "拡大";
  inBtn.textContent = "＋";
  inBtn.addEventListener("click", () => zoomAt(1.25));

  bar.append(outBtn, zoomResetBtn, inBtn);
  wrapper.appendChild(bar);
  applyViewBox();
}
setupZoomControls();

// ★追加：スマホ用ヘッダーの折りたたみ制御
const appHeader = document.querySelector(".app-header");
let headerToggleBtn = null;

function setHeaderCollapsed(collapsed) {
  if (!appHeader) return;
  appHeader.classList.toggle("is-collapsed", collapsed);
  if (headerToggleBtn) {
    headerToggleBtn.textContent = collapsed ? "⚙️ 問題変更 ▼" : "⚙️ 閉じる ▲";
  }
}

function setupHeaderToggle() {
  if (!appHeader || appHeader.querySelector(".header-toggle-btn")) return;
  const titleGroup = appHeader.querySelector(".header-title-group") || appHeader;

  headerToggleBtn = document.createElement("button");
  headerToggleBtn.type = "button";
  headerToggleBtn.className = "header-toggle-btn";
  headerToggleBtn.textContent = "⚙️ 閉じる ▲";
  headerToggleBtn.addEventListener("click", () => {
    const isCurrentlyCollapsed = appHeader.classList.contains("is-collapsed");
    setHeaderCollapsed(!isCurrentlyCollapsed);
  });

  titleGroup.appendChild(headerToggleBtn);
}
setupHeaderToggle();



// 現在のSVGハイライト（青・緑）と調和しつつ見分けやすい、洗練されたマーカー風6色パレット
export const MARK_COLORS = [
  { id: "coral", label: "コーラル", hex: "#F43F5E" },
  { id: "orange", label: "オレンジ", hex: "#F97316" },
  { id: "mustard", label: "マスタード", hex: "#EAB308" },
  { id: "rose", label: "ローズ", hex: "#D946EF" },
  { id: "lavender", label: "ラベンダー", hex: "#8B5CF6" },
  { id: "slate", label: "スレート", hex: "#64748B" }
];


const SVG_NS = "http://www.w3.org/2000/svg";

// 現在のマーク状態を履歴に保存（変更直前に呼ぶ）
function pushMarkHistory() {
  markUndoStack.push(structuredClone(manualMarks));
  if (markUndoStack.length > 50) markUndoStack.shift(); // 最大50手まで保持
  markRedoStack = []; // 新しい操作をしたらRedo履歴はクリア
}

function undoManualMark() {
  if (markUndoStack.length === 0) return;
  markRedoStack.push(structuredClone(manualMarks));
  manualMarks = markUndoStack.pop();
  previewMark = null;
  drawGeometry();
  if (proofBuilder) proofBuilder.render();
}

function redoManualMark() {
  if (markRedoStack.length === 0) return;
  markUndoStack.push(structuredClone(manualMarks));
  manualMarks = markRedoStack.pop();
  previewMark = null;
  drawGeometry();
  if (proofBuilder) proofBuilder.render();
}


function renderManualMarks(points) {
  const existing = document.getElementById("manualMarksLayer");
  if (existing) existing.remove();
  const allMarks = [...manualMarks, ...(previewMark ? [{ ...previewMark, isPreview: true }] : [])];
  if (!allMarks.length || !currentGeometry) return;

  const group = document.createElementNS(SVG_NS, "g");
  group.setAttribute("id", "manualMarksLayer");
  group.setAttribute("pointer-events", "none");

  const parallelRefDirs = new Map();

  for (const mark of allMarks) {
    if (mark.type === "segment") {
      const [A, B] = mark.points;
      if (!points[A] || !points[B]) continue;
      const line = document.createElementNS(SVG_NS, "line");
      line.setAttribute("x1", points[A].x);
      line.setAttribute("y1", points[A].y);
      line.setAttribute("x2", points[B].x);
      line.setAttribute("y2", points[B].y);
      line.setAttribute("stroke", mark.color);
      line.setAttribute("stroke-width", mark.isPreview ? "6" : "5");
      line.setAttribute("stroke-linecap", "round");
      line.setAttribute("opacity", mark.isPreview ? "0.45" : "0.68");
      if (mark.isPreview) {
        line.setAttribute("stroke-dasharray", "6 4");
      }
      group.appendChild(line);
    } else if (mark.type === "angle") {
      // （既存の angle 描画処理そのまま）
      const [A, B, C] = mark.points;
      if (!points[A] || !points[B] || !points[C]) continue;
      const vertex = points[B];
      const radius = 24;
      const angleA = Math.atan2(points[A].y - vertex.y, points[A].x - vertex.x);
      const angleC = Math.atan2(points[C].y - vertex.y, points[C].x - vertex.x);
      let delta = angleC - angleA;
      while (delta <= -Math.PI) delta += 2 * Math.PI;
      while (delta > Math.PI) delta -= 2 * Math.PI;

      const start = { x: vertex.x + radius * Math.cos(angleA), y: vertex.y + radius * Math.sin(angleA) };
      const end = { x: vertex.x + radius * Math.cos(angleA + delta), y: vertex.y + radius * Math.sin(angleA + delta) };
      const sweep = delta >= 0 ? 1 : 0;

      const wedge = document.createElementNS(SVG_NS, "path");
      wedge.setAttribute("d", `M ${vertex.x} ${vertex.y} L ${start.x} ${start.y} A ${radius} ${radius} 0 0 ${sweep} ${end.x} ${end.y} Z`);
      wedge.setAttribute("fill", mark.color);
      wedge.setAttribute("fill-opacity", mark.isPreview ? "0.18" : "0.28");
      wedge.setAttribute("stroke", mark.color);
      wedge.setAttribute("stroke-width", "2");
      if (mark.isPreview) {
        wedge.setAttribute("stroke-dasharray", "4 3");
      }
      group.appendChild(wedge);

    } else if (mark.type === "arc") {
      // （既存の arc 描画処理そのまま）
      const [A, B] = mark.points;
      const circleData = currentGeometry?.circles?.circle_O;
      const center = circleData ? points[circleData.center] : null;
      if (!points[A] || !points[B] || !center || !circleData) continue;

      const r = circleData.radius;
      const a1 = Math.atan2(points[A].y - center.y, points[A].x - center.x);
      const a2 = Math.atan2(points[B].y - center.y, points[B].x - center.x);
      let delta = a2 - a1;
      while (delta <= -Math.PI) delta += 2 * Math.PI;
      while (delta > Math.PI) delta -= 2 * Math.PI;

      const sx = center.x + r * Math.cos(a1);
      const sy = center.y + r * Math.sin(a1);
      const ex = center.x + r * Math.cos(a1 + delta);
      const ey = center.y + r * Math.sin(a1 + delta);
      const sweep = delta >= 0 ? 1 : 0;

      const arcPath = document.createElementNS(SVG_NS, "path");
      arcPath.setAttribute("d", `M ${sx} ${sy} A ${r} ${r} 0 0 ${sweep} ${ex} ${ey}`);
      arcPath.setAttribute("fill", "none");
      arcPath.setAttribute("stroke", mark.color);
      arcPath.setAttribute("stroke-width", mark.isPreview ? "6" : "5");
      arcPath.setAttribute("stroke-linecap", "round");
      arcPath.setAttribute("opacity", mark.isPreview ? "0.45" : "0.75");
      if (mark.isPreview) {
        arcPath.setAttribute("stroke-dasharray", "6 4");
      }
      group.appendChild(arcPath);

    } else if (mark.type === "parallel1" || mark.type === "parallel2") {
      const [A, B] = mark.points;
      if (!points[A] || !points[B]) continue;

      const P = points[A];
      const Q = points[B];
      const dx = Q.x - P.x;
      const dy = Q.y - P.y;
      const len = Math.hypot(dx, dy);
      if (len <= 1e-8) continue;

      let ux = dx / len;
      let uy = dy / len;

      // ★同じ種類（> か >>）かつ同じ色のグループで基準方向を統一
      const groupKey = `${mark.type}:${mark.color}`;
      if (!parallelRefDirs.has(groupKey)) {
        // 1本目は「右向き（ux > 0）、真縦なら下向き（uy > 0）」をデフォルトの基準にすると見やすい
        if (ux < -1e-6 || (Math.abs(ux) <= 1e-6 && uy < 0)) {
          ux = -ux;
          uy = -uy;
        }
        parallelRefDirs.set(groupKey, { ux, uy });
      } else {
        // 2本目以降は1本目の基準方向と同じ向き（内積 >= 0）に揃える
        const ref = parallelRefDirs.get(groupKey);
        if (ux * ref.ux + uy * ref.uy < 0) {
          ux = -ux;
          uy = -uy;
        }
      }

      const nx = -uy;
      const ny = ux;

      const cx = (P.x + Q.x) / 2;
      const cy = (P.y + Q.y) / 2;
      const apexOffset = 5;
      const offsets = mark.type === "parallel2" ? [-5, 5] : [0];

      for (const off of offsets) {
        const ox = cx + ux * off;
        const oy = cy + uy * off;

        const tipX = ox + ux * apexOffset;
        const tipY = oy + uy * apexOffset;
        const baseX = ox - ux * apexOffset;
        const baseY = oy - uy * apexOffset;

        const upperX = baseX + nx * apexOffset;
        const upperY = baseY + ny * apexOffset;
        const lowerX = baseX - nx * apexOffset;
        const lowerY = baseY - ny * apexOffset;

        for (const [start, end] of [
          [[upperX, upperY], [tipX, tipY]],
          [[tipX, tipY], [lowerX, lowerY]]
        ]) {
          const line = document.createElementNS(SVG_NS, "line");
          line.setAttribute("x1", start[0]);
          line.setAttribute("y1", start[1]);
          line.setAttribute("x2", end[0]);
          line.setAttribute("y2", end[1]);
          line.setAttribute("stroke", mark.color);
          line.setAttribute("stroke-width", "3");
          line.setAttribute("stroke-linecap", "round");
          line.setAttribute("opacity", mark.isPreview ? "0.45" : "0.9");
          if (mark.isPreview) {
            line.setAttribute("stroke-dasharray", "3 2");
          }
          group.appendChild(line);
        }
      }
    }
  }

  svg.appendChild(group);
}


// SVGにハイライトを重ねる
function highlightSegments(
  segmentData,
  points,
  arcData = [],
  angleData = [],
  rightAngleData = [],
  parallelLinesData = [],
  equalSegmentData = []
) {
  const group = document.createElementNS(SVG_NS, "g");

  group.setAttribute("id", "inferenceHighlight");
  group.setAttribute("pointer-events", "none");

  // 線分ハイライト
  for (const data of segmentData ?? []) {
    const [A, B] = data.points;

    if (!points[A] || !points[B]) continue;

    // テーマに応じた色の設定（デフォルトは青〜紫、secondaryは緑〜水色）
    const isSecondary = data.theme === "secondary";
    const baseColor = isSecondary ? "#14b8a6" : "#60a5fa";
    const animValues = isSecondary
      ? "#14b8a6;#2dd4bf;#38bdf8;#14b8a6"
      : "#60a5fa;#818cf8;#a78bfa;#60a5fa";
    const coreColor = isSecondary ? "#ccfbf1" : "#ddd6fe";

    const line = document.createElementNS(SVG_NS, "line");

    line.setAttribute("x1", points[A].x);
    line.setAttribute("y1", points[A].y);
    line.setAttribute("x2", points[B].x);
    line.setAttribute("y2", points[B].y);
    line.setAttribute("stroke-linecap", "round");
    line.setAttribute("pointer-events", "none");
    line.setAttribute("stroke-width", "3");
    line.setAttribute("opacity", "0.95");

    const mainAnim = document.createElementNS(
      SVG_NS,
      "animate"
    );

    mainAnim.setAttribute("attributeName", "stroke");
    mainAnim.setAttribute("values", animValues);
    mainAnim.setAttribute("dur", "3s");
    mainAnim.setAttribute("repeatCount", "indefinite");

    line.setAttribute("stroke", baseColor);
    line.appendChild(mainAnim);

    const core = line.cloneNode();
    core.setAttribute("stroke", coreColor);
    core.setAttribute("stroke-width", "1");
    core.setAttribute("opacity", "0.1");

    const coreAnim = document.createElementNS(
      SVG_NS,
      "animate"
    );

    coreAnim.setAttribute("attributeName", "opacity");
    coreAnim.setAttribute(
      "values",
      "0.1;0.2;0.15;0.2;0.1"
    );
    coreAnim.setAttribute("dur", "2.2s");
    coreAnim.setAttribute("repeatCount", "indefinite");

    core.appendChild(coreAnim);

    group.appendChild(line);
    group.appendChild(core);
  }

  // 弧ハイライト
  for (const arc of arcData ?? []) {
    const [A, B] = arc.points;

    const circleData = currentGeometry?.circles?.[arc.circle];
    const center = circleData
      ? points[circleData.center]
      : null;

    if (!points[A] || !points[B] || !center || !circleData) {
      continue;
    }

    const radius = circleData.radius;

    const angleA = Math.atan2(
      points[A].y - center.y,
      points[A].x - center.x
    );

    const angleB = Math.atan2(
      points[B].y - center.y,
      points[B].x - center.x
    );

    let delta = angleB - angleA;

    while (delta <= -Math.PI) delta += 2 * Math.PI;
    while (delta > Math.PI) delta -= 2 * Math.PI;

    const endAngle = angleA + delta;

    const start = {
      x: center.x + radius * Math.cos(angleA),
      y: center.y + radius * Math.sin(angleA)
    };

    const end = {
      x: center.x + radius * Math.cos(endAngle),
      y: center.y + radius * Math.sin(endAngle)
    };

    const sweepFlag = delta >= 0 ? 1 : 0;

    const pathData =
      `M ${start.x} ${start.y} ` +
      `A ${radius} ${radius} 0 0 ${sweepFlag} ` +
      `${end.x} ${end.y}`;

    const isSecondary = arc.theme === "secondary";
    const baseColor = isSecondary ? "#14b8a6" : "#60a5fa";
    const animValues = isSecondary
      ? "#14b8a6;#2dd4bf;#38bdf8;#14b8a6"
      : "#60a5fa;#818cf8;#a78bfa;#60a5fa";
    const coreColor = isSecondary ? "#ccfbf1" : "#ddd6fe";

    const path = document.createElementNS(SVG_NS, "path");

    path.setAttribute("d", pathData);
    path.setAttribute("fill", "none");
    path.setAttribute("stroke", baseColor);
    path.setAttribute("stroke-width", "4");
    path.setAttribute("stroke-linecap", "round");
    path.setAttribute("opacity", "0.95");

    const mainAnim = document.createElementNS(
      SVG_NS,
      "animate"
    );

    mainAnim.setAttribute("attributeName", "stroke");
    mainAnim.setAttribute("values", animValues);
    mainAnim.setAttribute("dur", "3s");
    mainAnim.setAttribute("repeatCount", "indefinite");

    path.appendChild(mainAnim);

    const core = path.cloneNode();
    core.setAttribute("stroke", coreColor);
    core.setAttribute("stroke-width", "1.5");
    core.setAttribute("opacity", "0.2");

    const coreAnim = document.createElementNS(
      SVG_NS,
      "animate"
    );

    coreAnim.setAttribute("attributeName", "opacity");
    coreAnim.setAttribute(
      "values",
      "0.1;0.3;0.15;0.3;0.1"
    );
    coreAnim.setAttribute("dur", "2.2s");
    coreAnim.setAttribute("repeatCount", "indefinite");

    core.appendChild(coreAnim);

    group.appendChild(path);
    group.appendChild(core);
  }

  // 角ハイライト：塗りつぶした扇形
  for (const angleDataItem of angleData ?? []) {
    const [A, B, C] = angleDataItem.points;

    if (!points[A] || !points[B] || !points[C]) {
      continue;
    }

    const vertex = points[B];
    const radius = 20;

    const angleA = Math.atan2(
      points[A].y - vertex.y,
      points[A].x - vertex.x
    );

    const angleC = Math.atan2(
      points[C].y - vertex.y,
      points[C].x - vertex.x
    );

    // 角の小さい方を表示
    let delta = angleC - angleA;

    while (delta <= -Math.PI) delta += 2 * Math.PI;
    while (delta > Math.PI) delta -= 2 * Math.PI;

    const start = {
      x: vertex.x + radius * Math.cos(angleA),
      y: vertex.y + radius * Math.sin(angleA)
    };

    const endAngle = angleA + delta;

    const end = {
      x: vertex.x + radius * Math.cos(endAngle),
      y: vertex.y + radius * Math.sin(endAngle)
    };

    const sweep = delta >= 0 ? 1 : 0;

    const pathData =
      `M ${vertex.x} ${vertex.y} ` +
      `L ${start.x} ${start.y} ` +
      `A ${radius} ${radius} 0 0 ${sweep} ` +
      `${end.x} ${end.y} Z`;

    // テーマに応じた色の設定
    const isSecondary = angleDataItem.theme === "secondary";
    const baseColor = isSecondary ? "#14b8a6" : "#60a5fa";
    const animValues = isSecondary
      ? "#14b8a6;#2dd4bf;#38bdf8;#14b8a6"
      : "#60a5fa;#818cf8;#a78bfa;#60a5fa";

    const wedge = document.createElementNS(
      SVG_NS,
      "path"
    );

    wedge.setAttribute("d", pathData);
    wedge.setAttribute("fill", baseColor);
    wedge.setAttribute("fill-opacity", "0.35");
    wedge.setAttribute("stroke", baseColor);
    wedge.setAttribute("stroke-width", "2");
    wedge.setAttribute("opacity", "0.95");

    // 塗りの色をアニメーション
    const fillAnim = document.createElementNS(
      SVG_NS,
      "animate"
    );

    fillAnim.setAttribute("attributeName", "fill");
    fillAnim.setAttribute("values", animValues);
    fillAnim.setAttribute("dur", "3s");
    fillAnim.setAttribute("repeatCount", "indefinite");

    wedge.appendChild(fillAnim);

    // 枠線の色をアニメーション
    const strokeAnim = document.createElementNS(
      SVG_NS,
      "animate"
    );

    strokeAnim.setAttribute("attributeName", "stroke");
    strokeAnim.setAttribute("values", animValues);
    strokeAnim.setAttribute("dur", "3s");
    strokeAnim.setAttribute("repeatCount", "indefinite");

    wedge.appendChild(strokeAnim);

    group.appendChild(wedge);


    // 変更後
    // 角の弧の中央にマークを描画（showTickがfalseでない場合のみ）
    if (angleDataItem.showTick !== false) {
      const middleAngle = angleA + delta / 2;

      const tickInnerRadius = radius - 5;
      const tickOuterRadius = radius + 5;

      const tick = document.createElementNS(
        SVG_NS,
        "line"
      );

      tick.setAttribute(
        "x1",
        vertex.x + tickInnerRadius * Math.cos(middleAngle)
      );
      tick.setAttribute(
        "y1",
        vertex.y + tickInnerRadius * Math.sin(middleAngle)
      );
      tick.setAttribute(
        "x2",
        vertex.x + tickOuterRadius * Math.cos(middleAngle)
      );
      tick.setAttribute(
        "y2",
        vertex.y + tickOuterRadius * Math.sin(middleAngle)
      );

      tick.setAttribute("stroke", "blue");
      tick.setAttribute("stroke-width", "1.5");
      tick.setAttribute("stroke-linecap", "round");
      tick.setAttribute("pointer-events", "none");

      group.appendChild(tick);
    }
  }

  // 直角ハイライト：頂点から2辺に沿った正方形型マーク
  for (const rightAngle of rightAngleData ?? []) {
    const [A, B, C] = rightAngle.points;

    if (!points[A] || !points[B] || !points[C]) continue;

    const vertex = points[B];

    // 頂点から両方向への単位ベクトル
    const v1 = {
      x: points[A].x - vertex.x,
      y: points[A].y - vertex.y
    };

    const v2 = {
      x: points[C].x - vertex.x,
      y: points[C].y - vertex.y
    };

    const len1 = Math.hypot(v1.x, v1.y);
    const len2 = Math.hypot(v2.x, v2.y);

    if (len1 === 0 || len2 === 0) continue;

    v1.x /= len1;
    v1.y /= len1;
    v2.x /= len2;
    v2.y /= len2;

    // 直角マークの大きさ
    const size = 14;

    // 正方形の3つの頂点
    const p1 = {
      x: vertex.x + v1.x * size,
      y: vertex.y + v1.y * size
    };

    const p2 = {
      x: p1.x + v2.x * size,
      y: p1.y + v2.y * size
    };

    const p3 = {
      x: vertex.x + v2.x * size,
      y: vertex.y + v2.y * size
    };

    const path = document.createElementNS(SVG_NS, "path");

    path.setAttribute(
      "d",
      `M ${vertex.x} ${vertex.y}
      L ${p1.x} ${p1.y}
      L ${p2.x} ${p2.y}
      L ${p3.x} ${p3.y}
      Z`
    );

    path.setAttribute("fill", "#60a5fa");
    path.setAttribute("fill-opacity", "0.35");
    path.setAttribute("stroke", "#60a5fa");
    path.setAttribute("stroke-width", "2");
    path.setAttribute("stroke-linejoin", "round");

    // 色のアニメーション
    const anim = document.createElementNS(SVG_NS, "animate");

    anim.setAttribute("attributeName", "fill");
    anim.setAttribute(
      "values",
      "#60a5fa;#818cf8;#a78bfa;#60a5fa"
    );
    anim.setAttribute("dur", "3s");
    anim.setAttribute("repeatCount", "indefinite");

    path.appendChild(anim);
    group.appendChild(path);
  }

  // 平行記号：「>」を各直線の中央に描画
  for (const parallel of parallelLinesData ?? []) {
    const lines = parallel.lines ?? [];
    if (lines.length !== 2) continue;

    // 1本目の直線を基準方向とする
    const [A1, B1] = lines[0];
    if (!points[A1] || !points[B1]) continue;

    const P1 = points[A1];
    const Q1 = points[B1];

    let ux = Q1.x - P1.x;
    let uy = Q1.y - P1.y;

    const len1 = Math.hypot(ux, uy);
    if (len1 <= 1e-8) continue;

    ux /= len1;
    uy /= len1;

    const nx = -uy;
    const ny = ux;

    // 記号の全体幅
    const markLength = 10;

    // 記号の中央を直線の中央に合わせるための
    // 頂点のオフセット
    const apexOffset = markLength / 2;

    const lineCenters = [];

    for (const lineIds of lines) {
      const [A, B] = lineIds;
      if (!points[A] || !points[B]) continue;

      const P = points[A];
      const Q = points[B];

      let dx = Q.x - P.x;
      let dy = Q.y - P.y;

      const len = Math.hypot(dx, dy);
      if (len <= 1e-8) continue;

      dx /= len;
      dy /= len;

      // 1本目と方向をそろえる
      if (dx * ux + dy * uy < 0) {
        dx = -dx;
        dy = -dy;
      }

      lineCenters.push({
        x: (P.x + Q.x) / 2,
        y: (P.y + Q.y) / 2
      });
    }

    if (lineCenters.length !== 2) continue;

    for (const center of lineCenters) {
      // 「>」の頂点
      const tipX = center.x + ux * apexOffset;
      const tipY = center.y + uy * apexOffset;

      // 開いた側の2端点
      const baseX = center.x - ux * apexOffset;
      const baseY = center.y - uy * apexOffset;

      const upperX = baseX + nx * apexOffset;
      const upperY = baseY + ny * apexOffset;

      const lowerX = baseX - nx * apexOffset;
      const lowerY = baseY - ny * apexOffset;

      for (const [start, end] of [
        [[upperX, upperY], [tipX, tipY]],
        [[tipX, tipY], [lowerX, lowerY]]
      ]) {
        const mark = document.createElementNS(SVG_NS, "line");

        mark.setAttribute("x1", start[0]);
        mark.setAttribute("y1", start[1]);
        mark.setAttribute("x2", end[0]);
        mark.setAttribute("y2", end[1]);

        mark.setAttribute("stroke", "blue");
        mark.setAttribute("stroke-width", "3");
        mark.setAttribute("stroke-linecap", "round");
        mark.setAttribute("pointer-events", "none");

        group.appendChild(mark);
      }
    }
  }

  // 等長記号：各線分の中央に垂直な短い線を描画
  for (const equalSegments of equalSegmentData ?? []) {
    const segments = equalSegments.points ?? [];
    if (segments.length !== 2) continue;

    for (const [A, B] of segments) {
      if (!points[A] || !points[B]) continue;

      const P = points[A];
      const Q = points[B];

      const dx = Q.x - P.x;
      const dy = Q.y - P.y;

      const len = Math.hypot(dx, dy);
      if (len <= 1e-8) continue;

      // 線分に垂直な単位ベクトル
      const nx = -dy / len;
      const ny = dx / len;

      // 中点
      const cx = (P.x + Q.x) / 2;
      const cy = (P.y + Q.y) / 2;

      const markLength = 10;

      const mark = document.createElementNS(
        SVG_NS,
        "line"
      );

      mark.setAttribute(
        "x1",
        cx - nx * markLength / 2
      );
      mark.setAttribute(
        "y1",
        cy - ny * markLength / 2
      );
      mark.setAttribute(
        "x2",
        cx + nx * markLength / 2
      );
      mark.setAttribute(
        "y2",
        cy + ny * markLength / 2
      );

      mark.setAttribute("stroke", "blue");
      mark.setAttribute("stroke-width", "3");
      mark.setAttribute("stroke-linecap", "round");
      mark.setAttribute("pointer-events", "none");

      group.appendChild(mark);
    }
  }

  // 線分・弧ハイライトの端点を再描画
  const highlightedPointNames = new Set();

  // 線分の端点
  for (const data of segmentData ?? []) {
    for (const name of data.points) {
      highlightedPointNames.add(name);
    }
  }

  // 弧の端点
  for (const arc of arcData ?? []) {
    for (const name of arc.points) {
      highlightedPointNames.add(name);
    }
  }

  // 角の頂点
  for (const angleDataItem of angleData ?? []) {
    highlightedPointNames.add(angleDataItem.points[1]);
  }

  // 直角の頂点
  for (const rightAngleDataItem of rightAngleData ?? []) {
    highlightedPointNames.add(rightAngleDataItem.points[1])
  }

  // 点を最前面に再描画
  for (const name of highlightedPointNames) {
    const P = points[name];
    if (!P) continue;

    const circle = document.createElementNS(
      SVG_NS,
      "circle"
    );

    circle.setAttribute("cx", P.x);
    circle.setAttribute("cy", P.y);
    circle.setAttribute("r", "4");
    circle.setAttribute("fill", "blue");
    circle.setAttribute("stroke", "blue");

    group.appendChild(circle);
  }

  svg.appendChild(group);
}

// スライダーの値を0～1に変換
function getParameter() {
  return Number(pointSlider.value) / 1000;
}

// 描画
function drawGeometry() {
  if (!currentGeometry) return;

  const points = renderGeometry(currentGeometry, svg, {
    dynamicValues: {
      P: getParameter()
    }
  });
  renderManualMarks(points);

  // 選択中の推論結果を再描画
  if (
    activeHighlightSegments ||
    activeHighlightArcs ||
    activeHighlightAngles ||
    activeHighlightRightAngles ||
    activeHighlightParallelLines ||
    activeHighlightEqualSegments
  ) {
    highlightSegments(
      activeHighlightSegments ?? [],
      points,
      activeHighlightArcs ?? [],
      activeHighlightAngles ?? [],
      activeHighlightRightAngles ?? [],
      activeHighlightParallelLines ?? [],
      activeHighlightEqualSegments ?? []
    );
  }
}

// 年度の読み込み
async function loadGeometry(year) {
  try {
    const response = await fetch(`./geometry/${year}.json`);

    if (!response.ok) {
      throw new Error(
        `${year}年の問題データが見つかりません`
      );
    }

    const geometry = await response.json();

    activeHighlightSegments = null;
    activeHighlightArcs = null;
    activeHighlightAngles = null;
    activeHighlightRightAngles = null;
    activeHighlightParallelLines = null;
    activeHighlightEqualSegments = null;
    manualMarks = [];
    markUndoStack = [];
    markRedoStack = [];
    resetZoom();

    currentLocalSaveId = null;
    currentGeometry = geometry;

    // 動点Pが定義されているか確認
    const hasDynamicPoint =
      geometry.points?.P?.type === "dynamic_on_segment" ||
      geometry.points?.P?.type === "dynamic_on_arc";

    dynamicPointControls.style.display =
      hasDynamicPoint ? "block" : "none";

    // スライダーを初期位置に戻す
    pointSlider.value = 500;
    pointValue.textContent = "0.500";

    // 条件に合わせるボタンを表示するか
    fitConditionButton.style.display =
      hasDynamicPoint && geometry.condition
        ? "block"
        : "none";

    drawGeometry();
    updateProblemInfo(geometry);


  } catch (error) {
    console.error(error);

    svg.replaceChildren();
    currentGeometry = null;

    dynamicPointControls.style.display = "none";

    alert(`${year}年の図形を読み込めませんでした。`);
  }
}

// スライダー操作
pointSlider.addEventListener("input", () => {
  const t = getParameter();

  pointValue.textContent = t.toFixed(3);

  drawGeometry();
});

// 初期表示
loadGeometry(yearSelect.value);

// 年度変更時
yearSelect.addEventListener("change", () => {
  loadGeometry(yearSelect.value);
});

// 条件に合わせるボタン
fitConditionButton.addEventListener("click", () => {
  if (!currentGeometry) return;

  try {
    // 条件を満たすPの位置を計算
    const t = findDynamicParameter(currentGeometry);

    // スライダーに反映
    pointSlider.value = Math.round(t * 1000);

    // 表示も更新
    pointValue.textContent = getParameter().toFixed(3);

    // 図形を再描画
    drawGeometry();

  } catch (error) {
    console.error(error);
    alert(error.message);
  }
});

// 推論開始
// 推論開始ボタンのイベントリスナー（app.js 該当箇所の置き換え）
startInferenceButton.addEventListener("click", () => {
  if (!currentGeometry) return;

  // ★修正：早期 return せず、表示の切り替えだけ行って下の推論処理をそのまま実行する
  if (syncAutoTabUI) {
    syncAutoTabUI();
  }


  try {
    if (fitConditionButton.style.display === "block") {
      const t = findDynamicParameter(currentGeometry);
      pointSlider.value = Math.round(t * 1000);
      pointValue.textContent = getParameter().toFixed(3);
      drawGeometry();
    }
  } catch (error) {
    console.error(error);
    alert(error.message);
  }

  const { points, facts, results, proofSteps } = runInference(
    currentGeometry,
    { P: getParameter() }
  );

  inferenceResults.replaceChildren();

  const heading = document.createElement("h2");
  heading.textContent = "推論結果";
  inferenceResults.appendChild(heading);

  // --- 表示切り替えタブの作成 ---
  const tabContainer = document.createElement("div");
  tabContainer.style.display = "flex";
  tabContainer.style.gap = "8px";
  tabContainer.style.marginBottom = "12px";

  const proofTabBtn = document.createElement("button");
  proofTabBtn.type = "button";
  proofTabBtn.textContent = "証明の道筋（ゴールまで）";

  const allTabBtn = document.createElement("button");
  allTabBtn.type = "button";
  allTabBtn.textContent = `すべての推論結果 (${results.length}件)`;

  // 簡易ボタンスタイル（既存のCSSに合わせて調整可）
  const setTabStyle = (activeBtn, inactiveBtn) => {
    activeBtn.style.fontWeight = "bold";
    activeBtn.style.backgroundColor = "#3B82F6";
    activeBtn.style.color = "#ffffff";
    activeBtn.style.padding = "6px 12px";
    activeBtn.style.borderRadius = "6px";
    activeBtn.style.border = "none";
    activeBtn.style.cursor = "pointer";

    inactiveBtn.style.fontWeight = "normal";
    inactiveBtn.style.backgroundColor = "#e2e8f0";
    inactiveBtn.style.color = "#334155";
    inactiveBtn.style.padding = "6px 12px";
    inactiveBtn.style.borderRadius = "6px";
    inactiveBtn.style.border = "none";
    inactiveBtn.style.cursor = "pointer";
  };

  tabContainer.appendChild(proofTabBtn);
  tabContainer.appendChild(allTabBtn);
  inferenceResults.appendChild(tabContainer);

  // コンテンツ描画エリア
  const contentArea = document.createElement("div");
  inferenceResults.appendChild(contentArea);

  // カード1枚を生成する共通ヘルパー（ハイライト処理も共通化）
  const createResultCard = (result, stepPrefix = "") => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "inference-card";

    const conclusion = document.createElement("div");
    conclusion.className = "inference-card-conclusion";
    conclusion.textContent = `${stepPrefix}${result.conclusion}`;

    const reason = document.createElement("div");
    reason.className = "inference-card-reason";

    // 根拠となるステップ番号があれば表示（例: [①, ②より]）
    const depPrefix =
      result.depNumbers && result.depNumbers.length > 0
        ? `[${result.depNumbers.map((n) => `(${n})`).join("・")}より] `
        : "";

    reason.textContent = `理由：${depPrefix}${result.reason}（${result.rule}）`;

    button.appendChild(conclusion);
    button.appendChild(reason);

    // 既存のハイライトクリックイベントをバインド
    button.addEventListener("click", () => {
      activeHighlightSegments = result.highlightSegments ?? [];
      activeHighlightArcs = result.highlightArcs ?? [];

      const isTwoColorAngle =
        result.type === "angle_relation" ||
        result.source === "inscribed_angle_theorem_1" ||
        result.source === "equal_arc_inscribed_angle";

      const isHighlightSegments =
        result.source === "alternate_angles" ||
        result.source === "corresponding_angles" ||
        result.source === "isosceles_triangle_base_angles";

      activeHighlightAngles =
        result.type === "equal_angle" || result.type === "angle_relation"
          ? (result.angles ?? []).map((pts, index) => ({
            points: pts,
            showTick: result.type !== "angle_relation",
            theme: isTwoColorAngle && index === 1 ? "secondary" : "primary"
          }))
          : result.type === "triangle_angle_sum" || result.type === "angle_addition" || result.type === "straight_angle_sum"
            ? (result.highlightAngles ?? []).map((angle) => ({
              points: angle.points,
              showTick: false,
              theme: angle.theme ?? "primary"
            }))
            : result.type === "triangle_exterior_angle_sum"
              ? [
                { points: result.exteriorAngle, showTick: false, theme: "secondary" },
                ...result.remoteAngles.map((angle) => ({
                  points: angle,
                  showTick: false,
                  theme: "primary"
                }))
              ]
              : [];

      activeHighlightRightAngles =
        result.type === "right_angle" ? [{ points: result.angle }] : [];

      if (result.type === "equal_angle" && !isTwoColorAngle && !isHighlightSegments) {
        activeHighlightSegments = [];
        activeHighlightArcs = [];
      }

      if (isTwoColorAngle) {
        activeHighlightArcs =
          result.source === "equal_arc_inscribed_angle"
            ? (result.highlightArcs ?? [])
            : [];
        activeHighlightSegments = (result.highlightSegments ?? []).map(
          (seg, index) => ({
            ...seg,
            theme: index >= 2 ? "secondary" : "primary"
          })
        );
      }

      if (result.type === "right_angle") {
        activeHighlightArcs = [];
        activeHighlightAngles = [];
        activeHighlightSegments =
          result.rule === "直径に対する円周角"
            ? (result.highlightSegments ?? [])
            : [];
      }

      activeHighlightParallelLines =
        result.type === "parallel" ? [{ lines: result.lines }] : [];

      if (result.type === "parallel") {
        activeHighlightArcs = [];
        activeHighlightAngles = [];
        activeHighlightRightAngles = [];
      }

      activeHighlightEqualSegments =
        result.type === "equal_length"
          ? [{ points: result.segments ?? [] }]
          : [];

      drawGeometry();
    });

    return button;
  };

  // --- 「証明の道筋」描画関数 ---
  const renderProofView = () => {
    setTabStyle(proofTabBtn, allTabBtn);
    contentArea.replaceChildren();

    if (!currentGeometry.goal) {
      const msg = document.createElement("p");
      msg.textContent = "JSONファイルに goal が設定されていません。";
      contentArea.appendChild(msg);
      return;
    }

    if (!proofSteps || proofSteps.length === 0) {
      const msg = document.createElement("p");
      msg.textContent = "現在の推論ルールではゴールに到達できませんでした。「すべての推論結果」で途中経過を確認してください。";
      contentArea.appendChild(msg);
      return;
    }

    const list = document.createElement("ul");
    for (const step of proofSteps) {
      const card = createResultCard(step, `(${step.stepNumber}) `);
      list.appendChild(card);
    }
    contentArea.appendChild(list);

    // 模範解答の文章ボックスを追加
    const proofText = formatProofText(proofSteps, currentGeometry.goal, points);
    if (proofText) {
      const answerBox = document.createElement("div");
      answerBox.style.marginTop = "16px";
      answerBox.style.padding = "14px";
      answerBox.style.backgroundColor = "#ffffff";
      answerBox.style.border = "1px solid #cbd5e1";
      answerBox.style.borderRadius = "8px";
      answerBox.style.fontFamily = "serif";
      answerBox.style.lineHeight = "1.8";
      answerBox.style.whiteSpace = "pre-wrap";

      const answerTitle = document.createElement("div");
      answerTitle.style.fontWeight = "bold";
      answerTitle.style.fontFamily = "sans-serif";
      answerTitle.style.marginBottom = "8px";
      answerTitle.style.color = "#1e293b";
      answerTitle.textContent = "【模範解答（記述例）】";

      const answerBody = document.createElement("div");
      answerBody.textContent = proofText;

      answerBox.appendChild(answerTitle);
      answerBox.appendChild(answerBody);
      contentArea.appendChild(answerBox);
    }

  };


  // --- 「すべての推論結果」描画関数 ---
  const renderAllView = () => {
    setTabStyle(allTabBtn, proofTabBtn);
    contentArea.replaceChildren();

    if (results.length === 0) {
      const msg = document.createElement("p");
      msg.textContent = "推論できる結論がありません。";
      contentArea.appendChild(msg);
      return;
    }

    const list = document.createElement("ul");
    for (const result of results) {
      list.appendChild(createResultCard(result));
    }
    contentArea.appendChild(list);
  };

  proofTabBtn.addEventListener("click", renderProofView);
  allTabBtn.addEventListener("click", renderAllView);

  // 初期表示は「証明の道筋」（goalがない場合は全推論結果）
  if (currentGeometry.goal) {
    renderProofView();
  } else {
    renderAllView();
  }
});

const generateProblemButton = document.getElementById("generateProblemButton");
const problemInfo = document.getElementById("problemInfo");
const difficultySelect = document.getElementById("difficultySelect");

// geometry.points から初期条件（仮定）のリストを抽出する
function extractInitialConditions(geometry) {
  const conditions = [];
  if (!geometry?.points) return conditions;

  for (const [id, data] of Object.entries(geometry.points)) {
    switch (data.type) {
      case "equal_distance_on_circle":
        conditions.push(`${data.from}${id} = ${data.equal_to.join("")}`);
        break;
      case "equal_arc_on_circle":
        conditions.push(`弧${data.from}${id} = 弧${data.equal_to.join("")}`);
        break;
      case "equal_distance_on_segment":
        conditions.push(`${data.from}${id} = ${data.equal_to.join("")}`);
        break;
      case "equal_distance_on_line":
        conditions.push(`${id}${data.points[0]} = ${id}${data.points[1]}`);
        break;
      case "parallel_on_circle":
      case "parallel_line_intersection":
        conditions.push(`${data.through}${id} ∥ ${data.parallel_to.join("")}`);
        break;
      case "angle_bisector_on_circle":
        conditions.push(`∠${data.arms[0]}${data.vertex}${id} = ∠${id}${data.vertex}${data.arms[1]}`);
        break;
      case "opposite_on_circle":
        conditions.push(`${data.point}${id} は円の直径`);
        break;
      case "perpendicular_projection":
        conditions.push(`${data.point}${id} ⊥ ${data.line.join("")}`);
        break;
      case "equal_angle_on_circle":
        conditions.push(`∠${data.known_arm}${data.vertex}${id} = ∠${data.reference_angle.join("")}`);
        break;
    }
  }

  return conditions;
}

let isProblemCollapsed = false;

// 画面上の問題情報エリア（初期条件・動点条件・証明目標）を更新する
function updateProblemInfo(geometry, meta = null) {
  if (!problemInfo || !geometry) return;

  const initConds = extractInitialConditions(geometry);
  const initText = initConds.length > 0 ? initConds.join(" , ") : "なし";

  let dynText = "";
  if (geometry.condition) {
    const cond = geometry.condition;
    if (cond.type === "equal_angle") {
      dynText = `∠${cond.angle1.join("")} = ∠${cond.angle2.join("")}`;
    } else if (cond.type === "equal_length") {
      dynText = `${cond.length1.join("")} = ${cond.length2.join("")}`;
    } else if (cond.type === "parallel") {
      dynText = `${cond.line1.join("")} ∥ ${cond.line2.join("")}`;
    } else if (cond.type === "perpendicular") {
      dynText = `${cond.line1.join("")} ⊥ ${cond.line2.join("")}`;
    }
  }

  let goalText = "";
  if (geometry.goal) {
    const g = geometry.goal;
    if (g.type === "congruent_triangle") {
      goalText = `△${g.triangles[0].join("")} ≡ △${g.triangles[1].join("")}`;
    } else if (g.type === "similar_triangle") {
      goalText = `△${g.triangles[0].join("")} ∽ △${g.triangles[1].join("")}`;
    } else if (g.type === "equal_length") {
      goalText = `${g.segments[0].join("")} = ${g.segments[1].join("")}`;
    } else if (g.type === "equal_angle") {
      goalText = `∠${g.angles[0].join("")} = ∠${g.angles[1].join("")}`;
    }
  }

  problemInfo.style.display = "block";
  problemInfo.classList.toggle("is-collapsed", isProblemCollapsed);

  const summaryGoal = goalText ? `<strong>目標：</strong>${goalText}` : `<strong>問題条件</strong>`;

  problemInfo.innerHTML = `
    <div class="problem-info-header">
      <div class="problem-goal-line">${summaryGoal}${goalText ? " を証明しなさい" : ""}</div>
      <button type="button" class="problem-toggle-btn" id="toggleProblemInfoBtn">
        ${isProblemCollapsed ? "▼ 条件を見る" : "▲ 隠す"}
      </button>
    </div>
    <div class="problem-details" style="margin-top: 4px;">
      ${meta ? `<div><strong>【生成成功】</strong>（試行回数: ${meta.attempt}回 / ステップ数: ${meta.stepCount}）</div>` : ""}
      <div><strong>初期条件：</strong>${initText}</div>
      ${dynText ? `<div><strong>動点条件：</strong>${dynText}</div>` : ""}
    </div>
  `;

  const toggleBtn = document.getElementById("toggleProblemInfoBtn");
  if (toggleBtn) {
    toggleBtn.addEventListener("click", () => {
      isProblemCollapsed = !isProblemCollapsed;
      problemInfo.classList.toggle("is-collapsed", isProblemCollapsed);
      toggleBtn.textContent = isProblemCollapsed ? "▼ 条件を見る" : "▲ 隠す";
    });
  }

  // スマホ画面では問題がセットされたらヘッダーを自動で折りたたんで図形を見やすくする
  if (window.innerWidth <= 860) {
    setHeaderCollapsed(true);
  }

  if (proofBuilder) {
    proofBuilder.reset();
  }

  if (switchToSolveMode) {
    switchToSolveMode();
  }
}



if (generateProblemButton) {
  // ★変更：async () => にする
  generateProblemButton.addEventListener("click", async () => {
    if (switchToSolveMode) {
      switchToSolveMode();
    }
    const difficulty = difficultySelect ? difficultySelect.value : "normal";

    // ★追加：生成中はボタンを無効化し、画面に「生成中」を表示する
    const originalBtnText = generateProblemButton.textContent;
    generateProblemButton.disabled = true;
    generateProblemButton.textContent = "生成中...";

    if (problemInfo) {
      problemInfo.style.display = "block";
      problemInfo.innerHTML = `<div><strong>問題を自動生成しています...</strong>（準備中）</div>`;
    }

    try {
      // ★変更：await をつけて呼び出し、進捗をリアルタイムで表示する
      const generated = await generateTargetDrivenProblem(difficulty, (attempt, max) => {
        if (problemInfo) {
          problemInfo.innerHTML = `<div><strong>問題を自動生成しています...</strong>（試行回数: ${attempt} / ${max}回）</div>`;
        }
      });

      if (!generated) {
        alert("条件を満たす問題を生成できませんでした。もう一度お試しください。");
        return;
      }

      activeHighlightSegments = null;
      activeHighlightArcs = null;
      activeHighlightAngles = null;
      activeHighlightRightAngles = null;
      activeHighlightParallelLines = null;
      activeHighlightEqualSegments = null;
      manualMarks = [];
      markUndoStack = [];
      markRedoStack = [];
      resetZoom();

      currentLocalSaveId = null;
      currentGeometry = generated.geometry;

      dynamicPointControls.style.display = "block";
      fitConditionButton.style.display = "block";
      pointSlider.value = Math.round(generated.t * 1000);
      pointValue.textContent = getParameter().toFixed(3);

      drawGeometry();

      // 初期条件・動点条件・証明目標をまとめて表示
      updateProblemInfo(currentGeometry, {
        attempt: generated.attempt,
        stepCount: generated.stepCount,
        difficultyLabel: generated.difficultyLabel
      });

    } finally {
      // ★追加：成功しても失敗しても、最後にボタンを元に戻す
      generateProblemButton.disabled = false;
      generateProblemButton.textContent = originalBtnText;
    }
  });
}



// app.js の末尾を以下に置き換え
let latestPoints = null;
let proofBuilder = null;

const refreshLatestPoints = () => {
  if (!currentGeometry) return;
  latestPoints = renderGeometry(currentGeometry, svg, {
    dynamicValues: { P: getParameter() }
  });
};

let syncAutoTabUI = null;
let switchToSolveMode = null;

function setupSelfSolveMode() {
  const rightPane = document.querySelector(".right-pane");
  if (!rightPane) return;

  const modeBar = document.createElement("div");
  modeBar.className = "mode-switcher";

  const solveModeBtn = document.createElement("button");
  solveModeBtn.type = "button";
  solveModeBtn.className = "mode-tab active";
  solveModeBtn.textContent = "✏️ 自分で証明を解く";

  const autoModeBtn = document.createElement("button");
  autoModeBtn.type = "button";
  autoModeBtn.className = "mode-tab";
  autoModeBtn.textContent = "🤖 推論エンジン（模範解答）";

  modeBar.append(solveModeBtn, autoModeBtn);

  const builderContainer = document.createElement("div");
  builderContainer.id = "proofBuilderContainer";

  // ★修正：h2.after ではなく、inferenceResults の「直前（外側）」に入れる！
  inferenceResults.before(modeBar, builderContainer);

  proofBuilder = new ProofBuilderController({
    container: builderContainer,
    svgElement: svg,
    markColors: MARK_COLORS,
    getManualMarks: () => manualMarks,
    canUndoMark: () => markUndoStack.length > 0,
    canRedoMark: () => markRedoStack.length > 0,
    onUndoMark: undoManualMark,
    onRedoMark: redoManualMark,
    onPreviewMark: (mark) => {
      previewMark = mark;
      drawGeometry();
    },
    onAddManualMark: (mark) => {
      previewMark = null;
      pushMarkHistory(); // ★追加直前に履歴を保存

      const getMarkKey = (m) => {
        if (m.type === "segment" || m.type === "arc") {
          return `${m.type}:${[m.points[0], m.points[1]].sort().join("-")}`;
        }
        // parallel1 と parallel2 は同じ「平行記号グループ」として上書きする
        if (m.type === "parallel1" || m.type === "parallel2") {
          return `parallel:${[m.points[0], m.points[1]].sort().join("-")}`;
        }
        if (m.type === "angle") {
          const [A, V, B] = m.points;
          return `angle:${V}:${[A, B].sort().join("-")}`;
        }
        return `${m.type}:${m.points.join("-")}`;
      };


      const newKey = getMarkKey(mark);
      manualMarks = manualMarks.filter((existing) => getMarkKey(existing) !== newKey);
      manualMarks.push({ id: Date.now() + Math.random(), ...mark });
      drawGeometry();
    },
    onEraseMarkById: (markId) => {
      const idx = manualMarks.findIndex((m) => m.id === markId);
      if (idx !== -1) {
        pushMarkHistory(); // ★消去直前に履歴を保存
        manualMarks.splice(idx, 1);
        drawGeometry();
        return true;
      }
      return false;
    },
    onEraseNearPoint: (pointId) => {
      for (let i = manualMarks.length - 1; i >= 0; i--) {
        if (manualMarks[i].points.includes(pointId)) {
          pushMarkHistory(); // ★消去直前に履歴を保存
          manualMarks.splice(i, 1);
          drawGeometry();
          return true;
        }
      }
      return false;
    },
    onClearManualMarks: () => {
      if (manualMarks.length === 0) return;
      pushMarkHistory(); // ★全消去直前に履歴を保存（間違えて全消去しても戻せる！）
      previewMark = null;
      manualMarks = [];
      drawGeometry();
    },
    getZoomScale: () => BASE_VIEWBOX.w / viewBoxState.w,
    onPinchZoom: (factor, cx, cy) => zoomAt(factor, cx, cy),
    onPanViewBox: (dx, dy) => panViewBox(dx, dy),

    getState: () => {
      return {
        geometry: currentGeometry,
        points: currentGeometry ? calculatePoints(currentGeometry, { P: getParameter() }) : null,
        parameter: getParameter()
      };
    },
    onHighlightChange: (hl) => {
      if (!hl) {
        activeHighlightSegments = null;
        activeHighlightAngles = null;
        activeHighlightArcs = null;
        activeHighlightRightAngles = null;
      } else {
        activeHighlightSegments = hl.segments ?? [];
        activeHighlightAngles = hl.angles ?? [];
        activeHighlightArcs = hl.arcs ?? [];
        activeHighlightRightAngles = hl.rightAngles ?? [];
      }
      activeHighlightParallelLines = null;
      activeHighlightEqualSegments = null;
      drawGeometry();
    }
  });

  const switchToSolve = () => {
    solveModeBtn.classList.add("active");
    autoModeBtn.classList.remove("active");
    builderContainer.style.display = "block";
    inferenceResults.style.display = "none";
    proofBuilder.render();
  };
  switchToSolveMode = switchToSolve;

  // タブの見た目と表示エリアだけを「推論モード」にする関数
  syncAutoTabUI = () => {
    autoModeBtn.classList.add("active");
    solveModeBtn.classList.remove("active");
    builderContainer.style.display = "none";
    inferenceResults.style.display = "block";
  };

  const switchToAuto = () => {
    syncAutoTabUI();
    startInferenceButton.click();
  };

  solveModeBtn.addEventListener("click", switchToSolve);
  autoModeBtn.addEventListener("click", switchToAuto);

  // 最初は「自分で解くモード」を表示し、推論結果エリアは隠す
  switchToSolve();
}

setupSelfSolveMode();


// ========================================
// 問題の保存・復元（JSONファイル ＆ localStorage）
// ========================================
const LOCAL_STORAGE_KEY = "proof_maker_saved_problems_v1";
let currentLocalSaveId = null; // ★追加：現在読み込んでいる（または保存した）ブラウザ保存データのID

// 現在の問題・動点位置・図形メモ・証明ステップを1つのデータにまとめる
function createProblemSnapshot(title = "", memo = "") {
  return {
    version: 2,
    geometry: structuredClone(currentGeometry),
    savedMeta: {
      title: title.trim() || "無題の問題",
      memo: memo.trim(),
      savedAt: new Date().toISOString(),
      parameter: getParameter(),
      manualMarks: structuredClone(manualMarks),
      builderState: proofBuilder ? proofBuilder.exportState() : null
    }
  };
}

// スナップショット（JSONファイル・localStorage共通）を画面に復元する
function restoreProblemSnapshot(rawData, localId = null) {
  // 旧形式（geometry直下）と新形式（{ geometry, savedMeta }）の両方に対応
  const geometry = rawData.geometry ? structuredClone(rawData.geometry) : structuredClone(rawData);
  const meta = rawData.savedMeta ?? {};

  if (!geometry || typeof geometry !== "object" || !geometry.points || !geometry.circles || !geometry.segments) {
    throw new Error("問題データの形式が正しくありません。");
  }

  delete geometry.savedMeta;
  currentLocalSaveId = localId; // ★ブラウザ保存から読み込んだ場合はIDを保持（JSON読込ならnull）

  activeHighlightSegments = null;
  activeHighlightArcs = null;
  activeHighlightAngles = null;
  activeHighlightRightAngles = null;
  activeHighlightParallelLines = null;
  activeHighlightEqualSegments = null;
  markUndoStack = [];
  markRedoStack = [];
  previewMark = null;
  resetZoom();

  // 図形メモの復元
  manualMarks = Array.isArray(meta.manualMarks) ? structuredClone(meta.manualMarks) : [];
  currentGeometry = geometry;

  // 動点Pの復元
  const hasDynamicPoint =
    geometry.points?.P?.type === "dynamic_on_segment" ||
    geometry.points?.P?.type === "dynamic_on_arc";

  dynamicPointControls.style.display = hasDynamicPoint ? "block" : "none";
  fitConditionButton.style.display = hasDynamicPoint && geometry.condition ? "block" : "none";

  if (hasDynamicPoint) {
    let initialT = typeof meta.parameter === "number" ? meta.parameter : 0.5;
    if (typeof meta.parameter !== "number" && geometry.condition) {
      try {
        initialT = findDynamicParameter(geometry);
      } catch {
        initialT = 0.5;
      }
    }
    pointSlider.value = Math.round(initialT * 1000);
    pointValue.textContent = getParameter().toFixed(3);
  }

  drawGeometry();
  updateProblemInfo(currentGeometry);

  // 保存されていたタイトル・メモがあれば問題文エリアの上部に表示
  if (problemInfo && (meta.title || meta.memo)) {
    const noteDiv = document.createElement("div");
    noteDiv.className = "saved-note-banner";
    const safeTitle = meta.title ? `📌 ${meta.title}` : "";
    const safeMemo = meta.memo ? `（${meta.memo}）` : "";
    noteDiv.textContent = `${safeTitle} ${safeMemo}`.trim();
    problemInfo.prepend(noteDiv);
  }

  // 組み立て途中の証明ステップを復元
  if (proofBuilder && meta.builderState) {
    proofBuilder.importState(meta.builderState);
  }
}

// localStorage 読み書きヘルパー
function getLocalSaves() {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function setLocalSaves(list) {
  localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(list));
}

// タイトル・メモ入力ダイアログを表示して保存先（JSON or localStorage）を実行
function openSaveDialog(targetMode) {
  if (!currentGeometry) {
    alert("保存できる問題データがありません。");
    return;
  }

  const list = targetMode === "local" ? getLocalSaves() : [];
  const existingItem =
    targetMode === "local" && currentLocalSaveId
      ? list.find((item) => item.id === currentLocalSaveId)
      : null;

  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";

  const dialog = document.createElement("div");
  dialog.className = "modal-box";

  const modeLabel = targetMode === "json" ? "📁 デバイスにJSON保存" : "ブラウザ（localStorage）に保存";
  const defaultTitle = existingItem?.data?.savedMeta?.title ?? "";
  const defaultMemo = existingItem?.data?.savedMeta?.memo ?? "";

  dialog.innerHTML = `
    <h3 class="modal-title">${modeLabel}</h3>
    <p class="modal-desc">現在の図形・図形メモ・組み立て途中の証明ステップをまとめて保存します。</p>
    ${existingItem
      ? `
      <div class="save-mode-radios" style="display:flex; gap:12px; background:#F0F9FF; padding:8px 10px; border-radius:8px; border:1px solid #BAE6FD; font-size:0.84rem; font-weight:600; color:#0369A1;">
        <label style="display:flex; align-items:center; gap:4px; cursor:pointer;">
          <input type="radio" name="localSaveAction" value="overwrite" checked> 上書き保存
        </label>
        <label style="display:flex; align-items:center; gap:4px; cursor:pointer;">
          <input type="radio" name="localSaveAction" value="new"> 新規として別名保存
        </label>
      </div>
    `
      : ""
    }
    <label class="modal-label">タイトル（任意）</label>
    <input type="text" class="modal-input" id="saveTitleInput" placeholder="例：相似の応用問題・練習1">
    <label class="modal-label">メモ（任意）</label>
    <textarea class="modal-textarea" id="saveMemoInput" rows="2" placeholder="例：補助線を使わずに円周角で解く"></textarea>
    <div class="modal-actions">
      <button type="button" class="btn-secondary" id="cancelSaveBtn">キャンセル</button>
      <button type="button" class="btn-primary" id="confirmSaveBtn">保存する</button>
    </div>
  `;

  overlay.appendChild(dialog);
  document.body.appendChild(overlay);

  const titleInput = dialog.querySelector("#saveTitleInput");
  const memoInput = dialog.querySelector("#saveMemoInput");
  titleInput.value = defaultTitle;
  memoInput.value = defaultMemo;
  titleInput.focus();

  const close = () => overlay.remove();
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) close();
  });
  dialog.querySelector("#cancelSaveBtn").addEventListener("click", close);

  dialog.querySelector("#confirmSaveBtn").addEventListener("click", () => {
    const title = titleInput.value;
    const memo = memoInput.value;
    const snapshot = createProblemSnapshot(title, memo);

    if (targetMode === "json") {
      const jsonStr = JSON.stringify(snapshot, null, 2);
      const blob = new Blob([jsonStr], { type: "application/json" });
      const url = URL.createObjectURL(blob);

      const safeFileTitle = (title.trim() || "proof_problem").replace(/[\\/:*?"<>|]/g, "_");
      const now = new Date();
      const pad = (n) => String(n).padStart(2, "0");
      const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}`;

      const a = document.createElement("a");
      a.href = url;
      a.download = `${safeFileTitle}_${stamp}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      close();
    } else {
      try {
        const currentList = getLocalSaves();
        const saveAction = dialog.querySelector('input[name="localSaveAction"]:checked')?.value ?? "new";

        if (saveAction === "overwrite" && existingItem) {
          const idx = currentList.findIndex((item) => item.id === existingItem.id);
          if (idx !== -1) {
            currentList[idx].data = snapshot;
            // 上書きしたデータを一覧の一番上に移動
            const [updated] = currentList.splice(idx, 1);
            currentList.unshift(updated);
            setLocalSaves(currentList);
            close();
            alert("上書き保存しました！");
            return;
          }
        }

        const newId = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        currentList.unshift({
          id: newId,
          data: snapshot
        });
        setLocalSaves(currentList);
        currentLocalSaveId = newId; // ★新規保存後もそのまま続けて上書きできるようにIDを保持
        close();
        alert("ブラウザに新規保存しました！");
      } catch (err) {
        console.error(err);
        alert("ブラウザの保存容量上限に達したため保存できませんでした。");
      }
    }
  });
}

// localStorage 一覧モーダル（読み込み・上書き・削除・JSONエクスポート）
// localStorage 一覧モーダル（読み込み・上書き・削除・JSONエクスポート）
function openLocalStorageModal() {
  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";

  const dialog = document.createElement("div");
  dialog.className = "modal-box modal-box-wide";

  const renderList = () => {
    const list = getLocalSaves();
    dialog.innerHTML = `
      <div class="modal-header-row">
        <h3 class="modal-title">ブラウザ保存一覧（${list.length}件）</h3>
        <button type="button" class="icon-btn" id="closeListModalBtn">✕ 閉じる</button>
      </div>
      <div class="saved-list-container" id="savedListContainer"></div>
    `;

    dialog.querySelector("#closeListModalBtn").addEventListener("click", () => overlay.remove());
    const container = dialog.querySelector("#savedListContainer");

    if (list.length === 0) {
      container.innerHTML = `<p class="placeholder-text" style="padding: 16px 0;">保存されている問題はありません。</p>`;
      return;
    }

    list.forEach((item, index) => {
      const meta = item.data?.savedMeta ?? {};
      const dateStr = meta.savedAt
        ? new Date(meta.savedAt).toLocaleString("ja-JP", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
        : "";
      const stepCount = meta.builderState?.steps?.length ?? 0;
      const markCount = meta.manualMarks?.length ?? 0;
      const isCurrent = item.id === currentLocalSaveId;

      const card = document.createElement("div");
      card.className = "saved-item-card";
      if (isCurrent) {
        card.style.borderColor = "#0284C7";
        card.style.backgroundColor = "#F0F9FF";
      }

      card.innerHTML = `
        <div class="saved-item-main">
          <div class="saved-item-title">${meta.title || "無題の問題"} ${isCurrent ? '<span style="font-size:0.72rem; background:#0284C7; color:#fff; padding:1px 6px; border-radius:999px; margin-left:4px;">編集中</span>' : ""}</div>
          <div class="saved-item-meta">保存日時: ${dateStr} ／ 証明ステップ: ${stepCount}個 ／ 図形メモ: ${markCount}個</div>
          ${meta.memo ? `<div class="saved-item-memo">${meta.memo}</div>` : ""}
        </div>
        <div class="saved-item-actions">
          <button type="button" class="btn-primary load-item-btn">読込</button>
          <button type="button" class="btn-secondary overwrite-item-btn">上書き</button>
          <button type="button" class="btn-secondary export-item-btn">JSON化</button>
          <button type="button" class="icon-btn danger delete-item-btn">削除</button>
        </div>
      `;

      // 読込（item.id を渡して編集中IDとして記憶）
      card.querySelector(".load-item-btn").addEventListener("click", () => {
        try {
          restoreProblemSnapshot(item.data, item.id);
          overlay.remove();
        } catch (err) {
          alert(`読み込みに失敗しました：${err.message}`);
        }
      });

      // 現在の作業内容でこの項目を上書き保存
      card.querySelector(".overwrite-item-btn").addEventListener("click", () => {
        if (!currentGeometry) {
          alert("上書きする問題データがありません。");
          return;
        }
        const titleLabel = meta.title || "無題の問題";
        if (!confirm(`現在の作業内容で「${titleLabel}」を上書きしますか？`)) return;
        const snapshot = createProblemSnapshot(titleLabel, meta.memo || "");
        const current = getLocalSaves();
        const targetIdx = current.findIndex((x) => x.id === item.id);
        if (targetIdx !== -1) {
          current[targetIdx].data = snapshot;
          const [updated] = current.splice(targetIdx, 1);
          current.unshift(updated);
          setLocalSaves(current);
          currentLocalSaveId = item.id;
          renderList();
        }
      });

      // 個別JSONダウンロード
      card.querySelector(".export-item-btn").addEventListener("click", () => {
        const blob = new Blob([JSON.stringify(item.data, null, 2)], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const safeName = (meta.title || "proof_problem").replace(/[\\/:*?"<>|]/g, "_");
        const a = document.createElement("a");
        a.href = url;
        a.download = `${safeName}.json`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
      });

      // 削除
      card.querySelector(".delete-item-btn").addEventListener("click", () => {
        if (!confirm(`「${meta.title || "無題の問題"}」を削除しますか？`)) return;
        const current = getLocalSaves();
        current.splice(index, 1);
        setLocalSaves(current);
        if (currentLocalSaveId === item.id) {
          currentLocalSaveId = null;
        }
        renderList();
      });

      container.appendChild(card);
    });
  };

  overlay.appendChild(dialog);
  document.body.appendChild(overlay);
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) overlay.remove();
  });

  renderList();
}

function setupSaveLoadControls() {
  const headerControls = document.querySelector(".header-controls");
  if (!headerControls || headerControls.querySelector(".save-load-wrapper")) return;

  const wrapper = document.createElement("div");
  wrapper.className = "save-load-wrapper";

  // 1. ブラウザ（localStorage）保存グループ
  const localGroup = document.createElement("div");
  localGroup.className = "control-group json-io-group";

  const localSaveBtn = document.createElement("button");
  localSaveBtn.type = "button";
  localSaveBtn.className = "btn-secondary";
  localSaveBtn.textContent = "ブラウザ保存";
  localSaveBtn.addEventListener("click", () => openSaveDialog("local"));

  const localListBtn = document.createElement("button");
  localListBtn.type = "button";
  localListBtn.className = "btn-secondary";
  localListBtn.textContent = "保存一覧";
  localListBtn.addEventListener("click", openLocalStorageModal);

  localGroup.append(localSaveBtn, localListBtn);

  // 2. JSONファイル保存・読込グループ
  const jsonGroup = document.createElement("div");
  jsonGroup.className = "control-group json-io-group";

  const jsonSaveBtn = document.createElement("button");
  jsonSaveBtn.type = "button";
  jsonSaveBtn.className = "btn-secondary";
  jsonSaveBtn.textContent = "JSON保存";
  jsonSaveBtn.addEventListener("click", () => openSaveDialog("json"));

  const fileInput = document.createElement("input");
  fileInput.type = "file";
  fileInput.accept = ".json,application/json";
  fileInput.style.display = "none";

  const jsonLoadBtn = document.createElement("button");
  jsonLoadBtn.type = "button";
  jsonLoadBtn.className = "btn-secondary";
  jsonLoadBtn.textContent = "JSON読込";
  jsonLoadBtn.addEventListener("click", () => {
    fileInput.value = "";
    fileInput.click();
  });

  fileInput.addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      restoreProblemSnapshot(parsed);
    } catch (err) {
      console.error(err);
      alert(`JSONの読み込みに失敗しました：\n${err.message}`);
    }
  });

  jsonGroup.append(jsonSaveBtn, jsonLoadBtn, fileInput);
  wrapper.append(localGroup, jsonGroup);
  headerControls.appendChild(wrapper);
}
setupSaveLoadControls();
