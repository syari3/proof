import { calculatePoints } from "./renderer.js";

/**
 * 幾何推論エンジン
 * 対応：
 * ・線分の加法
 * ・構築定義による等長関係
 * ・条件指定による等長関係
 */

const EPSILON = 1e-8;

// 点が線分の内部または端点上にあるか判定
function isPointOnSegment(A, B, P) {
  const dx = B.x - A.x;
  const dy = B.y - A.y;

  const lengthSquared = dx * dx + dy * dy;

  if (lengthSquared <= EPSILON) {
    return false;
  }

  const t = (
    (P.x - A.x) * dx +
    (P.y - A.y) * dy
  ) / lengthSquared;

  return t >= -EPSILON && t <= 1 + EPSILON;
}

// 対象線分AB全体が、描画済み線分によって覆われているか判定
function isSegmentDrawn(AId, BId, geometry, points) {
  const A = points[AId];
  const B = points[BId];

  if (!A || !B) return false;

  const dx = B.x - A.x;
  const dy = B.y - A.y;
  const lengthSquared = dx * dx + dy * dy;

  if (lengthSquared <= EPSILON) return false;

  const intervals = [];

  for (const [SId, TId] of geometry.segments ?? []) {
    const S = points[SId];
    const T = points[TId];

    if (!S || !T) continue;

    // 描画線分の両端が対象直線AB上にあるか
    if (
      !isPointOnLine(A, B, S) ||
      !isPointOnLine(A, B, T)
    ) {
      continue;
    }

    // ABを基準としたパラメータに変換
    const t1 =
      ((S.x - A.x) * dx + (S.y - A.y) * dy) /
      lengthSquared;

    const t2 =
      ((T.x - A.x) * dx + (T.y - A.y) * dy) /
      lengthSquared;

    // 対象区間 [0, 1] と描画区間の重なり
    const start = Math.max(0, Math.min(t1, t2));
    const end = Math.min(1, Math.max(t1, t2));

    if (end < start - EPSILON) continue;

    intervals.push([start, end]);
  }

  if (intervals.length === 0) return false;

  // 区間を開始位置順にソート
  intervals.sort((a, b) => a[0] - b[0]);

  // 0から途切れずに1まで覆われているか
  let coveredUntil = 0;

  for (const [start, end] of intervals) {
    if (start > coveredUntil + EPSILON) {
      return false;
    }

    coveredUntil = Math.max(coveredUntil, end);

    if (coveredUntil >= 1 - EPSILON) {
      return true;
    }
  }

  return false;
}



// 線分名を正規化：CAとACを同じものにする
function normalizeSegment(segment) {
  return JSON.stringify([...segment].sort());
}

// 加法の式を正規化して重複判定用キーを作る
function normalizeSegmentAddition(equation) {
  const whole = normalizeSegment(equation.whole);

  const parts = equation.parts
    .map(normalizeSegment)
    .sort();

  return `${whole}=${parts.join("+")}`;
}

// 等長関係を正規化して重複判定用キーを作る
function normalizeEqualLength(segments) {
  return segments
    .map(normalizeSegment)
    .sort()
    .join("=");
}

// 直線を正規化：同一直線上で最も離れた2点を代表にする
function normalizeLine(segment, points) {
  const [AId, BId] = segment;
  const A = points[AId];
  const B = points[BId];

  if (!A || !B) {
    return normalizeSegment(segment);
  }

  // 基準となる直線上の全点を収集
  const candidates = Object.entries(points)
    .filter(([, P]) => isPointOnLine(A, B, P))
    .map(([id, P]) => ({ id, P }));

  // 最も離れた2点を探す
  let maxDistanceSquared = -1;
  let bestPair = segment;

  for (let i = 0; i < candidates.length; i++) {
    for (let j = i + 1; j < candidates.length; j++) {
      const P = candidates[i];
      const Q = candidates[j];

      const dx = Q.P.x - P.P.x;
      const dy = Q.P.y - P.P.y;
      const distanceSquared = dx * dx + dy * dy;

      if (distanceSquared > maxDistanceSquared + EPSILON) {
        maxDistanceSquared = distanceSquared;
        bestPair = [P.id, Q.id];
      }
    }
  }

  // 代表線分の端点順も統一
  return normalizeSegment(bestPair);
}

// 平行関係を正規化
// 同一直線上の部分線分を統一し、AB || CD と CD || AB も同一視
function normalizeParallel(lines, points) {
  return lines
    .map(line => normalizeLine(line, points))
    .sort()
    .join("=");
}

// 点が直線AB上にあるか判定する
function isPointOnLine(A, B, P) {
  const dx = B.x - A.x;
  const dy = B.y - A.y;
  const length = Math.hypot(dx, dy);

  if (length <= EPSILON) return false;

  const cross =
    dx * (P.y - A.y) -
    dy * (P.x - A.x);

  return Math.abs(cross) / length <= EPSILON;
}

// 基準線上の点を並べ、線分の加法を抽出
function extractSegmentAdditionFromLines(geometry, points) {
  const results = [];
  const seen = new Set();

  for (const [aId, bId] of geometry.segments ?? []) {
    const A = points[aId];
    const B = points[bId];

    if (!A || !B) continue;

    const dx = B.x - A.x;
    const dy = B.y - A.y;
    const lengthSquared = dx * dx + dy * dy;

    if (lengthSquared <= EPSILON) continue;

    // 基準線上の点を収集
    const candidates = Object.entries(points)
      .filter(([id, P]) => isPointOnLine(A, B, P))
      .map(([id, P]) => ({
        id,
        t: (
          (P.x - A.x) * dx +
          (P.y - A.y) * dy
        ) / lengthSquared
      }))
      .sort((p, q) => p.t - q.t);

    // 同一位置の点を整理
    const ordered = [];

    for (const candidate of candidates) {
      const previous = ordered.at(-1);

      if (
        previous &&
        Math.abs(candidate.t - previous.t) <= EPSILON
      ) {
        continue;
      }

      ordered.push(candidate);
    }

    // 任意の端点ペアについて、間にある点を分割点にする
    for (let i = 0; i < ordered.length; i++) {
      for (let j = i + 2; j < ordered.length; j++) {
        const start = ordered[i];
        const end = ordered[j];

        // 1つの中間点による分割
        for (let k = i + 1; k < j; k++) {
          const middle = ordered[k];

          const equation = {
            whole: [start.id, end.id],
            parts: [
              [start.id, middle.id],
              [middle.id, end.id]
            ]
          };

          const key = normalizeSegmentAddition(equation);

          if (seen.has(key)) continue;
          seen.add(key);

          results.push({
            type: "segment_addition",
            equation,
            conclusion:
              `${start.id}${end.id} = ` +
              `${start.id}${middle.id} + ` +
              `${middle.id}${end.id}`,
            reason:
              `${middle.id} は線分 ${start.id}${end.id} 上にある`,
            rule: "線分の加法",
            highlightSegments: [
              {
                points: [start.id, middle.id],
                color: "#3B82F6"
              },
              {
                points: [middle.id, end.id],
                color: "#14B8A8"
              }
            ]
          });
        }

        // 全中間点を使った連鎖
        const chain = ordered.slice(i, j + 1);

        if (chain.length < 3) continue;

        const equationAll = {
          whole: [start.id, end.id],
          parts: chain.slice(0, -1).map((p, index) => [
            p.id,
            chain[index + 1].id
          ])
        };

        const keyAll = normalizeSegmentAddition(equationAll);

        if (seen.has(keyAll)) continue;
        seen.add(keyAll);

        const highlightSegments = chain
          .slice(0, -1)
          .map((p, index) => ({
            points: [p.id, chain[index + 1].id],
            color: "#3B82F6"
          }));

        results.push({
          type: "segment_addition",
          equation: equationAll,
          conclusion:
            `${start.id}${end.id} = ` +
            equationAll.parts.map(([p, q]) => `${p}${q}`).join(" + "),
          reason:
            `${chain.slice(1, -1).map(p => p.id).join("、")} が ` +
            `線分 ${start.id}${end.id} 上にある`,
          rule: "線分の加法",
          highlightSegments
        });
      }
    }
  }

  return results;
}

