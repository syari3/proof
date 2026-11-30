import {
  renderGeometry,
  findDynamicParameter
} from "./renderer.js";
import { runInference } from "./inference.js";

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

const SVG_NS = "http://www.w3.org/2000/svg";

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

    const path = document.createElementNS(SVG_NS, "path");

    path.setAttribute("d", pathData);
    path.setAttribute("fill", "none");
    path.setAttribute("stroke", "#60a5fa");
    path.setAttribute("stroke-width", "4");
    path.setAttribute("stroke-linecap", "round");
    path.setAttribute("opacity", "0.95");

    const mainAnim = document.createElementNS(
      SVG_NS,
      "animate"
    );

    mainAnim.setAttribute("attributeName", "stroke");
    mainAnim.setAttribute(
      "values",
      "#60a5fa;#818cf8;#a78bfa;#60a5fa"
    );
    mainAnim.setAttribute("dur", "3s");
    mainAnim.setAttribute("repeatCount", "indefinite");

    path.appendChild(mainAnim);

    const core = path.cloneNode();
    core.setAttribute("stroke", "#ddd6fe");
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
startInferenceButton.addEventListener("click", () => {
  if (!currentGeometry) return;

  try {
    if (fitConditionButton.style.display === "block") {
      // 条件を満たすPの位置を計算
      const t = findDynamicParameter(currentGeometry);

      // スライダーに反映
      pointSlider.value = Math.round(t * 1000);

      // 表示も更新
      pointValue.textContent = getParameter().toFixed(3);

      // 図形を再描画
      drawGeometry();
    }

  } catch (error) {
    console.error(error);
    alert(error.message);
  }

  const { points, facts, results } = runInference(
    currentGeometry,
    {
      P: getParameter()
    }
  );

  inferenceResults.replaceChildren();

  const heading = document.createElement("h2");
  heading.textContent = "推論結果";
  inferenceResults.appendChild(heading);

  // 抽出された事実
  const factHeading = document.createElement("h3");
  factHeading.textContent = "抽出された事実";
  inferenceResults.appendChild(factHeading);

  const factList = document.createElement("ul");

  for (const fact of facts) {
    const item = document.createElement("li");

    switch (fact.type) {
      case "collinear_point":
        item.textContent =
          `${fact.points.join(", ")} は一直線上`;
        break;

      case "perpendicular":
        item.textContent =
          `${fact.line1.join("")} ⊥ ${fact.line2.join("")}`;
        break;

      case "point_between":
        item.textContent =
          `${fact.point} は線分 ${fact.segment.join("")} 上`;
        break;

      case "angle_relation":
        item.textContent =
          `∠${fact.angles[0].join("")} = 2∠${fact.angles[1].join("")}`;
        break;

      default:
        item.textContent = fact.type;
    }

    factList.appendChild(item);
  }

  inferenceResults.appendChild(factList);

  // 推論結果
  const resultHeading = document.createElement("h3");
  resultHeading.textContent = "導出された結論";
  inferenceResults.appendChild(resultHeading);

  if (results.length === 0) {
    const message = document.createElement("p");
    message.textContent = "推論できる結論がありません。";
    inferenceResults.appendChild(message);
    return;
  }

  const resultList = document.createElement("ul");

  for (const result of results) {
    const button = document.createElement("button");

    button.type = "button";
    button.className = "inference-card";

    const conclusion = document.createElement("div");
    conclusion.className = "inference-card-conclusion";
    conclusion.textContent = result.conclusion;

    const reason = document.createElement("div");
    reason.className = "inference-card-reason";
    reason.textContent =
      `理由：${result.reason}（${result.rule}）`;

    button.appendChild(conclusion);
    button.appendChild(reason);
    resultList.appendChild(button);

    button.addEventListener("click", () => {
      activeHighlightSegments =
        result.highlightSegments ?? [];

      activeHighlightArcs =
        result.highlightArcs ?? [];

      // 円周角の定理①、または angle_relation のときに2色表示にする
      const isTwoColorAngle =
        result.type === "angle_relation" ||
        result.source === "inscribed_angle_theorem_1";

      const isHighlightSegments =
        result.source === "alternate_angles" ||
        result.source === "corresponding_angles" ||
        result.source === "isosceles_triangle_base_angles"

      activeHighlightAngles =
        result.type === "equal_angle" ||
        result.type === "angle_relation"
          ? (result.angles ?? []).map((points, index) => ({
              points,
              showTick: result.type !== "angle_relation",
              theme:
                isTwoColorAngle && index === 1
                  ? "secondary"
                  : "primary"
            }))
          : [];
      
      activeHighlightRightAngles =
        result.type === "right_angle"
          ? [{ points: result.angle }]
          : [];

      // 2色表示対象でない equal_angle のときだけ線分を消す
      if (result.type === "equal_angle" && !isTwoColorAngle && !isHighlightSegments) {
        activeHighlightSegments = [];
        activeHighlightArcs = [];
      }

      // 2色表示対象のときは線分にも色を割り振る（最初の2本が1つ目の角、後ろの2本が2つ目の角）
      if (isTwoColorAngle) {
        activeHighlightArcs = [];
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

        // 直径に対する円周角だけ線分も色分け
        if (result.rule === "直径に対する円周角") {
          activeHighlightSegments =
            result.highlightSegments ?? [];
        } else {
          activeHighlightSegments = [];
        }
      }

      activeHighlightParallelLines =
        result.type === "parallel"
          ? [{ lines: result.lines }]
          : [];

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
  }

  inferenceResults.appendChild(resultList);
});