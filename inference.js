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
        `${fact.circle} の直径`,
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
    }

    results.push({
      type: "equal_angle",
      angles: fact.angles,
      conclusion: `∠${a.join("")} = ∠${b.join("")}`,
      reason,
      rule: "等角関係",
      highlightSegments: [
        {
          points: [a[0], a[1]],
          color: "#3B82F6"
        },
        {
          points: [a[2], a[1]],
          color: "#3B82F6"
        },
        {
          points: [b[0], b[1]],
          color: "#14B8A8"
        },
        {
          points: [b[2], b[1]],
          color: "#14B8A8"
        }
      ]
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

  const perpendicularResults =
    extractPerpendicularResults(facts, points);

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
    ...perpendicularResults,
    ...parallelResults,
    ...diameterResults
  ];

  return {
    points,
    facts,
    results
  };
}