// 図形から事実を抽出
function extractFacts(geometry, points) {
  const facts = [];

  for (const [name, data] of Object.entries(
    geometry.points ?? {}
  )) {

    // opposite_on_circleによる直径
    if (data.type === "opposite_on_circle") {
      const circleData = geometry.circles?.[data.circle];
      const O = circleData?.center;
      const P = data.point;

      if (
        circleData &&
        points[O] &&
        points[P] &&
        points[name]
      ) {
        facts.push({
          type: "diameter",
          circle: data.circle,
          segment: [P, name],
          center: O,
          source: data.type,
          point: name
        });
      }
    }

    // 角の二等分線による等角
    if (data.type === "angle_bisector_on_circle") {
      const [A, C] = data.arms;
      const B = data.vertex;

      if (points[A] && points[B] && points[C] && points[name]) {
        facts.push({
          type: "equal_angle",
          angles: [
            [A, B, name],
            [name, B, C]
          ],
          source: data.type,
          point: name
        });
      }
    }

    // Xを含む一般的な等角条件
    if (
      data.type === "equal_angle_special_on_circle" ||
      data.type === "equal_angle_special_on_line"
    ) {
      const replaceX = angle =>
        angle.map(p => p === "X" ? name : p);

      const angles = [
        replaceX(data.angle1),
        replaceX(data.angle2)
      ];

      if (
        angles.every(
          angle => angle.length === 3 && angle.every(p => points[p])
        )
      ) {
        facts.push({
          type: "equal_angle",
          angles,
          source: data.type,
          point: name
        });
      }
    }

    // 直線上に構成された等角
    if (data.type === "equal_angle_on_line") {
      const [P, Q] = data.arms;
      const reference = data.reference_angle;

      if (
        points[P] &&
        points[Q] &&
        points[name] &&
        reference.every(p => points[p])
      ) {
        facts.push({
          type: "equal_angle",
          angles: [
            [P, name, Q],
            reference
          ],
          source: data.type,
          point: name
        });
      }
    }

    // 円上に構成された等角
    if (data.type === "equal_angle_on_circle") {
      const reference = data.reference_angle;

      if (
        points[data.known_arm] &&
        points[name] &&
        points[data.vertex] &&
        reference.every(p => points[p])
      ) {
        facts.push({
          type: "equal_angle",
          angles: [
            [data.known_arm, data.vertex, name],
            reference
          ],
          source: data.type,
          point: name
        });
      }
    }

    // 垂線の足
    if (data.type === "perpendicular_projection") {
      const [A, B] = data.line;
      const P = points[name];

      if (!points[A] || !points[B] || !P) {
        continue;
      }

      facts.push({
        type: "collinear_point",
        points: [A, B, name],
        source: "perpendicular_projection"
      });

      facts.push({
        type: "perpendicular",
        line1: [data.point, name],
        line2: [A, B],
        source: "perpendicular_projection"
      });

      if (isPointOnSegment(points[A], points[B], P)) {
        facts.push({
          type: "point_between",
          point: name,
          segment: [A, B],
          source: "coordinate_check"
        });
      }
    }

    // 交点
    if (data.type === "intersection") {
      const [A, B] = data.line1;
      const [C, D] = data.line2;
      const P = points[name];

      if (
        !points[A] ||
        !points[B] ||
        !points[C] ||
        !points[D] ||
        !P
      ) {
        continue;
      }

      facts.push({
        type: "collinear_point",
        points: [A, B, name],
        source: "intersection"
      });

      facts.push({
        type: "collinear_point",
        points: [C, D, name],
        source: "intersection"
      });

      if (isPointOnSegment(points[A], points[B], P)) {
        facts.push({
          type: "point_between",
          point: name,
          segment: [A, B],
          source: "coordinate_check"
        });
      }

      if (isPointOnSegment(points[C], points[D], P)) {
        facts.push({
          type: "point_between",
          point: name,
          segment: [C, D],
          source: "coordinate_check"
        });
      }
    }

    // 円上で等距離に構築された点
    if (data.type === "equal_distance_on_circle") {
      const from = data.from;
      const equalTo = data.equal_to;

      if (
        points[name] &&
        points[from] &&
        Array.isArray(equalTo) &&
        equalTo.length === 2 &&
        points[equalTo[0]] &&
        points[equalTo[1]]
      ) {
        facts.push({
          type: "equal_length",
          segments: [
            [from, name],
            [...equalTo]
          ],
          source: data.type,
          point: name
        });
      }
    }

    // 弧の等しさを構築条件から抽出
    if (data.type === "equal_arc_on_circle") {
      const [A, B] = data.equal_to;
      const from = data.from;
      const circleId = data.circle;
      const circleData = geometry.circles?.[circleId];

      if (
        points[name] &&
        points[from] &&
        points[A] &&
        points[B] &&
        circleData &&
        points[circleData.center]
      ) {
        facts.push({
          type: "equal_arc",
          arcs: [
            {
              circle: circleId,
              points: [from, name]
            },
            {
              circle: circleId,
              points: [A, B]
            }
          ],
          source: "equal_arc_on_circle",
          point: name
        });
      }
    }

    // 直線上で等距離に構築された点
    if (data.type === "equal_distance_on_line") {
      const [P, Q] = data.points;

      if (
        points[name] &&
        points[P] &&
        points[Q]
      ) {
        facts.push({
          type: "equal_length",
          segments: [
            [name, P],
            [name, Q]
          ],
          source: "equal_distance_on_line",
          point: name
        });
      }
    }

    // 線分上で等距離に構築された点
    if (data.type === "equal_distance_on_segment") {
      const [A, C] = data.line;
      const [P, Q] = data.equal_to;
      const from = data.from;

      if (
        points[name] &&
        points[A] &&
        points[C] &&
        points[from] &&
        points[P] &&
        points[Q]
      ) {
        facts.push({
          type: "equal_length",
          segments: [
            [from, name],
            [P, Q]
          ],
          source: "equal_distance_on_segment",
          point: name
        });
      }
    }
  }

  // conditionによる等長関係
  const condition = geometry.condition;

  if (
    condition?.type === "equal_length" &&
    Array.isArray(condition.length1) &&
    Array.isArray(condition.length2) &&
    condition.length1.length === 2 &&
    condition.length2.length === 2 &&
    points[condition.length1[0]] &&
    points[condition.length1[1]] &&
    points[condition.length2[0]] &&
    points[condition.length2[1]]
  ) {
    facts.push({
      type: "equal_length",
      segments: [
        [...condition.length1],
        [...condition.length2]
      ],
      source: "condition",
      solve_for: condition.solve_for
    });
  }

  // conditionによる等角関係
  if (
    condition?.type === "equal_angle" &&
    Array.isArray(condition.angle1) &&
    Array.isArray(condition.angle2) &&
    condition.angle1.length === 3 &&
    condition.angle2.length === 3 &&
    [...condition.angle1, ...condition.angle2].every(p => points[p])
  ) {
    facts.push({
      type: "equal_angle",
      angles: [
        [...condition.angle1],
        [...condition.angle2]
      ],
      source: "condition",
      solve_for: condition.solve_for
    });
  }

  // parallel_on_circleによる平行関係
  for (const [name, data] of Object.entries(
    geometry.points ?? {}
  )) {
    if (data.type === "parallel_on_circle") {
      const [A, B] = data.parallel_to;
      const C = data.through;

      if (points[A] && points[B] && points[C] && points[name]) {
        facts.push({
          type: "parallel",
          lines: [
            [A, B],
            [C, name]
          ],
          source: data.type,
          point: name
        });
      }
    }

    // parallel_line_intersection
    if (data.type === "parallel_line_intersection") {
      const [A, B] = data.parallel_to;
      const P = data.through;
      const [C, D] = data.intersect_line;

      if (
        points[A] &&
        points[B] &&
        points[P] &&
        points[C] &&
        points[D] &&
        points[name]
      ) {
        facts.push({
          type: "parallel",
          lines: [
            [A, B],
            [P, name]
          ],
          source: data.type,
          point: name
        });
      }
    }
  }

  // conditionによる平行関係
  if (
    condition?.type === "parallel" &&
    Array.isArray(condition.line1) &&
    Array.isArray(condition.line2) &&
    [...condition.line1, ...condition.line2].every(
      p => points[p]
    )
  ) {
    facts.push({
      type: "parallel",
      lines: [
        [...condition.line1],
        [...condition.line2]
      ],
      source: "condition",
      solve_for: condition.solve_for
    });
  }

  return facts;
}


// 実質的に描画されている三角形をすべて抽出
function extractTriangles(geometry, points) {
  const pointIds = Object.keys(points);
  const triangles = [];

  for (let i = 0; i < pointIds.length; i++) {
    for (let j = i + 1; j < pointIds.length; j++) {
      for (let k = j + 1; k < pointIds.length; k++) {
        const AId = pointIds[i];
        const BId = pointIds[j];
        const CId = pointIds[k];

        const A = points[AId];
        const B = points[BId];
        const C = points[CId];

        // 3点が一直線上なら三角形ではない
        if (isPointOnLine(A, B, C)) continue;

        // 3辺すべてが実質的に描画されているか
        if (
          !isSegmentDrawn(AId, BId, geometry, points) ||
          !isSegmentDrawn(BId, CId, geometry, points) ||
          !isSegmentDrawn(CId, AId, geometry, points)
        ) {
          continue;
        }

        triangles.push([AId, BId, CId]);
      }
    }
  }

  return triangles;
}

// 二等辺三角形の底角を抽出
function extractIsoscelesBaseAngleFacts(
  triangles,
  facts,
  points
) {
  const results = [];
  const seen = new Set();

  // 既存の等長関係を収集
  const equalLengthFacts = facts.filter(
    fact =>
      fact.type === "equal_length" &&
      Array.isArray(fact.segments) &&
      fact.segments.length === 2
  );

  for (const triangle of triangles) {
    const [A, B, C] = triangle;

    // 三角形の3辺
    const sides = [
      [A, B],
      [B, C],
      [C, A]
    ];

    for (let i = 0; i < sides.length; i++) {
      for (let j = i + 1; j < sides.length; j++) {
        const side1 = sides[i];
        const side2 = sides[j];

        // この2辺が既存の等長関係にあるか
        const isEqual = equalLengthFacts.some(fact => {
          const [s1, s2] = fact.segments;

          return (
            (
              normalizeSegment(s1) === normalizeSegment(side1) &&
              normalizeSegment(s2) === normalizeSegment(side2)
            ) ||
            (
              normalizeSegment(s1) === normalizeSegment(side2) &&
              normalizeSegment(s2) === normalizeSegment(side1)
            )
          );
        });

        if (!isEqual) continue;

        // 等しい2辺の共通頂点を特定
        const commonVertex = side1.find(
          id => side2.includes(id)
        );

        if (!commonVertex) continue;

        // 共通頂点以外の2点が底辺の端点
        const baseVertices = triangle.filter(
          id => id !== commonVertex
        );

        if (baseVertices.length !== 2) continue;

        const [P, Q] = baseVertices;

        // 底角
        const angle1 = [commonVertex, P, Q];
        const angle2 = [P, Q, commonVertex];

        // 重複除去
        const key = normalizeEqualAnglePair(
          [angle1, angle2],
          points
        );

        if (seen.has(key)) continue;
        seen.add(key);

        results.push({
          type: "equal_angle",
          angles: [angle1, angle2],
          source: "isosceles_triangle_base_angles",
          triangle,
          equalSegments: [side1, side2],
          conclusion:
            `∠${angle1.join("")} = ∠${angle2.join("")}`,
          reason:
            `三角形${triangle.join("")}で` +
            `${side1.join("")} = ${side2.join("")} ` +
            `より、二等辺三角形の底角は等しい`,
          rule: "二等辺三角形の底角",
          highlightSegments: [
            { points: side1, theme: "primary" },
            { points: side2, theme: "primary" }
          ]
        });
      }
    }
  }

  return results;
}

// 円の半径による等長関係を抽出
function extractRadiusEqualityFacts(geometry, points, facts) {
  const newFacts = [];
  const seen = new Set();

  const circlePointTypes = new Set([
    "on_circle",
    "opposite_on_circle",
    "angle_bisector_on_circle",
    "equal_angle_special_on_circle",
    "equal_angle_on_circle",
    "equal_distance_on_circle",
    "equal_arc_on_circle",
    "parallel_on_circle",
    "line_circle_second_intersection"
  ]);

  // 明示された線分
  const segmentSet = new Set(
    (geometry.segments ?? []).map(segment =>
      normalizeSegment(segment)
    )
  );

  // 円ごとに、使用可能な半径を集める
  const radiiByCircle = new Map();

  const addRadius = (circleId, pointId) => {
    const O = geometry.circles?.[circleId]?.center;

    if (!O || !points[O] || !points[pointId]) return;

    if (!radiiByCircle.has(circleId)) {
      radiiByCircle.set(circleId, new Set());
    }

    radiiByCircle.get(circleId).add(pointId);
  };

  // ① 明示された半径を候補に追加
  for (const [circleId, circleData] of Object.entries(
    geometry.circles ?? {}
  )) {
    const O = circleData.center;

    if (!O || !points[O]) continue;

    for (const [pointId, data] of Object.entries(
      geometry.points ?? {}
    )) {
      if (
        circlePointTypes.has(data.type) &&
        data.circle === circleId &&
        points[pointId] &&
        segmentSet.has(normalizeSegment([O, pointId]))
      ) {
        addRadius(circleId, pointId);
      }

      // opposite_on_circle の元の点も確認
      if (
        data.type === "opposite_on_circle" &&
        data.circle === circleId &&
        data.point &&
        points[data.point] &&
        segmentSet.has(normalizeSegment([O, data.point]))
      ) {
        addRadius(circleId, data.point);
      }
    }
  }

  // ② 直径の端点は、線分が明示されていなくても半径として追加
  for (const fact of facts) {
    if (fact.type !== "diameter") continue;

    const O = fact.center;
    const [C, D] = fact.segment;

    if (
      !O ||
      !points[O] ||
      !points[C] ||
      !points[D]
    ) {
      continue;
    }

    addRadius(fact.circle, C);
    addRadius(fact.circle, D);
  }

  // ③ 同じ円の使用可能な半径をすべて比較
  for (const [circleId, radiusSet] of radiiByCircle) {
    const O = geometry.circles[circleId].center;
    const radiusPoints = [...radiusSet];

    for (let i = 0; i < radiusPoints.length; i++) {
      for (let j = i + 1; j < radiusPoints.length; j++) {
        const A = radiusPoints[i];
        const B = radiusPoints[j];

        const key = normalizeEqualLength([
          [O, A],
          [O, B]
        ]);

        if (seen.has(key)) continue;
        seen.add(key);

        newFacts.push({
          type: "equal_length",
          segments: [
            [O, A],
            [O, B]
          ],
          source: "radius_equality",
          circle: circleId
        });
      }
    }
  }

  return newFacts;
}

// 名前の翻訳
function convertCircle(text) {
  return text.replaceAll('circle_', '円');
}

// 直径の事実から推論結果を生成
function extractDiameterResults(facts) {
  const results = [];
  const seen = new Set();

  for (const fact of facts) {
    if (fact.type !== "diameter") continue;

    const segment = fact.segment;
    const key = JSON.stringify([
      fact.circle,
      normalizeSegment(segment)
    ]);

    if (seen.has(key)) continue;
    seen.add(key);

    results.push({
      type: "diameter",
      circle: fact.circle,
      segment,
      conclusion:
        `${segment.join("")} は ` +
        `${convertCircle(fact.circle)} の直径`,
      reason:
        `${fact.point} の構築定義より、` +
        `${segment.join("")} は直径`,
      rule: "直径の定義",
      highlightSegments: [
        {
          points: segment,
          color: "#3B82F6"
        }
      ]
    });
  }

  return results;
}

// 直径に対する円周角は90°を抽出
function extractDiameterRightAngleResults(geometry, points, facts) {
  const results = [];
  // 明示された線分を集合化
  const segmentSet = new Set(
    (geometry.segments ?? []).map(segment =>
      normalizeSegment(segment)
    )
  );
  const seen = new Set();

  const circlePointTypes = new Set([
    "on_circle",
    "opposite_on_circle",
    "angle_bisector_on_circle",
    "equal_angle_special_on_circle",
    "equal_angle_on_circle",
    "equal_distance_on_circle",
    "equal_arc_on_circle",
    "parallel_on_circle",
    "line_circle_second_intersection"
  ]);

  // 円周上の点を円ごとに収集
  const circlePoints = new Map();

  for (const [pointId, data] of Object.entries(
    geometry.points ?? {}
  )) {
    if (
      !circlePointTypes.has(data.type) ||
      !data.circle ||
      !points[pointId]
    ) {
      continue;
    }

    if (!circlePoints.has(data.circle)) {
      circlePoints.set(data.circle, new Set());
    }

    circlePoints.get(data.circle).add(pointId);

    // opposite_on_circle の元の点も追加
    if (
      data.type === "opposite_on_circle" &&
      data.point &&
      points[data.point]
    ) {
      circlePoints.get(data.circle).add(data.point);
    }
  }

  // 直径の事実を利用
  for (const fact of facts) {
    if (fact.type !== "diameter") continue;

    const [A, B] = fact.segment;
    const circleId = fact.circle;

    const ids = circlePoints.get(circleId);

    if (!ids || !points[A] || !points[B]) continue;

    // 直径の両端以外の円周上の点 C を探す
    for (const C of ids) {
      if (C === A || C === B || !points[C]) continue;

      // AB, AC, BC の3線分が明示されているか確認
      if (
        !segmentSet.has(normalizeSegment([A, B])) ||
        !segmentSet.has(normalizeSegment([A, C])) ||
        !segmentSet.has(normalizeSegment([B, C]))
      ) {
        continue;
      }

      const key = `${circleId}|${normalizeSegment([A, B])}|${C}`;

      if (seen.has(key)) continue;
      seen.add(key);

      results.push({
        type: "right_angle",
        angle: [A, C, B],
        conclusion: `∠${A}${C}${B} = 90°`,
        reason: `${A}${B} は直径なので、直径に対する円周角は90°`,
        rule: "直径に対する円周角",
        highlightSegments: [
          {
            points: [A, C],
            theme: "primary"
          },
          {
            points: [B, C],
            theme: "primary"
          },
          {
            points: [A, B],
            theme: "secondary"
          }
        ],
        highlightArcs: [],
        highlightAngles: [],
      });
    }
  }

  return results;
}

// 等長関係から推論結果を生成
function extractEqualLengthResults(facts) {
  const results = [];
  const seen = new Set();

  for (const fact of facts) {
    if (fact.type !== "equal_length") continue;

    const segments = fact.segments;

    if (!Array.isArray(segments) || segments.length !== 2) {
      continue;
    }

    const key = normalizeEqualLength(segments);

    if (seen.has(key)) continue;
    seen.add(key);

    const [segment1, segment2] = segments;

    let reason;

    if (fact.source === "equal_distance_on_circle") {
      reason =
        `${fact.point} の構築定義より、` +
        `${segment1.join("")} = ${segment2.join("")}`;
    } else if (fact.source === "condition") {
      reason =
        `設定条件より、${segment1.join("")} = ` +
        `${segment2.join("")}`;
    } else {
      reason = "等長関係の定義より";
    }

    results.push({
      type: "equal_length",
      segments,
      conclusion:
        `${segment1.join("")} = ${segment2.join("")}`,
      reason,
      rule: "等長関係",
      highlightSegments: [
        {
          points: segment1,
          color: "#3B82F6"
        },
        {
          points: segment2,
          color: "#14B8A8"
        }
      ]
    });
  }

  return results;
}

// ========================================
// 等角関係の完全正規化
// ========================================

// 半直線の同一性を座標から判定する許容誤差
const RAY_DIRECTION_EPSILON = 1e-7;

// 頂点から endpoint への半直線について、
// 同じ向きの半直線上にある点のうち、
// 最も頂点に近い点を代表点として返す
function normalizeRay(vertexId, endpointId, points) {
  const V = points[vertexId];
  const E = points[endpointId];

  if (!V || !E) {
    return endpointId;
  }

  const dx = E.x - V.x;
  const dy = E.y - V.y;
  const length = Math.hypot(dx, dy);

  // 頂点と同位置の点は半直線を定義できない
  if (length <= EPSILON) {
    return endpointId;
  }

  const ux = dx / length;
  const uy = dy / length;

  let representative = endpointId;
  let minDistance = length;

  // 全点から同じ向きの半直線上にある点を探す
  for (const [id, P] of Object.entries(points)) {
    if (!P) continue;

    const px = P.x - V.x;
    const py = P.y - V.y;
    const distance = Math.hypot(px, py);

    // 頂点自身、または頂点と同位置の点は除外
    if (distance <= EPSILON) continue;

    const vx = px / distance;
    const vy = py / distance;

    // 外積：方向が同一直線上にあるか
    const cross = ux * vy - uy * vx;

    // 内積：同じ向きか（反対方向を排除）
    const dot = ux * vx + uy * vy;

    if (
      Math.abs(cross) <= RAY_DIRECTION_EPSILON &&
      dot > 0
    ) {
      // 同一半直線上で最も近い点を代表にする
      if (
        distance < minDistance - EPSILON ||
        (
          Math.abs(distance - minDistance) <= EPSILON &&
          id < representative
        )
      ) {
        representative = id;
        minDistance = distance;
      }
    }
  }

  return representative;
}

// 角を正規化
// 同一頂点・同一半直線の組を同一の角として扱う
function normalizeAngle(angle, points) {
  const [A, V, B] = angle;

  const ray1 = normalizeRay(V, A, points);
  const ray2 = normalizeRay(V, B, points);

  // 角の両側は順不同
  return JSON.stringify([
    V,
    [ray1, ray2].sort()
  ]);
}

// 等角のペアを正規化
// ∠A = ∠B と ∠B = ∠A を同一視する
function normalizeEqualAnglePair(angles, points) {
  return angles
    .map(angle => normalizeAngle(angle, points))
    .sort()
    .join("=");
}

// ========================================
// JSONのsegmentsを根拠に対頂角を抽出
// ========================================

// 同一直線上にある、明示された線分を直線グループにまとめる
function extractVerticalAngleFacts(geometry, points) {
  const facts = [];
  const lineGroups = new Map();

  // segmentsに明示された線分だけを直線の根拠にする
  for (const segment of geometry.segments ?? []) {
    const [AId, BId] = segment;
    const A = points[AId];
    const B = points[BId];

    if (!A || !B) continue;

    if (
      Math.hypot(B.x - A.x, B.y - A.y) <= EPSILON
    ) {
      continue;
    }

    // normalizeLineを利用して同一直線を統合
    const lineKey = normalizeLine(segment, points);

    if (!lineGroups.has(lineKey)) {
      lineGroups.set(lineKey, {
        representative: JSON.parse(lineKey),
        sourceSegments: []
      });
    }

    lineGroups.get(lineKey).sourceSegments.push(segment);
  }

  // 各直線上の点を収集
  const lines = [];

  for (const [lineKey, group] of lineGroups) {
    const [AId, BId] = group.representative;
    const A = points[AId];
    const B = points[BId];

    if (!A || !B) continue;

    const dx = B.x - A.x;
    const dy = B.y - A.y;
    const lengthSquared = dx * dx + dy * dy;

    if (lengthSquared <= EPSILON) continue;

    const linePoints = Object.entries(points)
      .filter(([, P]) => isPointOnLine(A, B, P))
      .map(([id, P]) => ({
        id,
        t: (
          (P.x - A.x) * dx +
          (P.y - A.y) * dy
        ) / lengthSquared
      }))
      .sort((p, q) => p.t - q.t);

    lines.push({
      key: lineKey,
      points: linePoints.map(p => p.id),
      sourceSegments: group.sourceSegments
    });
  }

  // 直線上の点から、頂点Vに対する左右の半直線を取得
  function getOppositeRayPair(line, vertexId) {
    const V = points[vertexId];

    if (!V) return null;

    const candidates = line.points
      .filter(id => id !== vertexId && points[id])
      .map(id => {
        const P = points[id];

        return {
          id,
          dx: P.x - V.x,
          dy: P.y - V.y,
          distance: Math.hypot(P.x - V.x, P.y - V.y)
        };
      })
      .filter(p => p.distance > EPSILON);

    if (candidates.length < 2) return null;

    // 同一方向の点をまとめる
    const rays = [];

    for (const candidate of candidates) {
      const ux = candidate.dx / candidate.distance;
      const uy = candidate.dy / candidate.distance;

      const existing = rays.find(ray => {
        const cross = ux * ray.uy - uy * ray.ux;
        const dot = ux * ray.ux + uy * ray.uy;

        return (
          Math.abs(cross) <= RAY_DIRECTION_EPSILON &&
          dot > 0
        );
      });

      if (!existing) {
        rays.push({
          id: candidate.id,
          ux,
          uy,
          distance: candidate.distance
        });
      } else if (
        candidate.distance < existing.distance - EPSILON ||
        (
          Math.abs(candidate.distance - existing.distance) <= EPSILON &&
          candidate.id < existing.id
        )
      ) {
        existing.id = candidate.id;
        existing.distance = candidate.distance;
      }
    }

    // 反対方向の半直線が存在する組を探す
    for (let i = 0; i < rays.length; i++) {
      for (let j = i + 1; j < rays.length; j++) {
        const dot =
          rays[i].ux * rays[j].ux +
          rays[i].uy * rays[j].uy;

        if (dot < -1 + RAY_DIRECTION_EPSILON) {
          return [rays[i].id, rays[j].id];
        }
      }
    }

    return null;
  }

  // 直線同士が共有する頂点を調べる
  const seen = new Set();

  for (let i = 0; i < lines.length; i++) {
    for (let j = i + 1; j < lines.length; j++) {
      const line1 = lines[i];
      const line2 = lines[j];

      // 2直線の共通点候補
      const commonPoints = line1.points.filter(
        id => line2.points.includes(id)
      );

      for (const vertexId of commonPoints) {
        const pair1 = getOppositeRayPair(
          line1,
          vertexId
        );

        const pair2 = getOppositeRayPair(
          line2,
          vertexId
        );

        if (!pair1 || !pair2) continue;

        const [A, B] = pair1;
        const [C, D] = pair2;

        // 4方向から対頂角を2組抽出
        const anglePairs = [
          [
            [A, vertexId, C],
            [B, vertexId, D]
          ],
          [
            [A, vertexId, D],
            [B, vertexId, C]
          ]
        ];

        for (const angles of anglePairs) {
          const key = normalizeEqualAnglePair(
            angles,
            points
          );

          if (seen.has(key)) continue;
          seen.add(key);

          facts.push({
            type: "equal_angle",
            angles,
            source: "vertical_angles",
            point: vertexId
          });
        }
      }
    }
  }

  return facts;
}

// 円周角の定理①：同じ弧に対する円周角は等しい
// 円周上に明示された点・明示された線分のみを利用
function extractInscribedAngleTheorem1Facts(geometry, points) {
  const facts = [];

  const circlePointTypes = new Set([
    "on_circle",
    "opposite_on_circle",
    "angle_bisector_on_circle",
    "equal_angle_special_on_circle",
    "equal_angle_on_circle",
    "equal_distance_on_circle",
    "equal_arc_on_circle",
    "parallel_on_circle",
    "line_circle_second_intersection"
  ]);

  // 円周上にあると構築情報で明示された点を円ごとに集める
  const circlePoints = new Map();

  for (const [pointId, data] of Object.entries(
    geometry.points ?? {}
  )) {
    if (
      !circlePointTypes.has(data.type) ||
      !data.circle ||
      !points[pointId]
    ) {
      continue;
    }

    if (!circlePoints.has(data.circle)) {
      circlePoints.set(data.circle, new Set());
    }

    circlePoints.get(data.circle).add(pointId);

    // opposite_on_circle の data.point も円周上の点
    if (
      data.type === "opposite_on_circle" &&
      data.point &&
      points[data.point]
    ) {
      circlePoints.get(data.circle).add(data.point);
    }
  }

  // JSONに明示されている線分のみを使用
  const segmentSet = new Set(
    (geometry.segments ?? []).map(normalizeSegment)
  );

  const hasSegment = (A, B) =>
    segmentSet.has(normalizeSegment([A, B]));

  // 直線ABに対する点Pの符号付き位置
  const sideOfLine = (A, B, P) => {
    const cross =
      (B.x - A.x) * (P.y - A.y) -
      (B.y - A.y) * (P.x - A.x);

    return Math.abs(cross) <= EPSILON ? 0 : Math.sign(cross);
  };

  for (const [circleId, pointSet] of circlePoints) {
    const ids = [...pointSet];

    // 同じ円上の2点A,Bを弦として選ぶ
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        const A = ids[i];
        const B = ids[j];

        // C,D：弦AB以外の円周上の点
        const candidates = ids.filter(
          P => P !== A && P !== B
        );

        for (let k = 0; k < candidates.length; k++) {
          for (let l = k + 1; l < candidates.length; l++) {
            const C = candidates[k];
            const D = candidates[l];

            // 必要な4本の線分がすべて明示されているか
            if (
              !hasSegment(A, C) ||
              !hasSegment(B, C) ||
              !hasSegment(A, D) ||
              !hasSegment(B, D)
            ) {
              continue;
            }

            // C,D が弦ABに対して同じ側にあるか
            const sideC = sideOfLine(
              points[A], points[B], points[C]
            );

            const sideD = sideOfLine(
              points[A], points[B], points[D]
            );

            if (
              sideC === 0 ||
              sideD === 0 ||
              sideC !== sideD
            ) {
              continue;
            }

            facts.push({
              type: "equal_angle",
              angles: [
                [A, C, B],
                [A, D, B]
              ],
              source: "inscribed_angle_theorem_1",
              arc: [A, B],
              circle: circleId
            });
          }
        }
      }
    }
  }

  return facts;
}

// 円周角の定理②：同じ側にある中心角は円周角の2倍
// 円周上の点・必要な線分が構築情報で明示されている場合のみ推論
function extractInscribedAngleTheorem2Facts(geometry, points) {
  const facts = [];
  const circlePointTypes = new Set([
    "on_circle", "opposite_on_circle", "angle_bisector_on_circle",
    "equal_angle_special_on_circle", "equal_angle_on_circle",
    "equal_distance_on_circle", "equal_arc_on_circle",
    "parallel_on_circle", "line_circle_second_intersection"
  ]);

  const circlePoints = new Map();

  for (const [pointId, data] of Object.entries(geometry.points ?? {})) {
    if (!circlePointTypes.has(data.type) || !data.circle || !points[pointId]) continue;

    if (!circlePoints.has(data.circle)) {
      circlePoints.set(data.circle, new Set());
    }

    circlePoints.get(data.circle).add(pointId);

    if (data.type === "opposite_on_circle" && data.point && points[data.point]) {
      circlePoints.get(data.circle).add(data.point);
    }
  }

  // 変更後：明示された線分上に P, Q の両方が乗っていれば「線分PQが存在する」とみなす
  const hasSegment = (PId, QId) => {
    const P = points[PId];
    const Q = points[QId];
    if (!P || !Q) return false;

    return (geometry.segments ?? []).some(([s1Id, s2Id]) => {
      const S1 = points[s1Id];
      const S2 = points[s2Id];
      if (!S1 || !S2) return false;

      return (
        isPointOnLine(S1, S2, P) &&
        isPointOnLine(S1, S2, Q) &&
        isPointOnSegment(S1, S2, P) &&
        isPointOnSegment(S1, S2, Q)
      );
    });
  };


  const sideOfLine = (A, B, P) => {
    const cross = (B.x-A.x)*(P.y-A.y) - (B.y-A.y)*(P.x-A.x);
    return Math.abs(cross) <= EPSILON ? 0 : Math.sign(cross);
  };

  const seen = new Set();

  for (const [circleId, pointSet] of circlePoints) {
    const circleData = geometry.circles?.[circleId];
    const O = circleData?.center;

    if (!O || !points[O]) continue;

    const ids = [...pointSet];

    for (let i=0; i<ids.length; i++) {
      for (let j=i+1; j<ids.length; j++) {
        const A=ids[i], B=ids[j];

        if (!hasSegment(O,A) || !hasSegment(O,B)) continue;

        const sideO = sideOfLine(points[A], points[B], points[O]);
        if (!sideO) continue;

        for (const C of ids) {
          if (C===A || C===B || !hasSegment(A,C) || !hasSegment(B,C)) continue;

          const sideC = sideOfLine(points[A], points[B], points[C]);

          if (!sideC || sideC !== sideO) continue;

          const key = [circleId, ...[A,B].sort(), C].join("|");
          if (seen.has(key)) continue;

          seen.add(key);

          facts.push({
            type: "angle_relation",
            relation: "double_angle",
            angles: [[A,O,B],[A,C,B]],
            source: "inscribed_angle_theorem_2",
            circle: circleId,
            chord: [A,B]
          });
        }
      }
    }
  }

  return facts;
}

function extractAngleRelationResults(facts) {
  const results = [];
  const seen = new Set();

  for (const fact of facts) {
    if (
      fact.type !== "angle_relation" ||
      fact.relation !== "double_angle" ||
      fact.source !== "inscribed_angle_theorem_2" ||
      !fact.angles?.length
    ) continue;

    const key = `${fact.circle}|${fact.chord.slice().sort().join("")}|${fact.angles[1][1]}`;

    if (seen.has(key)) continue;
    seen.add(key);

    const [central, inscribed] = fact.angles;

    results.push({
      type: "angle_relation",
      angles: fact.angles,
      conclusion: `∠${central.join("")} = 2∠${inscribed.join("")}`,
      reason: `弦 ${fact.chord.join("")} に対する中心角と円周角の関係より`,
      rule: "円周角の定理②",
      highlightSegments: [
        { points: [central[0], central[1]], color: "#3B82F6" },
        { points: [central[2], central[1]], color: "#3B82F6" },
        { points: [inscribed[0], inscribed[1]], color: "#14B8A8" },
        { points: [inscribed[2], inscribed[1]], color: "#14B8A8" }
      ]
    });
  }

  return results;
}

// ========================================
// 平行線と横断線から錯角を抽出
// ========================================

function extractAlternateAngleFacts(
  geometry,
  points,
  facts
) {
  const results = [];
  const seen = new Set();

  const lineKey = line => normalizeLine(line, points);

  // 交点の定義から、2直線の組を照合する
  const intersectionDefs = Object.entries(
    geometry.points ?? {}
  ).filter(([, data]) => data.type === "intersection");

  for (const fact of facts) {
    if (
      fact.type !== "parallel" ||
      !Array.isArray(fact.lines) ||
      fact.lines.length !== 2
    ) {
      continue;
    }

    const [line1, line2] = fact.lines;
    const key1 = lineKey(line1);
    const key2 = lineKey(line2);

    // 交点と横断線の組を探す
    for (let i = 0; i < intersectionDefs.length; i++) {
      for (let j = i + 1; j < intersectionDefs.length; j++) {
        const [G, dataG] = intersectionDefs[i];
        const [H, dataH] = intersectionDefs[j];

        const linesG = [dataG.line1, dataG.line2];
        const linesH = [dataH.line1, dataH.line2];

        if (!linesG.every(Array.isArray) ||
            !linesH.every(Array.isArray)) {
          continue;
        }

        // G が line1 上、H が line2 上にあることを確認
        const GOnLine1 = linesG.some(
          line => lineKey(line) === key1
        );

        const HOnLine2 = linesH.some(
          line => lineKey(line) === key2
        );

        if (!GOnLine1 || !HOnLine2) continue;

        // GとHで共通する横断線を探す
        const transversalG = linesG.find(
          line =>
            lineKey(line) !== key1 &&
            lineKey(line) !== key2
        );

        const transversalH = linesH.find(
          line =>
            lineKey(line) !== key1 &&
            lineKey(line) !== key2
        );

        if (
          !transversalG ||
          !transversalH ||
          lineKey(transversalG) !== lineKey(transversalH)
        ) {
          continue;
        }

        // 平行線の方向ベクトルを取得
        const P = points[line1[0]];
        const Q = points[line1[1]];

        if (!P || !Q) continue;

        const dx = Q.x - P.x;
        const dy = Q.y - P.y;
        const length = Math.hypot(dx, dy);

        if (length <= EPSILON) continue;

        const ux = dx / length;
        const uy = dy / length;

        // 頂点から指定方向に向く半直線の端点を選ぶ
        function pickRay(vertexId, line, direction) {
          const V = points[vertexId];
          if (!V) return null;

          let best = null;
          let bestDot = -Infinity;

          for (const id of line) {
            if (id === vertexId || !points[id]) continue;

            const dx = points[id].x - V.x;
            const dy = points[id].y - V.y;
            const distance = Math.hypot(dx, dy);

            if (distance <= EPSILON) continue;

            const dot =
              (dx / distance) * direction[0] +
              (dy / distance) * direction[1];

            if (dot > bestDot) {
              bestDot = dot;
              best = id;
            }
          }

          // 指定方向に十分近い半直線であること
          return bestDot > 1 - 1e-7 ? best : null;
        }

        // 2方向それぞれの錯角を生成
        const rayPairs = [
          {
            directionG: [ux, uy],
            directionH: [-ux, -uy]
          },
          {
            directionG: [-ux, -uy],
            directionH: [ux, uy]
          }
        ];

        for (const pair of rayPairs) {
          const rayG = pickRay(
            G,
            line1,
            pair.directionG
          );

          const rayH = pickRay(
            H,
            line2,
            pair.directionH
          );

          if (!rayG || !rayH) continue;

          const angles = [
            [rayG, G, H],
            [G, H, rayH]
          ];

          const key = normalizeEqualAnglePair(
            angles,
            points
          );

          if (seen.has(key)) continue;
          seen.add(key);

          results.push({
            type: "equal_angle",
            angles,
            source: "alternate_angles",
            parallelSegments: [
              [rayG, G],
              [H, rayH]
            ],
            transversalSegment: [G, H],
            conclusion: `∠${angles[0].join("")} = ∠${angles[1].join("")}`,
            reason: "平行な2直線を横断する直線によってできる錯角は等しい",
            rule: "平行線の錯角"
          });
        }
      }
    }
  }

    // 交点定義がなくても、平行線の端点を結ぶ線分から錯角を抽出
  for (const fact of facts) {
    if (
      fact.type !== "parallel" ||
      !Array.isArray(fact.lines) ||
      fact.lines.length !== 2
    ) {
      continue;
    }

    const [line1, line2] = fact.lines;

    // 平行線の端点を取得
    if (line1.length !== 2 || line2.length !== 2) {
      continue;
    }

    const [A, B] = line1;
    const [C, D] = line2;

    // 4点がすべて存在することを確認
    if (![A, B, C, D].every(id => points[id])) {
      continue;
    }

    // 明示された線分だけを横断線として扱う
    const transversals = [
      [A, C, B, D],
      [B, D, A, C],
      [A, D, B, C],
      [B, C, A, D]
    ];

    
    for (const [P, Q, otherP, otherQ] of transversals) {
      // 横断線PQが明示されているか確認
      const exists = (geometry.segments ?? []).some(
        segment =>
          normalizeLine(segment, points) ===
          normalizeLine([P, Q], points)
      );

      if (!exists) continue;

      const p = points[P];
      const q = points[Q];
      const r = points[otherP];
      const s = points[otherQ];

      if (!p || !q || !r || !s) continue;

      // 外積で、点が横断線PQのどちら側にあるかを判定
      const cross = (a, b, c) =>
        (b.x - a.x) * (c.y - a.y) -
        (b.y - a.y) * (c.x - a.x);

      const sideR = cross(p, q, r);
      const sideS = cross(p, q, s);

      // 2つの点が横断線の反対側にある場合だけ錯角とする
      if (
        Math.abs(sideR) <= EPSILON ||
        Math.abs(sideS) <= EPSILON ||
        sideR * sideS >= 0
      ) {
        continue;
      }

      const angles = [
        [otherP, P, Q],
        [P, Q, otherQ]
      ];

      const key = normalizeEqualAnglePair(
        angles,
        points
      );

      if (seen.has(key)) continue;
      seen.add(key);

      results.push({
        type: "equal_angle",
        angles,
        source: "alternate_angles",
        parallelSegments: [
          [otherP, P],
          [Q, otherQ]
        ],
        transversalSegment: [P, Q],
        conclusion: `∠${angles[0].join("")} = ∠${angles[1].join("")}`,
        reason: "平行な2直線を横断する直線によってできる錯角は等しい",
        rule: "平行線の錯角"
      });
    }

  }


  // 片方の交点が平行線の端点、もう片方が交点定義である場合
  for (const fact of facts) {
    if (
      fact.type !== "parallel" ||
      !Array.isArray(fact.lines) ||
      fact.lines.length !== 2
    ) {
      continue;
    }

    const [line1, line2] = fact.lines;

    if (
      line1.length !== 2 ||
      line2.length !== 2
    ) {
      continue;
    }

    const key1 = lineKey(line1);
    const key2 = lineKey(line2);

    for (const [F, data] of intersectionDefs) {
      const definedLines = [
        data.line1,
        data.line2
      ];

      if (!definedLines.every(Array.isArray)) {
        continue;
      }

      // Fがどちらの平行線上にあるかを確認
      const index1 = definedLines.findIndex(
        line => lineKey(line) === key1
      );

      const index2 = definedLines.findIndex(
        line => lineKey(line) === key2
      );

      let endpointLine;
      let intersectionLine;

      if (index2 !== -1) {
        endpointLine = line1;
        intersectionLine = line2;
      } else if (index1 !== -1) {
        endpointLine = line2;
        intersectionLine = line1;
      } else {
        continue;
      }

      // Fを通る横断線
      const transversal = definedLines.find(
        line =>
          lineKey(line) !== key1 &&
          lineKey(line) !== key2
      );

      if (!transversal) continue;

      const transversalKey = lineKey(transversal);
      const pointF = points[F];

      if (!pointF) continue;

      // 横断線が実際にsegmentsに明示されているか確認
      for (const segment of geometry.segments ?? []) {
        if (lineKey(segment) !== transversalKey) {
          continue;
        }

        const [S, T] = segment;
        const PS = points[S];
        const PT = points[T];

        if (!PS || !PT) continue;

        // Fが横断線分の範囲内にあることを確認
        if (!isPointOnSegment(PS, PT, pointF)) {
          continue;
        }

        // もう一方の平行線の端点を調べる
        for (const P of endpointLine) {
          const pointP = points[P];

          if (!pointP || P === F) continue;

          // Pも横断線分上にあることを確認
          if (
            !isPointOnLine(PS, PT, pointP) ||
            !isPointOnSegment(PS, PT, pointP)
          ) {
            continue;
          }

          // Pから平行線上に伸びる半直線
          const rayP = endpointLine.find(
            id => id !== P
          );

          if (!rayP || !points[rayP]) continue;

          const cross = (a, b, c) =>
            (b.x - a.x) * (c.y - a.y) -
            (b.y - a.y) * (c.x - a.x);

          // 横断線に対するrayPの側
          const sideP = cross(
            pointP,
            pointF,
            points[rayP]
          );

          if (Math.abs(sideP) <= EPSILON) {
            continue;
          }

          // Fから伸びる平行線の半直線を選ぶ
          const rayF = intersectionLine.find(id => {
            if (id === F || !points[id]) {
              return false;
            }

            const side = cross(
              pointP,
              pointF,
              points[id]
            );

            return (
              Math.abs(side) > EPSILON &&
              side * sideP < 0
            );
          });

          if (!rayF) continue;

          const angles = [
            [rayP, P, F],
            [P, F, rayF]
          ];

          const key = normalizeEqualAnglePair(
            angles,
            points
          );

          if (seen.has(key)) continue;
          seen.add(key);

          results.push({
            type: "equal_angle",
            angles,
            source: "alternate_angles",
            parallelSegments: [
              [rayP, P],
              [F, rayF]
            ],
            transversalSegment: [P, F],
            conclusion: `∠${angles[0].join("")} = ∠${angles[1].join("")}`,
            reason: "平行な2直線を横断する直線によってできる錯角は等しい",
            rule: "平行線の錯角"
          });
        }
      }
    }
  }

  return results;
}

// ========================================
// 平行線と横断線から同位角を抽出
// ========================================

function extractCorrespondingAngleFacts(
  geometry,
  points,
  facts
) {
  const results = [];
  const seen = new Set();

  const lineKey = line => normalizeLine(line, points);

  // 指定方向に向く、実際に描かれた半直線上の点を選ぶ
  function pickRay(vertexId, line, direction) {
    const V = points[vertexId];
    if (!V) return null;

    let best = null;
    let bestDot = -Infinity;

    // geometry.segments に登録された線分だけを対象にする
    for (const [s1Id, s2Id] of geometry.segments ?? []) {
      const S1 = points[s1Id];
      const S2 = points[s2Id];

      if (!S1 || !S2) continue;

      // 頂点 V が描かれた線分上にあるか
      if (!isPointOnSegment(S1, S2, V)) continue;

      // V が指定された直線上にあるか
      if (!isPointOnLine(
        points[line[0]],
        points[line[1]],
        V
      )) {
        continue;
      }

      // 描かれた線分上の点を候補にする
      for (const [id, P] of Object.entries(points)) {
        if (id === vertexId || !P) continue;

        // P が同じ描かれた線分上にあるか
        if (!isPointOnSegment(S1, S2, P)) continue;

        // P が指定された直線上にあるか
        if (!isPointOnLine(
          points[line[0]],
          points[line[1]],
          P
        )) {
          continue;
        }

        const dx = P.x - V.x;
        const dy = P.y - V.y;
        const distance = Math.hypot(dx, dy);

        if (distance <= EPSILON) continue;

        const dot =
          (dx / distance) * direction[0] +
          (dy / distance) * direction[1];

        if (dot > bestDot) {
          bestDot = dot;
          best = id;
        }
      }
    }

    // 指定方向に十分近い半直線だけ採用
    return bestDot > 1 - 1e-7 ? best : null;
  }

  // 横断線候補を収集
  const transversalLines = [];

  // 明示された線分
  for (const segment of geometry.segments ?? []) {
    if (
      Array.isArray(segment) &&
      segment.length === 2 &&
      points[segment[0]] &&
      points[segment[1]]
    ) {
      transversalLines.push(segment);
    }
  }

  // intersection定義で使われている直線
  for (const data of Object.values(
    geometry.points ?? {}
  )) {
    if (data.type !== "intersection") continue;

    for (const line of [data.line1, data.line2]) {
      if (
        Array.isArray(line) &&
        line.length === 2 &&
        points[line[0]] &&
        points[line[1]]
      ) {
        transversalLines.push(line);
      }
    }
  }

  // 横断線候補の重複を除去
  const uniqueTransversals = [
    ...new Map(
      transversalLines.map(line => [
        lineKey(line),
        line
      ])
    ).values()
  ];

  // 交点候補を収集
  const allPointIds = Object.keys(points);

  for (const fact of facts) {
    if (
      fact.type !== "parallel" ||
      !Array.isArray(fact.lines) ||
      fact.lines.length !== 2
    ) {
      continue;
    }

    const [line1, line2] = fact.lines;

    if (
      line1.length !== 2 ||
      line2.length !== 2 ||
      !points[line1[0]] ||
      !points[line1[1]] ||
      !points[line2[0]] ||
      !points[line2[1]]
    ) {
      continue;
    }

    const key1 = lineKey(line1);
    const key2 = lineKey(line2);

    // それぞれの平行線上にある点を収集
    const candidates1 = allPointIds.filter(id =>
      isPointOnLine(
        points[line1[0]],
        points[line1[1]],
        points[id]
      )
    );

    const candidates2 = allPointIds.filter(id =>
      isPointOnLine(
        points[line2[0]],
        points[line2[1]],
        points[id]
      )
    );

    // 横断線ごとに交点候補ペアを探す
    for (const transversal of uniqueTransversals) {
      const transversalKey = lineKey(transversal);

      // 平行線そのものは横断線にしない
      if (
        transversalKey === key1 ||
        transversalKey === key2
      ) {
        continue;
      }

      for (const P of candidates1) {
        for (const Q of candidates2) {
          if (P === Q) continue;

          // P,Qが横断線上にあることを確認
          if (
            !isPointOnLine(
              points[transversal[0]],
              points[transversal[1]],
              points[P]
            ) ||
            !isPointOnLine(
              points[transversal[0]],
              points[transversal[1]],
              points[Q]
            )
          ) {
            continue;
          }

          // P,Qが同一位置にある場合は除外
          const distancePQ = Math.hypot(
            points[Q].x - points[P].x,
            points[Q].y - points[P].y
          );

          if (distancePQ <= EPSILON) continue;

          // 平行線の方向ベクトル
          const A = points[line1[0]];
          const B = points[line1[1]];

          const dxParallel = B.x - A.x;
          const dyParallel = B.y - A.y;
          const parallelLength = Math.hypot(
            dxParallel,
            dyParallel
          );

          if (parallelLength <= EPSILON) continue;

          const u = [
            dxParallel / parallelLength,
            dyParallel / parallelLength
          ];

          // 横断線の方向ベクトル P → Q
          const dxTransversal =
            points[Q].x - points[P].x;

          const dyTransversal =
            points[Q].y - points[P].y;

          const transversalLength = Math.hypot(
            dxTransversal,
            dyTransversal
          );

          if (transversalLength <= EPSILON) continue;

          const v = [
            dxTransversal / transversalLength,
            dyTransversal / transversalLength
          ];

          // 平行線の正負両方向（+u, -u）を試す
          for (const dirU of [u, [-u[0], -u[1]]]) {
            const rayPParallel = pickRay(P, line1, dirU);
            const rayQParallel = pickRay(Q, line2, dirU);

            if (!rayPParallel || !rayQParallel) continue;

            // 横断線の正負両方向（+v, -v）を試す
            for (const dirV of [v, [-v[0], -v[1]]]) {
              const rayPTransversal = pickRay(
                P,
                transversal,
                dirV
              );

              const rayQTransversal = pickRay(
                Q,
                transversal,
                dirV
              );

              if (!rayPTransversal || !rayQTransversal) {
                continue;
              }

              // 同じ位置にある角を構成
              const angles = [
                [rayPParallel, P, rayPTransversal],
                [rayQParallel, Q, rayQTransversal]
              ];

              const key = normalizeEqualAnglePair(
                angles,
                points
              );

              if (seen.has(key)) continue;
              seen.add(key);

              results.push({
                type: "equal_angle",
                angles,
                source: "corresponding_angles",
                parallelSegments: [
                  [rayPParallel, P],
                  [rayQParallel, Q]
                ],
                transversalSegments: [
                  [P, rayPTransversal],
                  [Q, rayQTransversal]
                ],
                conclusion:
                  `∠${angles[0].join("")} = ` +
                  `∠${angles[1].join("")}`,
                reason:
                  "平行な2直線を横断する直線によってできる同位角は等しい",
                rule: "平行線の同位角"
              });
            }
          }
        }
      }
    }
  }

  return results;
}


// 等角関係を正規化して結果を生成
function extractEqualAngleResults(facts, points) {
  const results = [];
  const seen = new Set();

  for (const fact of facts) {
    if (
      fact.type !== "equal_angle" ||
      !Array.isArray(fact.angles) ||
      fact.angles.length !== 2
    ) {
      continue;
    }

    // 半直線単位で正規化した重複キー
    const key = normalizeEqualAnglePair(
      fact.angles,
      points
    );

    if (seen.has(key)) continue;
    seen.add(key);

    const [a, b] = fact.angles;
    let reason = "構築条件より";

    if (fact.source === "angle_bisector_on_circle") {
      reason =
        `${fact.point} の構築定義より、` +
        `${a.join("")} と ${b.join("")} は等しい`;
    } else if (fact.source?.startsWith("equal_angle")) {
      reason =
        `${fact.point} の構築条件より、` +
        `指定された2つの角は等しい`;
    } else if (fact.source === "vertical_angles") {
      reason =
        `${fact.point} で交わる2直線の対頂角より、` +
        `${a.join("")} と ${b.join("")} は等しい`;
    } else if (fact.source === "inscribed_angle_theorem_1") {
      const [A, B] = fact.arc;

      reason =
        `弦 ${A}${B} に対する同じ側の円周角より、` +
        `${a.join("")} と ${b.join("")} は等しい`;
    } else if (fact.source === "alternate_angles") {
      reason =
        "平行な2直線を横断する直線によってできる錯角は等しい";
    } else if (fact.source === "corresponding_angles") {
      reason =
        "平行な2直線を横断する直線によってできる同位角は等しい";
    } else if (
      fact.source === "isosceles_triangle_base_angles"
    ) {
      reason =
        `三角形${fact.triangle.join("")}で` +
        `${fact.equalSegments[0].join("")} = ` +
        `${fact.equalSegments[1].join("")} ` +
        `より、二等辺三角形の底角は等しい`;
    }

    // highlightSegments の組み立て部分を変更
    let highlightSegments;

    if (
      fact.source === "alternate_angles" &&
      fact.parallelSegments &&
      fact.transversalSegment
    ) {
      highlightSegments = [
        { points: fact.parallelSegments[0], theme: "primary" },
        { points: fact.parallelSegments[1], theme: "primary" },
        { points: fact.transversalSegment, theme: "secondary" }
      ];
    } else if (
      fact.source === "corresponding_angles" &&
      fact.parallelSegments &&
      fact.transversalSegments
    ) {
      highlightSegments = [
        {
          points: fact.parallelSegments[0],
          theme: "primary"
        },
        {
          points: fact.parallelSegments[1],
          theme: "primary"
        },
        {
          points: fact.transversalSegments[0],
          theme: "secondary"
        },
        {
          points: fact.transversalSegments[1],
          theme: "secondary"
        }
      ];
    } else {
      highlightSegments = [
        { points: [a[0], a[1]], color: "#3B82F6" },
        { points: [a[2], a[1]], color: "#3B82F6" },
        { points: [b[0], b[1]], color: "#14B8A8" },
        { points: [b[2], b[1]], color: "#14B8A8" }
      ];
    }

    results.push({
      type: "equal_angle",
      source: fact.source,
      angles: fact.angles,
      conclusion: `∠${a.join("")} = ∠${b.join("")}`,
      reason,
      rule:
        fact.source === "alternate_angles"
          ? "平行線の錯角"
          : fact.source === "corresponding_angles"
            ? "平行線の同位角"
            : fact.source === "isosceles_triangle_base_angles"
              ? "二等辺三角形の底角"
              : "等角関係",
      highlightSegments
    });
  }

  return results;
}

// 垂直関係から4方向の直角を生成
// 同一半直線上の点は最短距離の点を代表にする
function extractPerpendicularResults(facts, points) {
  const results = [];
  const seen = new Set();

  const directionKey = (v) => {
    const len = Math.hypot(v.x, v.y);
    if (len <= EPSILON) return null;

    return `${Math.round(v.x / len * 1e7)},${Math.round(v.y / len * 1e7)}`;
  };

  const rayCandidates = (vertexId, lineIds) => {
    const H = points[vertexId];
    const base = lineIds.map(id => points[id]).filter(Boolean);

    if (base.length < 2) return [];

    const [L1, L2] = base;
    const dx = L2.x - L1.x;
    const dy = L2.y - L1.y;
    const lineLength = Math.hypot(dx, dy);

    if (lineLength <= EPSILON) return [];

    const onLine = Object.entries(points).filter(([, P]) => {
      const cross =
        dx * (P.y - L1.y) -
        dy * (P.x - L1.x);

      return Math.abs(cross) / lineLength <= 1e-6;
    });

    const rays = new Map();

    for (const [id, P] of onLine) {
      if (id === vertexId) continue;

      const v = {
        x: P.x - H.x,
        y: P.y - H.y
      };

      const dist = Math.hypot(v.x, v.y);

      if (dist <= EPSILON) continue;

      const key = directionKey(v);
      if (!key) continue;

      if (!rays.has(key) || dist < rays.get(key).dist) {
        rays.set(key, {
          id,
          dist,
          key,
          v
        });
      }
    }

    return [...rays.values()];
  };

  for (const fact of facts) {
    if (fact.type !== "perpendicular") continue;

    // perpendicular_projection由来のfactでは、
    // line1の第2点が垂足
    const H = fact.line1?.[1];

    if (!H || !points[H]) continue;

    const rays1 = rayCandidates(H, fact.line1);
    const rays2 = rayCandidates(H, fact.line2);

    for (const r1 of rays1) {
      for (const r2 of rays2) {
        if (r1.key === r2.key) continue;

        const pairKey = [r1.key, r2.key]
          .sort()
          .join("|");

        const key = `${H}:${pairKey}`;

        if (seen.has(key)) continue;
        seen.add(key);

        const angle = [r1.id, H, r2.id];

        results.push({
          type: "right_angle",
          angle,
          conclusion: `∠${angle.join("")} = 90°`,
          reason:
            `${fact.line1.join("")} と ` +
            `${fact.line2.join("")} は垂直`,
          rule: "垂直による直角",
          highlightSegments: [],
          highlightArcs: [],
          highlightAngles: []
        });
      }
    }
  }

  return results;
}

// 平行関係から推論結果を生成
function extractParallelResults(facts, points) {
  const results = [];
  const seen = new Set();

  for (const fact of facts) {
    if (fact.type !== "parallel") continue;

    const lines = fact.lines;

    if (
      !Array.isArray(lines) ||
      lines.length !== 2 ||
      lines.some(
        line => !Array.isArray(line) || line.length !== 2
      )
    ) {
      continue;
    }

    const key = normalizeParallel(lines, points);

    if (seen.has(key)) continue;
    seen.add(key);

    const normalizedLines = lines.map(line => {
      const normalized = normalizeLine(line, points);
      return JSON.parse(normalized);
    });

    const [line1, line2] = normalizedLines;

    let reason = "構築条件より";

    if (fact.source === "parallel_on_circle") {
      reason =
        `${fact.point} の構築定義より、` +
        `${line1.join("")} ∥ ${line2.join("")}`;
    } else if (
      fact.source === "parallel_line_intersection"
    ) {
      reason =
        `${fact.point} の構築定義より、` +
        `${line1.join("")} ∥ ${line2.join("")}`;
    } else if (fact.source === "condition") {
      reason =
        "設定条件より、指定された2直線は平行";
    }

    results.push({
      type: "parallel",
      lines,
      conclusion:
        `${line1.join("")} ∥ ${line2.join("")}`,
      reason,
      rule: "平行関係",
      highlightSegments: [
        {
          points: line1,
          color: "#3B82F6"
        },
        {
          points: line2,
          color: "#14B8A8"
        }
      ]
    });
  }

  return results;
}

// 推論
export function runInference(geometry, dynamicValues = {}) {
  // renderer.jsの座標計算を利用
  const points = calculatePoints(geometry, dynamicValues);

  const facts = extractFacts(geometry, points);

  // JSONのsegmentsから対頂角を抽出
  facts.push(
    ...extractVerticalAngleFacts(geometry, points)
  );

  // 円周角の定理①
  facts.push(
    ...extractInscribedAngleTheorem1Facts(geometry, points)
  );

  // 円周角の定理②
  facts.push(
    ...extractInscribedAngleTheorem2Facts(geometry, points)
  );

  // 半径による等長関係
  facts.push(
    ...extractRadiusEqualityFacts(
      geometry,
      points,
      facts
    )
  );

  // 平行線の錯角
  facts.push(
    ...extractAlternateAngleFacts(
      geometry,
      points,
      facts
    )
  );

  // 平行線の同位角
  facts.push(
    ...extractCorrespondingAngleFacts(
      geometry,
      points,
      facts
    )
  );

  // 三角形一覧を抽出
  const triangles = extractTriangles(
    geometry,
    points
  );

  // 二等辺三角形の底角
  facts.push(
    ...extractIsoscelesBaseAngleFacts(
      triangles,
      facts,
      points
    )
  );

  // point_betweenによる加法
  const factResults = [];

  for (const fact of facts) {
    if (fact.type !== "point_between") continue;

    const [A, B] = fact.segment;
    const C = fact.point;

    factResults.push({
      type: "segment_addition",
      conclusion: `${A}${B} = ${A}${C} + ${C}${B}`,
      reason: `${C} は線分 ${A}${B} 上にある`,
      rule: "線分の加法",
      highlightSegments: [
        {
          points: [A, C],
          color: "#3B82F6"
        },
        {
          points: [C, B],
          color: "#14B8A8"
        }
      ],
      equation: {
        whole: [A, B],
        parts: [
          [A, C],
          [C, B]
        ]
      }
    });
  }

  // 弧の等しさから推論結果を生成
  const arcResults = [];

  for (const fact of facts) {
    if (fact.type !== "equal_arc") continue;

    const [arc1, arc2] = fact.arcs;

    arcResults.push({
      type: "equal_arc",
      conclusion:
        `弧 ${arc1.points.join("")} = 弧 ${arc2.points.join("")}`,
      reason: "構築条件によって等しい弧として定められている",
      rule: "弧の等しさ",
      highlightSegments: [],
      highlightArcs: fact.arcs
    });
  }

  // 同一直線上の点の順序から加法を抽出
  const lineResults =
    extractSegmentAdditionFromLines(geometry, points);

  // 等長関係を抽出
  const equalLengthResults =
    extractEqualLengthResults(facts);

  // 等角関係を抽出
  const equalAngleResults =
    extractEqualAngleResults(facts, points);

  const angleRelationResults =
    extractAngleRelationResults(facts);

  const perpendicularResults =
    extractPerpendicularResults(facts, points);

  // 直径に対する円周角
  const diameterRightAngleResults =
    extractDiameterRightAngleResults(
      geometry,
      points,
      facts
    );

  const parallelResults =
    extractParallelResults(facts, points);

  const diameterResults =
    extractDiameterResults(facts);

  // 加法結果の重複除去
  const segmentAdditionResults = [
    ...lineResults,
    ...factResults,
    ...arcResults
  ];

  // 加法・弧の結果の重複除去
  const uniqueSegmentAdditionResults = [];
  const seenConclusions = new Set();

  for (const result of segmentAdditionResults) {
    const key =
      result.type === "equal_arc"
        ? result.conclusion
        : normalizeSegmentAddition(result.equation);

    if (seenConclusions.has(key)) continue;

    seenConclusions.add(key);
    uniqueSegmentAdditionResults.push(result);
  }

  // 加法・弧と等長・等角関係をまとめる
  const results = [
    ...uniqueSegmentAdditionResults,
    ...equalLengthResults,
    ...equalAngleResults,
    ...angleRelationResults,
    ...perpendicularResults,
    ...diameterRightAngleResults,
    ...parallelResults,
    ...diameterResults
  ];

  return {
    points,
    facts,
    results
  };
}