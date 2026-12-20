import { calculatePoints } from "./renderer.js";

/**
 * 幾何推論エンジン
 * 対応：
 * ・線分の加法 / 角の加法
 * ・構築定義による等長・等角・平行・垂直・直径関係
 * ・条件指定による等長・等角・平行関係
 * ・円周角の定理①② / 直径に対する円周角
 * ・二等辺三角形の性質・成立条件
 * ・三角形の合同条件・相似条件
 * ・等式変形（和・差・推移律）および証明ステップの完全ID追跡
 */

const EPSILON = 1e-8;
const RAY_DIRECTION_EPSILON = 1e-7;

// ========================================
// 基本幾何判定・正規化ヘルパー
// ========================================

// 点が線分の内部または端点上にあるか判定
export function isPointOnSegment(A, B, P) {
  const dx = B.x - A.x;
  const dy = B.y - A.y;
  const lengthSquared = dx * dx + dy * dy;

  if (lengthSquared <= EPSILON) {
    return false;
  }

  const t = ((P.x - A.x) * dx + (P.y - A.y) * dy) / lengthSquared;
  return t >= -EPSILON && t <= 1 + EPSILON;
}

// 点が直線AB上にあるか判定する
export function isPointOnLine(A, B, P) {
  const dx = B.x - A.x;
  const dy = B.y - A.y;
  const length = Math.hypot(dx, dy);

  if (length <= EPSILON) return false;

  const cross = dx * (P.y - A.y) - dy * (P.x - A.x);
  return Math.abs(cross) / length <= EPSILON;
}

// 対象線分AB全体が、描画済み線分によって覆われているか判定
export function isSegmentDrawn(AId, BId, geometry, points) {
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

    if (!isPointOnLine(A, B, S) || !isPointOnLine(A, B, T)) {
      continue;
    }

    const t1 = ((S.x - A.x) * dx + (S.y - A.y) * dy) / lengthSquared;
    const t2 = ((T.x - A.x) * dx + (T.y - A.y) * dy) / lengthSquared;

    const start = Math.max(0, Math.min(t1, t2));
    const end = Math.min(1, Math.max(t1, t2));

    if (end < start - EPSILON) continue;
    intervals.push([start, end]);
  }

  if (intervals.length === 0) return false;

  intervals.sort((a, b) => a[0] - b[0]);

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
export function normalizeSegment(segment) {
  return JSON.stringify([...segment].sort());
}

// 加法の式を正規化して重複判定用キーを作る
export function normalizeSegmentAddition(equation) {
  const whole = normalizeSegment(equation.whole);
  const parts = equation.parts.map(normalizeSegment).sort();
  return `${whole}=${parts.join("+")}`;
}

// 等長関係を正規化して重複判定用キーを作る
export function normalizeEqualLength(segments) {
  return segments.map(normalizeSegment).sort().join("=");
}

// 直線を正規化：同一直線上で最も離れた2点を代表にする
export function normalizeLine(segment, points) {
  const [AId, BId] = segment;
  const A = points[AId];
  const B = points[BId];

  if (!A || !B) {
    return normalizeSegment(segment);
  }

  const candidates = Object.entries(points)
    .filter(([, P]) => isPointOnLine(A, B, P))
    .map(([id, P]) => ({ id, P }));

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

  return normalizeSegment(bestPair);
}

// 平行関係を正規化
export function normalizeParallel(lines, points) {
  return lines.map(line => normalizeLine(line, points)).sort().join("=");
}

// 半直線の代表点を返す
export function normalizeRay(vertexId, endpointId, points) {
  const V = points[vertexId];
  const E = points[endpointId];

  if (!V || !E) return endpointId;

  const dx = E.x - V.x;
  const dy = E.y - V.y;
  const length = Math.hypot(dx, dy);

  if (length <= EPSILON) return endpointId;

  const ux = dx / length;
  const uy = dy / length;

  let representative = endpointId;
  let minDistance = length;

  for (const [id, P] of Object.entries(points)) {
    if (!P) continue;

    const px = P.x - V.x;
    const py = P.y - V.y;
    const distance = Math.hypot(px, py);

    if (distance <= EPSILON) continue;

    const vx = px / distance;
    const vy = py / distance;

    const cross = ux * vy - uy * vx;
    const dot = ux * vx + uy * vy;

    if (Math.abs(cross) <= RAY_DIRECTION_EPSILON && dot > 0) {
      if (
        distance < minDistance - EPSILON ||
        (Math.abs(distance - minDistance) <= EPSILON && id < representative)
      ) {
        representative = id;
        minDistance = distance;
      }
    }
  }

  return representative;
}

// 角を正規化
export function normalizeAngle(angle, points) {
  const [A, V, B] = angle;
  const ray1 = normalizeRay(V, A, points);
  const ray2 = normalizeRay(V, B, points);

  return JSON.stringify([V, [ray1, ray2].sort()]);
}

// 等角のペアを正規化
export function normalizeEqualAnglePair(angles, points) {
  return angles.map(angle => normalizeAngle(angle, points)).sort().join("=");
}

// 名前の翻訳
function convertCircle(text) {
  return text.replaceAll("circle_", "円");
}

// 指定した依存IDリストから遡って、証明に必要な総ステップ数をカウントする
function countTotalSteps(depIds, facts) {
  const visited = new Set();
  const stack = [...(depIds ?? [])];
  const factMap = new Map(facts.map(f => [f.id, f]));

  while (stack.length > 0) {
    const id = stack.pop();
    if (!id || visited.has(id)) continue;
    visited.add(id);

    const node = factMap.get(id);
    if (node?.dependencies) {
      stack.push(...node.dependencies);
    }
  }
  return visited.size;
}

export function isAncestor(targetId, depIds, facts) {
  const visited = new Set();
  const stack = [...(depIds ?? [])];
  const factMap = new Map(facts.map(f => [f.id, f]));

  while (stack.length > 0) {
    const id = stack.pop();
    if (!id || visited.has(id)) continue;
    if (id === targetId) return true;
    visited.add(id);

    const node = factMap.get(id);
    if (node?.dependencies) {
      stack.push(...node.dependencies);
    }
  }
  return false;
}



// ========================================
// データ構造（Union-Find & 根拠追跡付き）
// ========================================

class EquivalenceGroup {
  constructor() {
    this.parent = new Map();
    // 2要素を直接結んだときの根拠IDリストを記録するエッジマップ（BFSで最短根拠経路を取得可能）
    this.adj = new Map();
  }

  find(x) {
    if (!this.parent.has(x)) {
      this.parent.set(x, x);
      return x;
    }
    if (this.parent.get(x) !== x) {
      this.parent.set(x, this.find(this.parent.get(x)));
    }
    return this.parent.get(x);
  }

  union(x, y, depIds = []) {
    if (!this.adj.has(x)) this.adj.set(x, []);
    if (!this.adj.has(y)) this.adj.set(y, []);
    this.adj.get(x).push({ to: y, depIds });
    this.adj.get(y).push({ to: x, depIds });

    const rootX = this.find(x);
    const rootY = this.find(y);
    if (rootX !== rootY) {
      this.parent.set(rootX, rootY);
    }
  }

  isSame(x, y) {
    if (x === y) return true;
    return this.find(x) === this.find(y);
  }

  // x と y が等しい根拠となった事実ID群をBFSで最短収集する
  getReasonIds(x, y) {
    if (x === y || !this.adj.has(x) || !this.adj.has(y)) return [];

    const visited = new Set([x]);
    const queue = [{ node: x, deps: [] }];

    while (queue.length > 0) {
      const { node, deps } = queue.shift();
      if (node === y) {
        return [...new Set(deps.filter(Boolean))];
      }
      for (const edge of this.adj.get(node) ?? []) {
        if (!visited.has(edge.to)) {
          visited.add(edge.to);
          queue.push({
            node: edge.to,
            deps: [...deps, ...edge.depIds]
          });
        }
      }
    }
    return [];
  }
}

// ========================================
// 初期事実の抽出
// ========================================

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

    const candidates = Object.entries(points)
      .filter(([, P]) => isPointOnLine(A, B, P))
      .map(([id, P]) => ({
        id,
        t: ((P.x - A.x) * dx + (P.y - A.y) * dy) / lengthSquared
      }))
      .sort((p, q) => p.t - q.t);

    const ordered = [];
    for (const candidate of candidates) {
      const previous = ordered.at(-1);
      if (previous && Math.abs(candidate.t - previous.t) <= EPSILON) {
        continue;
      }
      ordered.push(candidate);
    }

    for (let i = 0; i < ordered.length; i++) {
      for (let j = i + 2; j < ordered.length; j++) {
        const start = ordered[i];
        const end = ordered[j];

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
            conclusion: `${start.id}${end.id} = ${start.id}${middle.id} + ${middle.id}${end.id}`,
            reason: `${middle.id} は線分 ${start.id}${end.id} 上にある`,
            rule: "線分の加法",
            highlightSegments: [
              { points: [start.id, middle.id], color: "#3B82F6" },
              { points: [middle.id, end.id], color: "#14B8A8" }
            ]
          });
        }

        const chain = ordered.slice(i, j + 1);
        if (chain.length < 3) continue;

        const equationAll = {
          whole: [start.id, end.id],
          parts: chain.slice(0, -1).map((p, index) => [p.id, chain[index + 1].id])
        };

        const keyAll = normalizeSegmentAddition(equationAll);
        if (seen.has(keyAll)) continue;
        seen.add(keyAll);

        const highlightSegments = chain.slice(0, -1).map((p, index) => ({
          points: [p.id, chain[index + 1].id],
          color: "#3B82F6"
        }));

        results.push({
          type: "segment_addition",
          equation: equationAll,
          conclusion: `${start.id}${end.id} = ${equationAll.parts.map(([p, q]) => `${p}${q}`).join(" + ")}`,
          reason: `${chain.slice(1, -1).map(p => p.id).join("、")} が 線分 ${start.id}${end.id} 上にある`,
          rule: "線分の加法",
          highlightSegments
        });
      }
    }
  }

  return results;
}

function extractFacts(geometry, points) {
  const facts = [];

  for (const [name, data] of Object.entries(geometry.points ?? {})) {
    // opposite_on_circleによる直径
    if (data.type === "opposite_on_circle") {
      const circleData = geometry.circles?.[data.circle];
      const O = circleData?.center;
      const P = data.point;

      if (circleData && points[O] && points[P] && points[name]) {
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
      const replaceX = angle => angle.map(p => (p === "X" ? name : p));
      const angles = [replaceX(data.angle1), replaceX(data.angle2)];

      if (angles.every(angle => angle.length === 3 && angle.every(p => points[p]))) {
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

      if (points[P] && points[Q] && points[name] && reference.every(p => points[p])) {
        facts.push({
          type: "equal_angle",
          angles: [[P, name, Q], reference],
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
          angles: [[data.known_arm, data.vertex, name], reference],
          source: data.type,
          point: name
        });
      }
    }

    // 垂線の足
    if (data.type === "perpendicular_projection") {
      const [A, B] = data.line;
      const P = points[name];

      if (!points[A] || !points[B] || !P) continue;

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

      if (!points[A] || !points[B] || !points[C] || !points[D] || !P) continue;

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
            { circle: circleId, points: [from, name] },
            { circle: circleId, points: [A, B] }
          ],
          source: "equal_arc_on_circle",
          point: name
        });
      }
    }

    // 直線上で等距離に構築された点
    if (data.type === "equal_distance_on_line") {
      const [P, Q] = data.points;

      if (points[name] && points[P] && points[Q]) {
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

    // parallel_on_circleによる平行関係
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

  // conditionによる条件指定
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
      segments: [[...condition.length1], [...condition.length2]],
      source: "condition",
      solve_for: condition.solve_for
    });
  }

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
      angles: [[...condition.angle1], [...condition.angle2]],
      source: "condition",
      solve_for: condition.solve_for
    });
  }

  if (
    condition?.type === "parallel" &&
    Array.isArray(condition.line1) &&
    Array.isArray(condition.line2) &&
    [...condition.line1, ...condition.line2].every(p => points[p])
  ) {
    facts.push({
      type: "parallel",
      lines: [[...condition.line1], [...condition.line2]],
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

        if (isPointOnLine(A, B, C)) continue;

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

// ========================================
// 定理・性質の抽出関数群（根拠IDを直接保持）
// ========================================

// 二等辺三角形の底角を抽出
function extractIsoscelesBaseAngleFacts(triangles, facts, points) {
  const results = [];
  const seen = new Set();

  const equalLengthFacts = facts.filter(
    fact =>
      fact.type === "equal_length" &&
      Array.isArray(fact.segments) &&
      fact.segments.length === 2
  );

  for (const triangle of triangles) {
    const [A, B, C] = triangle;
    const sides = [
      [A, B],
      [B, C],
      [C, A]
    ];

    for (let i = 0; i < sides.length; i++) {
      for (let j = i + 1; j < sides.length; j++) {
        const side1 = sides[i];
        const side2 = sides[j];

        const matchedFact = equalLengthFacts.find(fact => {
          const [s1, s2] = fact.segments;
          return (
            (normalizeSegment(s1) === normalizeSegment(side1) &&
              normalizeSegment(s2) === normalizeSegment(side2)) ||
            (normalizeSegment(s1) === normalizeSegment(side2) &&
              normalizeSegment(s2) === normalizeSegment(side1))
          );
        });

        if (!matchedFact) continue;

        const commonVertex = side1.find(id => side2.includes(id));
        if (!commonVertex) continue;

        const baseVertices = triangle.filter(id => id !== commonVertex);
        if (baseVertices.length !== 2) continue;

        const [P, Q] = baseVertices;
        const angle1 = [commonVertex, P, Q];
        const angle2 = [P, Q, commonVertex];

        const key = normalizeEqualAnglePair([angle1, angle2], points);
        if (seen.has(key)) continue;
        seen.add(key);

        results.push({
          type: "equal_angle",
          angles: [angle1, angle2],
          source: "isosceles_triangle_base_angles",
          triangle,
          equalSegments: [side1, side2],
          dependencies: matchedFact.id ? [matchedFact.id] : [],
          conclusion: `∠${angle1.join("")} = ∠${angle2.join("")}`,
          reason: `三角形${triangle.join("")}で${side1.join("")} = ${side2.join("")} より、二等辺三角形の底角は等しい`,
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

// 二等辺三角形になる条件：三角形の2つの内角が等しければ、その対辺も等しい
function extractIsoscelesEqualSidesFacts(triangles, facts, points) {
  const results = [];
  const seen = new Set();

  const equalAngleMap = new Map();
  for (const f of facts) {
    if (f.type === "equal_angle" && f.angles?.length === 2) {
      const k = normalizeEqualAnglePair(f.angles, points);
      if (!equalAngleMap.has(k)) {
        equalAngleMap.set(k, f);
      }
    }
  }

  for (const triangle of triangles) {
    const [A, B, C] = triangle;
    const angleSidePairs = [
      { angle: [B, A, C], oppositeSide: [B, C], vertex: A },
      { angle: [A, B, C], oppositeSide: [A, C], vertex: B },
      { angle: [A, C, B], oppositeSide: [A, B], vertex: C }
    ];

    for (let i = 0; i < 3; i++) {
      for (let j = i + 1; j < 3; j++) {
        const pair1 = angleSidePairs[i];
        const pair2 = angleSidePairs[j];

        const anglePairKey = normalizeEqualAnglePair(
          [pair1.angle, pair2.angle],
          points
        );

        const matchedFact = equalAngleMap.get(anglePairKey);
        if (!matchedFact) continue;

        const side1 = pair1.oppositeSide;
        const side2 = pair2.oppositeSide;

        const segKey = normalizeEqualLength([side1, side2]);
        if (seen.has(segKey)) continue;
        seen.add(segKey);

        results.push({
          type: "equal_length",
          segments: [side1, side2],
          source: "isosceles_triangle_converse",
          triangle,
          equalAngles: [pair1.angle, pair2.angle],
          dependencies: matchedFact.id ? [matchedFact.id] : [],
          conclusion: `${side1.join("")} = ${side2.join("")}`,
          reason: `三角形${triangle.join("")}で∠${pair1.angle.join("")} = ∠${pair2.angle.join("")} より、2つの角が等しいので二等辺三角形となり、対辺は等しい`,
          rule: "二等辺三角形になる条件",
          highlightSegments: [
            { points: side1, color: "#3B82F6" },
            { points: side2, color: "#14B8A8" }
          ]
        });
      }
    }
  }

  return results;
}

/**
 * 三角形の合同条件判定（根拠ID・共通辺・共通角を正確に追跡）
 */
/**
 * 三角形の合同条件判定（複数の候補から総ステップ数が最短のものを自動選択）
 */
function extractTriangleCongruenceFacts(
  triangles,
  facts,
  rightAngles,
  points,
  getOrCreateCommonSideId,
  getOrCreateCommonAngleId
) {
  const results = [];

  const segUF = new EquivalenceGroup();
  for (const f of facts) {
    if (f.type === "equal_length" && f.segments?.length === 2) {
      segUF.union(
        normalizeSegment(f.segments[0]),
        normalizeSegment(f.segments[1]),
        f.id ? [f.id] : []
      );
    }
  }

  const angUF = new EquivalenceGroup();
  for (const f of facts) {
    if (f.type === "equal_angle" && f.angles?.length === 2) {
      angUF.union(
        normalizeAngle(f.angles[0], points),
        normalizeAngle(f.angles[1], points),
        f.id ? [f.id] : []
      );
    }
  }
  for (const r of rightAngles) {
    if (r.angle?.length === 3) {
      angUF.union(
        normalizeAngle(r.angle, points),
        "CONST_90",
        r.id ? [r.id] : []
      );
    }
  }

  const checkSegEqual = (s1, s2) => {
    const k1 = normalizeSegment(s1);
    const k2 = normalizeSegment(s2);
    if (k1 === k2) return { equal: true, deps: [], pair: [s1, s2], kind: "length" };
    if (segUF.isSame(k1, k2)) {
      return { equal: true, deps: segUF.getReasonIds(k1, k2), pair: [s1, s2], kind: "length" };
    }
    return { equal: false, deps: [] };
  };

  const checkAngEqual = (a1, a2) => {
    const k1 = normalizeAngle(a1, points);
    const k2 = normalizeAngle(a2, points);
    if (k1 === k2) {
      const commonId = getOrCreateCommonAngleId(a1, a2);
      return { equal: true, deps: commonId ? [commonId] : [], pair: [a1, a2], kind: "angle" };
    }
    if (angUF.isSame(k1, k2)) {
      return { equal: true, deps: angUF.getReasonIds(k1, k2), pair: [a1, a2], kind: "angle" };
    }
    return { equal: false, deps: [] };
  };

  const checkRightAngle = (a) => {
    const k = normalizeAngle(a, points);
    if (angUF.isSame(k, "CONST_90")) {
      return { isRight: true, deps: angUF.getReasonIds(k, "CONST_90") };
    }
    return { isRight: false, deps: [] };
  };

  const getPermutations = ([X, Y, Z]) => [
    [X, Y, Z], [X, Z, Y],
    [Y, X, Z], [Y, Z, X],
    [Z, X, Y], [Z, Y, X]
  ];

  const seenCongruence = new Set();

  for (let i = 0; i < triangles.length; i++) {
    for (let j = i + 1; j < triangles.length; j++) {
      const tri1 = triangles[i];
      const [A, B, C] = tri1;
      const sides1 = [[A, B], [B, C], [C, A]];
      const angles1 = [[B, A, C], [A, B, C], [A, C, B]];

      for (const tri2 of getPermutations(triangles[j])) {
        const [D, E, F] = tri2;
        const correspondenceKey = [`${A}-${D}`, `${B}-${E}`, `${C}-${F}`].sort().join("|");
        if (seenCongruence.has(correspondenceKey)) continue;

        const sides2 = [[D, E], [E, F], [F, D]];
        const angles2 = [[E, D, F], [D, E, F], [D, F, E]];

        const sRes = [
          checkSegEqual(sides1[0], sides2[0]),
          checkSegEqual(sides1[1], sides2[1]),
          checkSegEqual(sides1[2], sides2[2])
        ];
        const aRes = [
          checkAngEqual(angles1[0], angles2[0]),
          checkAngEqual(angles1[1], angles2[1]),
          checkAngEqual(angles1[2], angles2[2])
        ];

        // 成立する合同条件の候補をすべて収集
        const candidates = [];

        // 1. 3組の辺 (SSS)
        if (sRes[0].equal && sRes[1].equal && sRes[2].equal) {
          candidates.push({
            conditionName: "3組の辺がそれぞれ等しい",
            usedDeps: [...sRes[0].deps, ...sRes[1].deps, ...sRes[2].deps],
            items: [sRes[0], sRes[1], sRes[2]]
          });
        }

        // 2. 2組の辺とその間の角 (SAS)
        if (sRes[0].equal && sRes[2].equal && aRes[0].equal) {
          candidates.push({
            conditionName: "2組の辺とその間の角がそれぞれ等しい",
            usedDeps: [...sRes[0].deps, ...sRes[2].deps, ...aRes[0].deps],
            items: [sRes[0], sRes[2], aRes[0]]
          });
        }
        if (sRes[0].equal && sRes[1].equal && aRes[1].equal) {
          candidates.push({
            conditionName: "2組の辺とその間の角がそれぞれ等しい",
            usedDeps: [...sRes[0].deps, ...sRes[1].deps, ...aRes[1].deps],
            items: [sRes[0], sRes[1], aRes[1]]
          });
        }
        if (sRes[1].equal && sRes[2].equal && aRes[2].equal) {
          candidates.push({
            conditionName: "2組の辺とその間の角がそれぞれ等しい",
            usedDeps: [...sRes[1].deps, ...sRes[2].deps, ...aRes[2].deps],
            items: [sRes[1], sRes[2], aRes[2]]
          });
        }

        // 3. 1組の辺とその両端の角 (ASA)
        if (sRes[0].equal && aRes[0].equal && aRes[1].equal) {
          candidates.push({
            conditionName: "1組の辺とその両端の角がそれぞれ等しい",
            usedDeps: [...sRes[0].deps, ...aRes[0].deps, ...aRes[1].deps],
            items: [sRes[0], aRes[0], aRes[1]]
          });
        }
        if (sRes[1].equal && aRes[1].equal && aRes[2].equal) {
          candidates.push({
            conditionName: "1組の辺とその両端の角がそれぞれ等しい",
            usedDeps: [...sRes[1].deps, ...aRes[1].deps, ...aRes[2].deps],
            items: [sRes[1], aRes[1], aRes[2]]
          });
        }
        if (sRes[2].equal && aRes[2].equal && aRes[0].equal) {
          candidates.push({
            conditionName: "1組の辺とその両端の角がそれぞれ等しい",
            usedDeps: [...sRes[2].deps, ...aRes[2].deps, ...aRes[0].deps],
            items: [sRes[2], aRes[2], aRes[0]]
          });
        }

        // 4. 直角三角形の合同条件 (RHS / RHA)
        for (let k = 0; k < 3; k++) {
          const r1 = checkRightAngle(angles1[k]);
          const r2 = checkRightAngle(angles2[k]);
          if (r1.isRight && r2.isRight) {
            const hypIdx = (k + 1) % 3;
            const leg1Idx = k;
            const leg2Idx = (k + 2) % 3;
            const acute1Idx = (k + 1) % 3;
            const acute2Idx = (k + 2) % 3;

            if (sRes[hypIdx].equal && sRes[leg1Idx].equal) {
              candidates.push({
                conditionName: "直角三角形の斜辺と他の1辺がそれぞれ等しい",
                usedDeps: [...r1.deps, ...r2.deps, ...sRes[hypIdx].deps, ...sRes[leg1Idx].deps],
                items: [sRes[hypIdx], sRes[leg1Idx]]
              });
            }
            if (sRes[hypIdx].equal && sRes[leg2Idx].equal) {
              candidates.push({
                conditionName: "直角三角形の斜辺と他の1辺がそれぞれ等しい",
                usedDeps: [...r1.deps, ...r2.deps, ...sRes[hypIdx].deps, ...sRes[leg2Idx].deps],
                items: [sRes[hypIdx], sRes[leg2Idx]]
              });
            }
            if (sRes[hypIdx].equal && aRes[acute1Idx].equal) {
              candidates.push({
                conditionName: "直角三角形の斜辺と1つの鋭角がそれぞれ等しい",
                usedDeps: [...r1.deps, ...r2.deps, ...sRes[hypIdx].deps, ...aRes[acute1Idx].deps],
                items: [sRes[hypIdx], aRes[acute1Idx]]
              });
            }
            if (sRes[hypIdx].equal && aRes[acute2Idx].equal) {
              candidates.push({
                conditionName: "直角三角形の斜辺と1つの鋭角がそれぞれ等しい",
                usedDeps: [...r1.deps, ...r2.deps, ...sRes[hypIdx].deps, ...aRes[acute2Idx].deps],
                items: [sRes[hypIdx], aRes[acute2Idx]]
              });
            }
          }
        }

        if (candidates.length === 0) continue;

        // 最も手数が少ない（最短で証明できる）合同条件を1つ選択
        candidates.sort(
          (a, b) => countTotalSteps(a.usedDeps, facts) - countTotalSteps(b.usedDeps, facts)
        );
        const { conditionName, usedDeps, items } = candidates[0];

        // ★追加：三段論法（deps.length >= 2）が必要な条件は中間ステップ化する
        const bridgeEqualities = (items ?? [])
          .filter(it => it.deps && it.deps.length >= 2 && it.pair)
          .map(it =>
            it.kind === "angle"
              ? {
                type: "equal_angle",
                angles: it.pair,
                conclusion: `∠${it.pair[0].join("")} = ∠${it.pair[1].join("")}`,
                reason: "等角関係の推移律より",
                rule: "等角関係の推移律",
                dependencies: it.deps
              }
              : {
                type: "equal_length",
                segments: it.pair,
                conclusion: `${it.pair[0].join("")} = ${it.pair[1].join("")}`,
                reason: "等長関係の推移律より",
                rule: "等長関係の推移律",
                dependencies: it.deps
              }
          );

        seenCongruence.add(correspondenceKey);

        const tri1Str = tri1.join("");
        const tri2Str = tri2.join("");

        const congruenceFact = {
          type: "congruent_triangle",
          triangles: [tri1, tri2],
          conclusion: `△${tri1Str} ≡ △${tri2Str}`,
          reason: `△${tri1Str} と △${tri2Str} において、${conditionName}`,
          rule: "三角形の合同条件",
          dependencies: [...new Set(usedDeps.filter(Boolean))],
          bridgeEqualities,
          highlightSegments: [
            ...sides1.map(pts => ({ points: pts, color: "#3B82F6" })),
            ...sides2.map(pts => ({ points: pts, color: "#14B8A8" }))
          ]
        };

        const derivedFacts = [];

        for (let idx = 0; idx < 3; idx++) {
          if (!sRes[idx].equal) {
            derivedFacts.push({
              type: "equal_length",
              segments: [sides1[idx], sides2[idx]],
              source: "congruent_triangle_property",
              reason: `△${tri1Str} ≡ △${tri2Str} より、合同な図形の対応する辺は等しい`,
              rule: "合同な図形の性質"
            });
          }
        }

        for (let idx = 0; idx < 3; idx++) {
          if (!aRes[idx].equal) {
            derivedFacts.push({
              type: "equal_angle",
              angles: [angles1[idx], angles2[idx]],
              source: "congruent_triangle_property",
              reason: `△${tri1Str} ≡ △${tri2Str} より、合同な図形の対応する角は等しい`,
              rule: "合同な図形の性質"
            });
          }
        }

        results.push({ congruenceFact, derivedFacts });
      }
    }
  }

  return results;
}

/**
 * 三角形の相似条件判定（根拠ID・共通角・2辺の比・派生角を正確に追跡）
 */
function extractTriangleSimilarityFacts(
  triangles,
  facts,
  rightAngles,
  points,
  getOrCreateCommonAngleId
) {
  const results = [];

  const segUF = new EquivalenceGroup();
  for (const f of facts) {
    if (f.type === "equal_length" && f.segments?.length === 2) {
      segUF.union(
        normalizeSegment(f.segments[0]),
        normalizeSegment(f.segments[1]),
        f.id ? [f.id] : []
      );
    }
  }

  const angUF = new EquivalenceGroup();
  for (const f of facts) {
    if (f.type === "equal_angle" && f.angles?.length === 2) {
      angUF.union(
        normalizeAngle(f.angles[0], points),
        normalizeAngle(f.angles[1], points),
        f.id ? [f.id] : []
      );
    }
  }
  for (const r of rightAngles) {
    if (r.angle?.length === 3) {
      angUF.union(
        normalizeAngle(r.angle, points),
        "CONST_90",
        r.id ? [r.id] : []
      );
    }
  }

  const congruentKeys = new Set();
  for (const f of facts) {
    if (f.type === "congruent_triangle" && f.triangles?.length === 2) {
      const [[A, B, C], [D, E, F]] = f.triangles;
      congruentKeys.add([`${A}-${D}`, `${B}-${E}`, `${C}-${F}`].sort().join("|"));
    }
  }

  const checkSegEqual = (s1, s2) => {
    const k1 = normalizeSegment(s1);
    const k2 = normalizeSegment(s2);
    if (k1 === k2) return { equal: true, deps: [], pair: [s1, s2], kind: "length" };
    if (segUF.isSame(k1, k2)) {
      return { equal: true, deps: segUF.getReasonIds(k1, k2), pair: [s1, s2], kind: "length" };
    }
    return { equal: false, deps: [] };
  };

  const checkAngEqual = (a1, a2) => {
    const k1 = normalizeAngle(a1, points);
    const k2 = normalizeAngle(a2, points);
    if (k1 === k2) {
      const commonId = getOrCreateCommonAngleId(a1, a2);
      return { equal: true, deps: commonId ? [commonId] : [], pair: [a1, a2], kind: "angle" };
    }
    if (angUF.isSame(k1, k2)) {
      return { equal: true, deps: angUF.getReasonIds(k1, k2), pair: [a1, a2], kind: "angle" };
    }
    return { equal: false, deps: [] };
  };


  const getPermutations = ([X, Y, Z]) => [
    [X, Y, Z], [X, Z, Y],
    [Y, X, Z], [Y, Z, X],
    [Z, X, Y], [Z, Y, X]
  ];

  const seenSimilarity = new Set();

  for (let i = 0; i < triangles.length; i++) {
    for (let j = i + 1; j < triangles.length; j++) {
      const tri1 = triangles[i];
      const [A, B, C] = tri1;
      const sides1 = [[A, B], [B, C], [C, A]];
      const angles1 = [[B, A, C], [A, B, C], [A, C, B]];

      for (const tri2 of getPermutations(triangles[j])) {
        const [D, E, F] = tri2;
        const correspondenceKey = [`${A}-${D}`, `${B}-${E}`, `${C}-${F}`].sort().join("|");

        if (congruentKeys.has(correspondenceKey)) continue;
        if (seenSimilarity.has(correspondenceKey)) continue;

        const sides2 = [[D, E], [E, F], [F, D]];
        const angles2 = [[E, D, F], [D, E, F], [D, F, E]];

        const aRes = [
          checkAngEqual(angles1[0], angles2[0]),
          checkAngEqual(angles1[1], angles2[1]),
          checkAngEqual(angles1[2], angles2[2])
        ];

        // 成立する相似条件の候補をすべて収集
        const candidates = [];

        // 1. 2組の角がそれぞれ等しい
        const anglePairs = [[0, 1], [1, 2], [0, 2]];
        for (const [idx1, idx2] of anglePairs) {
          if (aRes[idx1].equal && aRes[idx2].equal) {
            candidates.push({
              conditionName: "2組の角がそれぞれ等しい",
              extraReason: "",
              usedDeps: [...aRes[idx1].deps, ...aRes[idx2].deps],
              items: [aRes[idx1], aRes[idx2]] // ★追加
            });
          }
        }

        // 2. 2組の辺の比とその間の角がそれぞれ等しい
        const vertexConfigs = [
          { vIdx: 0, sIdx1: 0, sIdx2: 2 },
          { vIdx: 1, sIdx1: 0, sIdx2: 1 },
          { vIdx: 2, sIdx1: 1, sIdx2: 2 }
        ];

        for (const { vIdx, sIdx1, sIdx2 } of vertexConfigs) {
          if (!aRes[vIdx].equal) continue;
          const seg1Res = checkSegEqual(sides1[sIdx1], sides1[sIdx2]);
          const seg2Res = checkSegEqual(sides2[sIdx1], sides2[sIdx2]);

          if (seg1Res.equal && seg2Res.equal) {
            const s1_a = sides1[sIdx1].join("");
            const s1_b = sides1[sIdx2].join("");
            const s2_a = sides2[sIdx1].join("");
            const s2_b = sides2[sIdx2].join("");

            candidates.push({
              conditionName: "2組の辺の比とその間の角がそれぞれ等しい",
              extraReason: `（${s1_a}=${s1_b}、${s2_a}=${s2_b} より ${s1_a}:${s2_a} = ${s1_b}:${s2_b}）`,
              usedDeps: [...aRes[vIdx].deps, ...seg1Res.deps, ...seg2Res.deps],
              items: [aRes[vIdx], seg1Res, seg2Res] // ★追加
            });
          }
        }

        if (candidates.length === 0) continue;

        // 最も手数が少ない（最短で証明できる）相似条件を1つ選択
        candidates.sort(
          (a, b) => countTotalSteps(a.usedDeps, facts) - countTotalSteps(b.usedDeps, facts)
        );
        const { conditionName, extraReason, usedDeps, items } = candidates[0];

        // ★追加：三段論法（deps.length >= 2）が必要な条件は中間ステップ化する
        const bridgeEqualities = (items ?? [])
          .filter(it => it.deps && it.deps.length >= 2 && it.pair)
          .map(it =>
            it.kind === "angle"
              ? {
                type: "equal_angle",
                angles: it.pair,
                conclusion: `∠${it.pair[0].join("")} = ∠${it.pair[1].join("")}`,
                reason: "等角関係の推移律より",
                rule: "等角関係の推移律",
                dependencies: it.deps
              }
              : {
                type: "equal_length",
                segments: it.pair,
                conclusion: `${it.pair[0].join("")} = ${it.pair[1].join("")}`,
                reason: "等長関係の推移律より",
                rule: "等長関係の推移律",
                dependencies: it.deps
              }
          );

        seenSimilarity.add(correspondenceKey);

        const tri1Str = tri1.join("");
        const tri2Str = tri2.join("");

        const similarityFact = {
          type: "similar_triangle",
          triangles: [tri1, tri2],
          conclusion: `△${tri1Str} ∽ △${tri2Str}`,
          reason: `△${tri1Str} と △${tri2Str} において、${conditionName}${extraReason}`,
          rule: "三角形の相似条件",
          dependencies: [...new Set(usedDeps.filter(Boolean))],
          bridgeEqualities, // ★追加
          highlightSegments: [
            ...sides1.map(pts => ({ points: pts, color: "#3B82F6" })),
            ...sides2.map(pts => ({ points: pts, color: "#14B8A8" }))
          ]
        };


        const derivedFacts = [];
        for (let idx = 0; idx < 3; idx++) {
          if (!aRes[idx].equal) {
            derivedFacts.push({
              type: "equal_angle",
              angles: [angles1[idx], angles2[idx]],
              source: "similar_triangle_property",
              reason: `△${tri1Str} ∽ △${tri2Str} より、相似な図形の対応する角は等しい`,
              rule: "相似な図形の性質"
            });
          }
        }

        results.push({ similarityFact, derivedFacts });
      }
    }
  }

  return results;
}

// 三角形の内角の和から推論結果を生成
function extractTriangleAngleSumResults(triangles, points) {
  const results = [];
  const seen = new Set();

  for (const [A, B, C] of triangles) {
    const angles = [
      [B, A, C],
      [C, B, A],
      [A, C, B]
    ];

    const angleKeys = angles.map(angle => normalizeAngle(angle, points)).sort();
    const key = angleKeys.join("|");

    if (seen.has(key)) continue;
    seen.add(key);

    results.push({
      type: "triangle_angle_sum",
      triangle: [A, B, C],
      angles,
      conclusion: `∠${B}${A}${C} + ∠${C}${B}${A} + ∠${A}${C}${B} = 180°`,
      reason: `三角形${A}${B}${C}の内角の和は180°`,
      rule: "三角形の内角の和",
      highlightSegments: [
        { points: [A, B], theme: "primary" },
        { points: [B, C], theme: "primary" },
        { points: [C, A], theme: "primary" }
      ],
      highlightAngles: angles.map(angle => ({
        points: angle,
        theme: "primary"
      }))
    });
  }

  return results;
}

// 三角形の外角定理から推論結果を生成
function extractTriangleExteriorAngleResults(triangles, geometry, points) {
  const results = [];
  const seen = new Set();

  for (const triangle of triangles) {
    for (let i = 0; i < 3; i++) {
      const A = triangle[i];
      const B = triangle[(i + 1) % 3];
      const C = triangle[(i + 2) % 3];

      for (const D of Object.keys(points)) {
        if (D === A || D === B || D === C) continue;
        if (!isPointOnLine(points[A], points[B], points[D])) continue;
        if (!isPointOnSegment(points[A], points[D], points[B])) continue;
        if (isPointOnSegment(points[A], points[B], points[D])) continue;
        if (!isSegmentDrawn(B, D, geometry, points)) continue;

        const exteriorAngle = [C, B, D];
        const remoteAngles = [
          [B, A, C],
          [A, C, B]
        ];

        const key = JSON.stringify([
          normalizeAngle(exteriorAngle, points),
          ...remoteAngles.map(angle => normalizeAngle(angle, points)).sort()
        ]);

        if (seen.has(key)) continue;
        seen.add(key);

        results.push({
          type: "triangle_exterior_angle_sum",
          triangle,
          exteriorAngle,
          remoteAngles,
          extensionPoint: D,
          conclusion: `∠${exteriorAngle.join("")} = ∠${remoteAngles[0].join("")} + ∠${remoteAngles[1].join("")}`,
          reason: `三角形${triangle.join("")}の外角は、隣り合わない2つの内角の和に等しい`,
          rule: "三角形の外角定理",
          highlightSegments: [
            { points: [A, B], theme: "primary" },
            { points: [B, C], theme: "primary" },
            { points: [C, A], theme: "primary" },
            { points: [B, D], theme: "secondary" }
          ]
        });
      }
    }
  }

  return results;
}

// 直線上の角の和（平角・補角）は180°を抽出
function extractStraightAngleResults(geometry, points) {
  const results = [];
  const seen = new Set();
  const raysByVertex = new Map();

  // 描画されている線分と、点の定義に含まれる直線から頂点ごとの半直線を収集
  const raySegments = [...(geometry.segments ?? [])];
  for (const data of Object.values(geometry.points ?? {})) {
    if (Array.isArray(data.line) && data.line.length === 2) {
      raySegments.push(data.line);
    }
  }

  for (const [A, B] of raySegments) {
    const pA = points[A];
    const pB = points[B];
    if (!pA || !pB) continue;

    const dx = pB.x - pA.x;
    const dy = pB.y - pA.y;
    const lenSq = dx * dx + dy * dy;
    if (lenSq <= EPSILON) continue;

    const ptsOnSeg = Object.entries(points)
      .filter(([, P]) => isPointOnLine(pA, pB, P) && isPointOnSegment(pA, pB, P))
      .map(([id, P]) => ({
        id,
        t: ((P.x - pA.x) * dx + (P.y - pA.y) * dy) / lenSq
      }))
      .sort((a, b) => a.t - b.t);

    for (let i = 0; i < ptsOnSeg.length; i++) {
      const V = ptsOnSeg[i].id;
      if (!raysByVertex.has(V)) {
        raysByVertex.set(V, new Set());
      }
      if (i > 0) raysByVertex.get(V).add(ptsOnSeg[i - 1].id);
      if (i < ptsOnSeg.length - 1) raysByVertex.get(V).add(ptsOnSeg[i + 1].id);
    }
  }

  for (const [V, endpoints] of raysByVertex) {
    const vertex = points[V];
    if (!vertex) continue;

    const rays = [];
    for (const E of endpoints) {
      const P = points[E];
      if (!P) continue;

      const dx = P.x - vertex.x;
      const dy = P.y - vertex.y;
      if (Math.hypot(dx, dy) <= EPSILON) continue;

      let direction = Math.atan2(dy, dx);
      if (direction < 0) direction += Math.PI * 2;

      const rayId = normalizeRay(V, E, points);
      if (rays.some(ray => ray.id === rayId)) continue;

      rays.push({ id: rayId, direction });
    }

    if (rays.length < 3) continue;
    rays.sort((a, b) => a.direction - b.direction);

    const n = rays.length;
    for (let i = 0; i < n; i++) {
      const ray1 = rays[i];

      for (let step = 2; step < n; step++) {
        const j = (i + step) % n;
        const ray2 = rays[j];

        let totalSweep = ray2.direction - ray1.direction;
        if (totalSweep < 0) totalSweep += Math.PI * 2;

        // ちょうど180°（一直線）になるペアのみを対象にする
        if (Math.abs(totalSweep - Math.PI) > RAY_DIRECTION_EPSILON) continue;

        const middleRays = [];
        let validRange = true;
        let prevSweep = 0;

        for (let s = 1; s < step; s++) {
          const currRay = rays[(i + s) % n];
          let sweep = currRay.direction - ray1.direction;
          if (sweep < 0) sweep += Math.PI * 2;

          if (sweep <= prevSweep + EPSILON || sweep >= totalSweep - EPSILON) {
            validRange = false;
            break;
          }

          middleRays.push(currRay);
          prevSweep = sweep;
        }

        if (!validRange || middleRays.length === 0) continue;

        const m = middleRays.length;
        const totalCombinations = 1 << m;

        for (let mask = 1; mask < totalCombinations; mask++) {
          const selectedMiddle = [];
          for (let bit = 0; bit < m; bit++) {
            if ((mask & (1 << bit)) !== 0) {
              selectedMiddle.push(middleRays[bit]);
            }
          }

          const chainRays = [ray1, ...selectedMiddle, ray2];
          const subAngles = [];
          for (let k = 0; k < chainRays.length - 1; k++) {
            subAngles.push([chainRays[k].id, V, chainRays[k + 1].id]);
          }

          // 同じ角の組み合わせの重複を防止
          const key = `${V}|${subAngles.map(ang => normalizeAngle(ang, points)).sort().join("+")}`;
          if (seen.has(key)) continue;
          seen.add(key);

          const highlightAngles = subAngles.map((angle, index) => ({
            points: angle,
            theme: index % 2 === 1 ? "secondary" : "primary"
          }));

          results.push({
            type: "straight_angle_sum",
            angles: subAngles,
            linePoints: [ray1.id, V, ray2.id],
            conclusion: `${subAngles.map(ang => `∠${ang.join("")}`).join(" + ")} = 180°`,
            reason: `点 ${ray1.id}、${V}、${ray2.id} は一直線上にあるため、角の和は180°`,
            rule: "一直線の角（補角）",
            highlightSegments: [
              { points: [ray1.id, ray2.id], theme: "primary" }
            ],
            highlightAngles
          });
        }
      }
    }
  }

  return results;
}


// 角の加法を抽出
function extractAngleAdditionResults(geometry, points) {
  const results = [];
  const seen = new Set();
  const raysByVertex = new Map();

  const raySegments = [...(geometry.segments ?? [])];

  for (const data of Object.values(geometry.points ?? {})) {
    if (Array.isArray(data.line) && data.line.length === 2) {
      raySegments.push(data.line);
    }
  }

  for (const [A, B] of raySegments) {
    const pA = points[A];
    const pB = points[B];
    if (!pA || !pB) continue;

    const dx = pB.x - pA.x;
    const dy = pB.y - pA.y;
    const lenSq = dx * dx + dy * dy;
    if (lenSq <= EPSILON) continue;

    const ptsOnSeg = Object.entries(points)
      .filter(([, P]) => isPointOnLine(pA, pB, P) && isPointOnSegment(pA, pB, P))
      .map(([id, P]) => ({
        id,
        t: ((P.x - pA.x) * dx + (P.y - pA.y) * dy) / lenSq
      }))
      .sort((a, b) => a.t - b.t);

    for (let i = 0; i < ptsOnSeg.length; i++) {
      const V = ptsOnSeg[i].id;
      if (!raysByVertex.has(V)) {
        raysByVertex.set(V, new Set());
      }
      if (i > 0) raysByVertex.get(V).add(ptsOnSeg[i - 1].id);
      if (i < ptsOnSeg.length - 1) raysByVertex.get(V).add(ptsOnSeg[i + 1].id);
    }
  }

  for (const [V, endpoints] of raysByVertex) {
    const vertex = points[V];
    if (!vertex) continue;

    const rays = [];
    for (const E of endpoints) {
      const P = points[E];
      if (!P) continue;

      const dx = P.x - vertex.x;
      const dy = P.y - vertex.y;
      if (Math.hypot(dx, dy) <= EPSILON) continue;

      let direction = Math.atan2(dy, dx);
      if (direction < 0) direction += Math.PI * 2;

      const rayId = normalizeRay(V, E, points);
      if (rays.some(ray => ray.id === rayId)) continue;

      rays.push({ id: rayId, direction });
    }

    if (rays.length < 3) continue;
    rays.sort((a, b) => a.direction - b.direction);

    const n = rays.length;
    for (let i = 0; i < n; i++) {
      const ray1 = rays[i];

      for (let step = 2; step < n; step++) {
        const j = (i + step) % n;
        const ray2 = rays[j];

        let totalSweep = ray2.direction - ray1.direction;
        if (totalSweep < 0) totalSweep += Math.PI * 2;
        if (totalSweep > Math.PI + EPSILON) continue;

        const middleRays = [];
        let validRange = true;
        let prevSweep = 0;

        for (let s = 1; s < step; s++) {
          const currRay = rays[(i + s) % n];
          let sweep = currRay.direction - ray1.direction;
          if (sweep < 0) sweep += Math.PI * 2;

          if (sweep <= prevSweep + EPSILON || sweep >= totalSweep - EPSILON) {
            validRange = false;
            break;
          }

          middleRays.push(currRay);
          prevSweep = sweep;
        }

        if (!validRange || middleRays.length === 0) continue;
        if (middleRays.length > 1) continue;

        const m = middleRays.length;
        const totalCombinations = 1 << m;

        for (let mask = 1; mask < totalCombinations; mask++) {
          const selectedMiddle = [];
          for (let bit = 0; bit < m; bit++) {
            if ((mask & (1 << bit)) !== 0) {
              selectedMiddle.push(middleRays[bit]);
            }
          }

          const chainRays = [ray1, ...selectedMiddle, ray2];
          const subAngles = [];
          for (let k = 0; k < chainRays.length - 1; k++) {
            subAngles.push([chainRays[k].id, V, chainRays[k + 1].id]);
          }

          const wholeAngle = [ray1.id, V, ray2.id];
          const key = JSON.stringify([
            ...subAngles.map(ang => normalizeAngle(ang, points)),
            normalizeAngle(wholeAngle, points)
          ]);

          if (seen.has(key)) continue;
          seen.add(key);

          const middleRayIds = selectedMiddle.map(r => r.id).join("、");
          const highlightAngles = subAngles.map((angle, index) => ({
            points: angle,
            theme: index === 1 ? "secondary" : "primary"
          }));

          results.push({
            type: "angle_addition",
            angles: [...subAngles, wholeAngle],
            conclusion: `${subAngles.map(ang => `∠${ang.join("")}`).join(" + ")} = ∠${wholeAngle.join("")}`,
            reason: `半直線 ${middleRayIds} が ∠${wholeAngle.join("")} の内部にある`,
            rule: "角の加法",
            highlightAngles
          });
        }
      }
    }
  }

  return results;
}

// 円の半径による等長関係を抽出（直径事実のIDを正しく引き継ぐ）
function extractRadiusEqualityFacts(geometry, points, facts) {
  const newFacts = [];
  const seen = new Set();

  const circlePointTypes = new Set([
    "on_circle", "opposite_on_circle", "angle_bisector_on_circle",
    "equal_angle_special_on_circle", "equal_angle_on_circle",
    "equal_distance_on_circle", "equal_arc_on_circle",
    "parallel_on_circle", "line_circle_second_intersection",
    "dynamic_on_arc"
  ]);

  const segmentSet = new Set(
    (geometry.segments ?? []).map(segment => normalizeSegment(segment))
  );

  // circleId -> Map<pointId, Set<depId>>
  const radiiByCircle = new Map();

  const addRadius = (circleId, pointId, depId = null) => {
    const O = geometry.circles?.[circleId]?.center;
    if (!O || !points[O] || !points[pointId]) return;

    if (!radiiByCircle.has(circleId)) {
      radiiByCircle.set(circleId, new Map());
    }
    const pointMap = radiiByCircle.get(circleId);
    if (!pointMap.has(pointId)) {
      pointMap.set(pointId, new Set());
    }
    if (depId) {
      pointMap.get(pointId).add(depId);
    }
  };

  for (const [circleId, circleData] of Object.entries(geometry.circles ?? {})) {
    const O = circleData.center;
    if (!O || !points[O]) continue;

    for (const [pointId, data] of Object.entries(geometry.points ?? {})) {
      if (
        circlePointTypes.has(data.type) &&
        data.circle === circleId &&
        points[pointId] &&
        segmentSet.has(normalizeSegment([O, pointId]))
      ) {
        addRadius(circleId, pointId);
      }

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

  for (const fact of facts) {
    if (fact.type !== "diameter") continue;
    const O = fact.center;
    const [C, D] = fact.segment;
    if (!O || !points[O] || !points[C] || !points[D]) continue;

    addRadius(fact.circle, C, fact.id);
    addRadius(fact.circle, D, fact.id);
  }

  for (const [circleId, pointMap] of radiiByCircle) {
    const O = geometry.circles[circleId].center;
    const radiusEntries = [...pointMap.entries()];

    for (let i = 0; i < radiusEntries.length; i++) {
      for (let j = i + 1; j < radiusEntries.length; j++) {
        const [A, depsA] = radiusEntries[i];
        const [B, depsB] = radiusEntries[j];

        const key = normalizeEqualLength([[O, A], [O, B]]);
        if (seen.has(key)) continue;
        seen.add(key);

        newFacts.push({
          type: "equal_length",
          segments: [[O, A], [O, B]],
          source: "radius_equality",
          circle: circleId,
          dependencies: [...new Set([...depsA, ...depsB])]
        });
      }
    }
  }

  return newFacts;
}

// 直径の事実から推論結果を生成（元のfact.idとdependenciesを維持）
function extractDiameterResults(facts) {
  const results = [];
  const seen = new Set();

  for (const fact of facts) {
    if (fact.type !== "diameter") continue;

    const segment = fact.segment;
    const key = JSON.stringify([fact.circle, normalizeSegment(segment)]);

    if (seen.has(key)) continue;
    seen.add(key);

    results.push({
      id: fact.id,
      numericId: fact.numericId,
      dependencies: fact.dependencies ?? [],
      type: "diameter",
      circle: fact.circle,
      segment,
      conclusion: `${segment.join("")} は ${convertCircle(fact.circle)} の直径`,
      reason: `${fact.point} の構築定義より、${segment.join("")} は直径`,
      rule: "直径の定義",
      highlightSegments: [{ points: segment, color: "#3B82F6" }]
    });
  }

  return results;
}

// 直径に対する円周角は90°を抽出（元のdiameterのfact.idを根拠に設定）
function extractDiameterRightAngleResults(geometry, points, facts) {
  const results = [];
  const segmentSet = new Set(
    (geometry.segments ?? []).map(segment => normalizeSegment(segment))
  );
  const seen = new Set();

  const circlePointTypes = new Set([
    "on_circle", "opposite_on_circle", "angle_bisector_on_circle",
    "equal_angle_special_on_circle", "equal_angle_on_circle",
    "equal_distance_on_circle", "equal_arc_on_circle",
    "parallel_on_circle", "line_circle_second_intersection",
    "dynamic_on_arc"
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

  for (const fact of facts) {
    if (fact.type !== "diameter") continue;

    const [A, B] = fact.segment;
    const circleId = fact.circle;
    const ids = circlePoints.get(circleId);

    if (!ids || !points[A] || !points[B]) continue;

    for (const C of ids) {
      if (C === A || C === B || !points[C]) continue;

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
        dependencies: fact.id ? [fact.id] : [],
        conclusion: `∠${A}${C}${B} = 90°`,
        reason: `${A}${B} は直径なので、直径に対する円周角は90°`,
        rule: "直径に対する円周角",
        highlightSegments: [
          { points: [A, C], theme: "primary" },
          { points: [B, C], theme: "primary" },
          { points: [A, B], theme: "secondary" }
        ],
        highlightArcs: [],
        highlightAngles: []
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
    if (!Array.isArray(segments) || segments.length !== 2) continue;

    const triKey = fact.triangle ? [...fact.triangle].sort().join("") : "";
    const key = `${normalizeEqualLength(segments)}|${fact.source ?? ""}|${fact.rule ?? ""}|${triKey}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const [segment1, segment2] = segments;
    let reason;

    if (
      fact.source === "equal_distance_on_circle" ||
      fact.source === "equal_distance_on_line" ||
      fact.source === "equal_distance_on_segment"
    ) {
      reason = `${fact.point} の構築定義より、${segment1.join("")} = ${segment2.join("")}`;
    } else if (fact.source === "condition") {
      reason = `設定条件より、${segment1.join("")} = ${segment2.join("")}`;
    } else if (fact.source === "radius_equality") {
      reason = `${convertCircle(fact.circle)} の半径はすべて等しい`;
    } else {
      reason = "等長関係の定義より";
    }



    reason = fact.reason ?? reason;

    results.push({
      type: "equal_length",
      source: fact.source,
      segments,
      triangle: fact.triangle,
      equalAngles: fact.equalAngles,
      conclusion: `${segment1.join("")} = ${segment2.join("")}`,
      reason,
      rule: fact.rule ?? (fact.source === "radius_equality" ? "円の半径" : "等長関係"),
      highlightSegments: [
        { points: segment1, color: "#3B82F6" },
        { points: segment2, color: "#14B8A8" }
      ]
    });
  }

  return results;
}

// ========================================
// 対頂角・円周角の抽出
// ========================================

function extractVerticalAngleFacts(geometry, points) {
  const facts = [];
  const lineGroups = new Map();

  for (const segment of geometry.segments ?? []) {
    const [AId, BId] = segment;
    const A = points[AId];
    const B = points[BId];

    if (!A || !B) continue;
    if (Math.hypot(B.x - A.x, B.y - A.y) <= EPSILON) continue;

    const lineKey = normalizeLine(segment, points);
    if (!lineGroups.has(lineKey)) {
      lineGroups.set(lineKey, {
        representative: JSON.parse(lineKey),
        sourceSegments: []
      });
    }
    lineGroups.get(lineKey).sourceSegments.push(segment);
  }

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
        t: ((P.x - A.x) * dx + (P.y - A.y) * dy) / lengthSquared
      }))
      .sort((p, q) => p.t - q.t);

    lines.push({
      key: lineKey,
      points: linePoints.map(p => p.id),
      sourceSegments: group.sourceSegments
    });
  }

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

    const rays = [];
    for (const candidate of candidates) {
      const ux = candidate.dx / candidate.distance;
      const uy = candidate.dy / candidate.distance;

      const existing = rays.find(ray => {
        const cross = ux * ray.uy - uy * ray.ux;
        const dot = ux * ray.ux + uy * ray.uy;
        return Math.abs(cross) <= RAY_DIRECTION_EPSILON && dot > 0;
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
        (Math.abs(candidate.distance - existing.distance) <= EPSILON && candidate.id < existing.id)
      ) {
        existing.id = candidate.id;
        existing.distance = candidate.distance;
      }
    }

    for (let i = 0; i < rays.length; i++) {
      for (let j = i + 1; j < rays.length; j++) {
        const dot = rays[i].ux * rays[j].ux + rays[i].uy * rays[j].uy;
        if (dot < -1 + RAY_DIRECTION_EPSILON) {
          return [rays[i].id, rays[j].id];
        }
      }
    }

    return null;
  }

  const seen = new Set();

  for (let i = 0; i < lines.length; i++) {
    for (let j = i + 1; j < lines.length; j++) {
      const line1 = lines[i];
      const line2 = lines[j];
      const commonPoints = line1.points.filter(id => line2.points.includes(id));

      for (const vertexId of commonPoints) {
        const pair1 = getOppositeRayPair(line1, vertexId);
        const pair2 = getOppositeRayPair(line2, vertexId);
        if (!pair1 || !pair2) continue;

        const [A, B] = pair1;
        const [C, D] = pair2;

        const anglePairs = [
          [[A, vertexId, C], [B, vertexId, D]],
          [[A, vertexId, D], [B, vertexId, C]]
        ];

        for (const angles of anglePairs) {
          const key = normalizeEqualAnglePair(angles, points);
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

function extractInscribedAngleTheorem1Facts(geometry, points) {
  const facts = [];
  const circlePointTypes = new Set([
    "on_circle", "opposite_on_circle", "angle_bisector_on_circle",
    "equal_angle_special_on_circle", "equal_angle_on_circle",
    "equal_distance_on_circle", "equal_arc_on_circle",
    "parallel_on_circle", "line_circle_second_intersection",
    "dynamic_on_arc"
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

  const segmentSet = new Set((geometry.segments ?? []).map(normalizeSegment));
  const hasSegment = (A, B) => segmentSet.has(normalizeSegment([A, B]));

  const sideOfLine = (A, B, P) => {
    const cross = (B.x - A.x) * (P.y - A.y) - (B.y - A.y) * (P.x - A.x);
    return Math.abs(cross) <= EPSILON ? 0 : Math.sign(cross);
  };

  for (const [circleId, pointSet] of circlePoints) {
    const ids = [...pointSet];

    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        const A = ids[i];
        const B = ids[j];
        const candidates = ids.filter(P => P !== A && P !== B);

        for (let k = 0; k < candidates.length; k++) {
          for (let l = k + 1; l < candidates.length; l++) {
            const C = candidates[k];
            const D = candidates[l];

            if (
              !hasSegment(A, C) ||
              !hasSegment(B, C) ||
              !hasSegment(A, D) ||
              !hasSegment(B, D)
            ) {
              continue;
            }

            const sideC = sideOfLine(points[A], points[B], points[C]);
            const sideD = sideOfLine(points[A], points[B], points[D]);

            if (sideC === 0 || sideD === 0 || sideC !== sideD) continue;

            facts.push({
              type: "equal_angle",
              angles: [[A, C, B], [A, D, B]],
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

// 等しい弧に対する円周角は等しい（元のequal_arc事実のIDを根拠に設定）
function extractEqualArcInscribedAngleFacts(geometry, points, facts) {
  const results = [];
  const circlePointTypes = new Set([
    "on_circle", "opposite_on_circle", "angle_bisector_on_circle",
    "equal_angle_special_on_circle", "equal_angle_on_circle",
    "equal_distance_on_circle", "equal_arc_on_circle",
    "parallel_on_circle", "line_circle_second_intersection",
    "dynamic_on_arc"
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

  const segmentSet = new Set((geometry.segments ?? []).map(normalizeSegment));
  const hasSegment = (A, B) => segmentSet.has(normalizeSegment([A, B]));
  const equalArcFacts = facts.filter(fact => fact.type === "equal_arc");
  const seen = new Set();

  for (const fact of equalArcFacts) {
    // ▼ ここからが抜けていた変数定義です
    const [arc1, arc2] = fact.arcs;
    if (arc1.circle !== arc2.circle) continue;

    const circleId = arc1.circle;
    const pointSet = circlePoints.get(circleId);
    if (!pointSet) continue;

    const [A, B] = arc1.points;
    const [C, D] = arc2.points;

    if (!points[A] || !points[B] || !points[C] || !points[D]) continue;
    // ▲ ここまで

    // 中心Oを基準に、頂点Pが「短い方の弧ABの反対側（正しい円周角側）」にあるか判定するヘルパー
    const circleData = geometry.circles?.[circleId];
    const O = circleData ? points[circleData.center] : null;

    const isValidInscribedVertex = (X, Y, P) => {
      if (!O || !points[X] || !points[Y] || !points[P]) return true;
      const pX = points[X];
      const pY = points[Y];
      const pP = points[P];

      const cross = (u, v, w) => (v.x - u.x) * (w.y - u.y) - (v.y - u.y) * (w.x - u.x);
      const sideO = cross(pX, pY, O);
      const sideP = cross(pX, pY, pP);

      if (Math.abs(sideO) <= EPSILON) return true;
      return sideO * sideP > 0;
    };

    const vertexCandidates1 = [...pointSet].filter(
      P =>
        P !== A &&
        P !== B &&
        hasSegment(A, P) &&
        hasSegment(B, P) &&
        isValidInscribedVertex(A, B, P)
    );
    const vertexCandidates2 = [...pointSet].filter(
      P =>
        P !== C &&
        P !== D &&
        hasSegment(C, P) &&
        hasSegment(D, P) &&
        isValidInscribedVertex(C, D, P)
    );

    for (const P of vertexCandidates1) {
      for (const Q of vertexCandidates2) {
        if (P === Q && A === C && B === D) continue;

        const angle1 = [A, P, B];
        const angle2 = [C, Q, D];

        const angleKey = angle =>
          `${angle[1]}|${[angle[0], angle[2]].sort().join("|")}`;

        const key = [circleId, angleKey(angle1), angleKey(angle2)].sort().join("||");
        if (seen.has(key)) continue;
        seen.add(key);

        results.push({
          type: "equal_angle",
          angles: [angle1, angle2],
          source: "equal_arc_inscribed_angle",
          arcs: [arc1.points, arc2.points],
          circle: circleId,
          dependencies: fact.id ? [fact.id] : []
        });
      }
    }
  }

  return results;
}


function extractInscribedAngleTheorem2Facts(geometry, points) {
  const facts = [];
  const circlePointTypes = new Set([
    "on_circle", "opposite_on_circle", "angle_bisector_on_circle",
    "equal_angle_special_on_circle", "equal_angle_on_circle",
    "equal_distance_on_circle", "equal_arc_on_circle",
    "parallel_on_circle", "line_circle_second_intersection",
    "dynamic_on_arc"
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
    const cross = (B.x - A.x) * (P.y - A.y) - (B.y - A.y) * (P.x - A.x);
    return Math.abs(cross) <= EPSILON ? 0 : Math.sign(cross);
  };

  const seen = new Set();

  for (const [circleId, pointSet] of circlePoints) {
    const circleData = geometry.circles?.[circleId];
    const O = circleData?.center;
    if (!O || !points[O]) continue;

    const ids = [...pointSet];

    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        const A = ids[i];
        const B = ids[j];

        if (!hasSegment(O, A) || !hasSegment(O, B)) continue;

        const sideO = sideOfLine(points[A], points[B], points[O]);
        if (!sideO) continue;

        for (const C of ids) {
          if (C === A || C === B || !hasSegment(A, C) || !hasSegment(B, C)) continue;

          const sideC = sideOfLine(points[A], points[B], points[C]);
          if (!sideC || sideC !== sideO) continue;

          const key = [circleId, ...[A, B].sort(), C].join("|");
          if (seen.has(key)) continue;
          seen.add(key);

          facts.push({
            type: "angle_relation",
            relation: "double_angle",
            angles: [[A, O, B], [A, C, B]],
            source: "inscribed_angle_theorem_2",
            circle: circleId,
            chord: [A, B]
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
    ) {
      continue;
    }

    const key = `${fact.circle}|${fact.chord.slice().sort().join("")}|${fact.angles[1][1]}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const [central, inscribed] = fact.angles;

    results.push({
      type: "angle_relation",
      angles: fact.angles,
      chord: fact.chord,
      dependencies: fact.id ? [fact.id] : [],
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
// 平行線の錯角・同位角（平行線の fact.id を確実に紐付け）
// ========================================

function extractAlternateAngleFacts(geometry, points, facts) {
  const results = [];
  const seen = new Set();
  const lineKey = line => normalizeLine(line, points);

  const intersectionDefs = Object.entries(geometry.points ?? {}).filter(
    ([, data]) => data.type === "intersection"
  );

  for (const fact of facts) {
    if (fact.type !== "parallel" || !Array.isArray(fact.lines) || fact.lines.length !== 2) {
      continue;
    }

    const parallelDeps = fact.id ? [fact.id] : [];
    const [line1, line2] = fact.lines;
    const key1 = lineKey(line1);
    const key2 = lineKey(line2);

    // 1. 交点と横断線の組を探す
    for (let i = 0; i < intersectionDefs.length; i++) {
      for (let j = i + 1; j < intersectionDefs.length; j++) {
        const [G, dataG] = intersectionDefs[i];
        const [H, dataH] = intersectionDefs[j];

        const linesG = [dataG.line1, dataG.line2];
        const linesH = [dataH.line1, dataH.line2];

        if (!linesG.every(Array.isArray) || !linesH.every(Array.isArray)) continue;

        const GOnLine1 = linesG.some(line => lineKey(line) === key1);
        const HOnLine2 = linesH.some(line => lineKey(line) === key2);
        if (!GOnLine1 || !HOnLine2) continue;

        const transversalG = linesG.find(line => lineKey(line) !== key1 && lineKey(line) !== key2);
        const transversalH = linesH.find(line => lineKey(line) !== key1 && lineKey(line) !== key2);

        if (!transversalG || !transversalH || lineKey(transversalG) !== lineKey(transversalH)) {
          continue;
        }

        const P = points[line1[0]];
        const Q = points[line1[1]];
        if (!P || !Q) continue;

        const dx = Q.x - P.x;
        const dy = Q.y - P.y;
        const length = Math.hypot(dx, dy);
        if (length <= EPSILON) continue;

        const ux = dx / length;
        const uy = dy / length;

        function pickRay(vertexId, line, direction) {
          const V = points[vertexId];
          if (!V) return null;

          let best = null;
          let bestDot = -Infinity;

          for (const id of line) {
            if (id === vertexId || !points[id]) continue;

            const ddx = points[id].x - V.x;
            const ddy = points[id].y - V.y;
            const distance = Math.hypot(ddx, ddy);
            if (distance <= EPSILON) continue;

            const dot = (ddx / distance) * direction[0] + (ddy / distance) * direction[1];
            if (dot > bestDot) {
              bestDot = dot;
              best = id;
            }
          }

          return bestDot > 1 - 1e-7 ? best : null;
        }

        const rayPairs = [
          { directionG: [ux, uy], directionH: [-ux, -uy] },
          { directionG: [-ux, -uy], directionH: [ux, uy] }
        ];

        for (const pair of rayPairs) {
          const rayG = pickRay(G, line1, pair.directionG);
          const rayH = pickRay(H, line2, pair.directionH);
          if (!rayG || !rayH) continue;

          const angles = [[rayG, G, H], [G, H, rayH]];
          const key = normalizeEqualAnglePair(angles, points);
          if (seen.has(key)) continue;
          seen.add(key);

          results.push({
            type: "equal_angle",
            angles,
            source: "alternate_angles",
            dependencies: parallelDeps,
            parallelSegments: [[rayG, G], [H, rayH]],
            transversalSegment: [G, H],
            conclusion: `∠${angles[0].join("")} = ∠${angles[1].join("")}`,
            reason: "平行な2直線を横断する直線によってできる錯角は等しい",
            rule: "平行線の錯角"
          });
        }
      }
    }

    // 2. 平行線の端点を結ぶ線分から錯角を抽出
    if (line1.length === 2 && line2.length === 2) {
      const [A, B] = line1;
      const [C, D] = line2;

      if ([A, B, C, D].every(id => points[id])) {
        const transversals = [
          [A, C, B, D],
          [B, D, A, C],
          [A, D, B, C],
          [B, C, A, D]
        ];

        for (const [P, Q, otherP, otherQ] of transversals) {
          const exists = (geometry.segments ?? []).some(
            segment => normalizeLine(segment, points) === normalizeLine([P, Q], points)
          );
          if (!exists) continue;

          const p = points[P];
          const q = points[Q];
          const r = points[otherP];
          const s = points[otherQ];
          if (!p || !q || !r || !s) continue;

          const cross = (a, b, c) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
          const sideR = cross(p, q, r);
          const sideS = cross(p, q, s);

          if (Math.abs(sideR) <= EPSILON || Math.abs(sideS) <= EPSILON || sideR * sideS >= 0) {
            continue;
          }

          const angles = [[otherP, P, Q], [P, Q, otherQ]];
          const key = normalizeEqualAnglePair(angles, points);
          if (seen.has(key)) continue;
          seen.add(key);

          results.push({
            type: "equal_angle",
            angles,
            source: "alternate_angles",
            dependencies: parallelDeps,
            parallelSegments: [[otherP, P], [Q, otherQ]],
            transversalSegment: [P, Q],
            conclusion: `∠${angles[0].join("")} = ∠${angles[1].join("")}`,
            reason: "平行な2直線を横断する直線によってできる錯角は等しい",
            rule: "平行線の錯角"
          });
        }
      }
    }

    // 3. 片方の交点が平行線の端点、もう片方が交点定義である場合
    if (line1.length === 2 && line2.length === 2) {
      for (const [F, data] of intersectionDefs) {
        const definedLines = [data.line1, data.line2];
        if (!definedLines.every(Array.isArray)) continue;

        const index1 = definedLines.findIndex(line => lineKey(line) === key1);
        const index2 = definedLines.findIndex(line => lineKey(line) === key2);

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

        const transversal = definedLines.find(
          line => lineKey(line) !== key1 && lineKey(line) !== key2
        );
        if (!transversal) continue;

        const transversalKey = lineKey(transversal);
        const pointF = points[F];
        if (!pointF) continue;

        for (const segment of geometry.segments ?? []) {
          if (lineKey(segment) !== transversalKey) continue;

          const [S, T] = segment;
          const PS = points[S];
          const PT = points[T];
          if (!PS || !PT) continue;
          if (!isPointOnSegment(PS, PT, pointF)) continue;

          for (const P of endpointLine) {
            const pointP = points[P];
            if (!pointP || P === F) continue;

            if (!isPointOnLine(PS, PT, pointP) || !isPointOnSegment(PS, PT, pointP)) {
              continue;
            }

            const rayP = endpointLine.find(id => id !== P);
            if (!rayP || !points[rayP]) continue;

            const cross = (a, b, c) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
            const sideP = cross(pointP, pointF, points[rayP]);
            if (Math.abs(sideP) <= EPSILON) continue;

            const rayF = intersectionLine.find(id => {
              if (id === F || !points[id]) return false;
              const side = cross(pointP, pointF, points[id]);
              return Math.abs(side) > EPSILON && side * sideP < 0;
            });
            if (!rayF) continue;

            const angles = [[rayP, P, F], [P, F, rayF]];
            const key = normalizeEqualAnglePair(angles, points);
            if (seen.has(key)) continue;
            seen.add(key);

            results.push({
              type: "equal_angle",
              angles,
              source: "alternate_angles",
              dependencies: parallelDeps,
              parallelSegments: [[rayP, P], [F, rayF]],
              transversalSegment: [P, F],
              conclusion: `∠${angles[0].join("")} = ∠${angles[1].join("")}`,
              reason: "平行な2直線を横断する直線によってできる錯角は等しい",
              rule: "平行線の錯角"
            });
          }
        }
      }
    }
  }

  return results;
}

function extractCorrespondingAngleFacts(geometry, points, facts) {
  const results = [];
  const seen = new Set();
  const lineKey = line => normalizeLine(line, points);

  function pickRay(vertexId, line, direction) {
    const V = points[vertexId];
    if (!V) return null;

    let best = null;
    let bestDot = -Infinity;

    for (const [s1Id, s2Id] of geometry.segments ?? []) {
      const S1 = points[s1Id];
      const S2 = points[s2Id];
      if (!S1 || !S2) continue;

      if (!isPointOnSegment(S1, S2, V)) continue;
      if (!isPointOnLine(points[line[0]], points[line[1]], V)) continue;

      for (const [id, P] of Object.entries(points)) {
        if (id === vertexId || !P) continue;
        if (!isPointOnSegment(S1, S2, P)) continue;
        if (!isPointOnLine(points[line[0]], points[line[1]], P)) continue;

        const dx = P.x - V.x;
        const dy = P.y - V.y;
        const distance = Math.hypot(dx, dy);
        if (distance <= EPSILON) continue;

        const dot = (dx / distance) * direction[0] + (dy / distance) * direction[1];
        if (dot > bestDot) {
          bestDot = dot;
          best = id;
        }
      }
    }

    return bestDot > 1 - 1e-7 ? best : null;
  }

  const transversalLines = [];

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

  for (const data of Object.values(geometry.points ?? {})) {
    if (data.type !== "intersection") continue;
    for (const line of [data.line1, data.line2]) {
      if (Array.isArray(line) && line.length === 2 && points[line[0]] && points[line[1]]) {
        transversalLines.push(line);
      }
    }
  }

  const uniqueTransversals = [
    ...new Map(transversalLines.map(line => [lineKey(line), line])).values()
  ];

  const allPointIds = Object.keys(points);

  for (const fact of facts) {
    if (fact.type !== "parallel" || !Array.isArray(fact.lines) || fact.lines.length !== 2) {
      continue;
    }

    const parallelDeps = fact.id ? [fact.id] : [];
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

    const candidates1 = allPointIds.filter(id =>
      isPointOnLine(points[line1[0]], points[line1[1]], points[id])
    );
    const candidates2 = allPointIds.filter(id =>
      isPointOnLine(points[line2[0]], points[line2[1]], points[id])
    );

    for (const transversal of uniqueTransversals) {
      const transversalKey = lineKey(transversal);
      if (transversalKey === key1 || transversalKey === key2) continue;

      for (const P of candidates1) {
        for (const Q of candidates2) {
          if (P === Q) continue;

          if (
            !isPointOnLine(points[transversal[0]], points[transversal[1]], points[P]) ||
            !isPointOnLine(points[transversal[0]], points[transversal[1]], points[Q])
          ) {
            continue;
          }

          const distancePQ = Math.hypot(points[Q].x - points[P].x, points[Q].y - points[P].y);
          if (distancePQ <= EPSILON) continue;

          const A = points[line1[0]];
          const B = points[line1[1]];
          const dxParallel = B.x - A.x;
          const dyParallel = B.y - A.y;
          const parallelLength = Math.hypot(dxParallel, dyParallel);
          if (parallelLength <= EPSILON) continue;

          const u = [dxParallel / parallelLength, dyParallel / parallelLength];

          const dxTransversal = points[Q].x - points[P].x;
          const dyTransversal = points[Q].y - points[P].y;
          const transversalLength = Math.hypot(dxTransversal, dyTransversal);
          if (transversalLength <= EPSILON) continue;

          const v = [dxTransversal / transversalLength, dyTransversal / transversalLength];

          for (const dirU of [u, [-u[0], -u[1]]]) {
            const rayPParallel = pickRay(P, line1, dirU);
            const rayQParallel = pickRay(Q, line2, dirU);
            if (!rayPParallel || !rayQParallel) continue;

            for (const dirV of [v, [-v[0], -v[1]]]) {
              const rayPTransversal = pickRay(P, transversal, dirV);
              const rayQTransversal = pickRay(Q, transversal, dirV);
              if (!rayPTransversal || !rayQTransversal) continue;

              const angles = [
                [rayPParallel, P, rayPTransversal],
                [rayQParallel, Q, rayQTransversal]
              ];

              const key = normalizeEqualAnglePair(angles, points);
              if (seen.has(key)) continue;
              seen.add(key);

              results.push({
                type: "equal_angle",
                angles,
                source: "corresponding_angles",
                dependencies: parallelDeps,
                parallelSegments: [[rayPParallel, P], [rayQParallel, Q]],
                transversalSegments: [[P, rayPTransversal], [Q, rayQTransversal]],
                conclusion: `∠${angles[0].join("")} = ∠${angles[1].join("")}`,
                reason: "平行な2直線を横断する直線によってできる同位角は等しい",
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
    if (fact.type !== "equal_angle" || !Array.isArray(fact.angles) || fact.angles.length !== 2) {
      continue;
    }


    const triKey = fact.triangle ? [...fact.triangle].sort().join("") : "";
    const key = `${normalizeEqualAnglePair(fact.angles, points)}|${fact.source ?? ""}|${fact.rule ?? ""}|${triKey}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const [a, b] = fact.angles;
    let reason = "構築条件より";

    if (fact.source === "angle_bisector_on_circle") {
      reason = `${fact.point} の構築定義より、${a.join("")} と ${b.join("")} は等しい`;
    } else if (fact.source?.startsWith("equal_angle")) {
      reason = `${fact.point} の構築条件より、指定された2つの角は等しい`;
    } else if (fact.source === "vertical_angles") {
      reason = `${fact.point} で交わる2直線の対頂角より、${a.join("")} と ${b.join("")} は等しい`;
    } else if (fact.source === "inscribed_angle_theorem_1") {
      const [A, B] = fact.arc;
      reason = `弦 ${A}${B} に対する同じ側の円周角より、${a.join("")} と ${b.join("")} は等しい`;
    } else if (fact.source === "alternate_angles") {
      reason = "平行な2直線を横断する直線によってできる錯角は等しい";
    } else if (fact.source === "corresponding_angles") {
      reason = "平行な2直線を横断する直線によってできる同位角は等しい";
    } else if (fact.source === "isosceles_triangle_base_angles") {
      if (fact.reason) {
        reason = fact.reason;
      } else if (fact.triangle && fact.equalSegments?.length === 2) {
        reason = `三角形${fact.triangle.join("")}で${fact.equalSegments[0].join("")} = ${fact.equalSegments[1].join("")} より、二等辺三角形の底角は等しい`;
      } else {
        reason = "二等辺三角形の底角は等しい";
      }
    } else if (fact.source === "equal_arc_inscribed_angle") {
      const [arc1, arc2] = fact.arcs;
      reason = `弧 ${arc1.join("")} と弧 ${arc2.join("")} が等しいため、それらに対する円周角は等しい`;
    }

    reason = fact.reason ?? reason;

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
        { points: fact.parallelSegments[0], theme: "primary" },
        { points: fact.parallelSegments[1], theme: "primary" },
        { points: fact.transversalSegments[0], theme: "secondary" },
        { points: fact.transversalSegments[1], theme: "secondary" }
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
      arc: fact.arc,
      arcs: fact.arcs,
      parallelSegments: fact.parallelSegments,
      triangle: fact.triangle,
      equalSegments: fact.equalSegments,
      conclusion: `∠${a.join("")} = ∠${b.join("")}`,
      chord: fact.chord,
      source: fact.source,
      reason,
      rule:
        fact.rule ??
        (fact.source === "alternate_angles"
          ? "平行線の錯角"
          : fact.source === "corresponding_angles"
            ? "平行線の同位角"
            : fact.source === "isosceles_triangle_base_angles"
              ? "二等辺三角形の底角"
              : fact.source === "equal_arc_inscribed_angle"
                ? "等しい弧に対する円周角"
                : "等角関係"),
      highlightSegments,
      highlightArcs:
        fact.source === "equal_arc_inscribed_angle" && fact.arcs
          ? fact.arcs.map((pts, index) => ({
            circle: fact.circle,
            points: pts,
            theme: index === 1 ? "secondary" : "primary"
          }))
          : []
    });
  }

  return results;
}

// 垂直関係から4方向の直角を生成（元のperpendicular事実のIDを継承）
function extractPerpendicularResults(facts, points) {
  const results = [];
  const seen = new Set();

  const directionKey = v => {
    const len = Math.hypot(v.x, v.y);
    if (len <= EPSILON) return null;
    return `${Math.round((v.x / len) * 1e7)},${Math.round((v.y / len) * 1e7)}`;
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
      const cross = dx * (P.y - L1.y) - dy * (P.x - L1.x);
      return Math.abs(cross) / lineLength <= 1e-6;
    });

    const rays = new Map();
    for (const [id, P] of onLine) {
      if (id === vertexId) continue;

      const v = { x: P.x - H.x, y: P.y - H.y };
      const dist = Math.hypot(v.x, v.y);
      if (dist <= EPSILON) continue;

      const key = directionKey(v);
      if (!key) continue;

      if (!rays.has(key) || dist < rays.get(key).dist) {
        rays.set(key, { id, dist, key, v });
      }
    }

    return [...rays.values()];
  };

  for (const fact of facts) {
    if (fact.type !== "perpendicular") continue;

    const H = fact.line1?.[1];
    if (!H || !points[H]) continue;

    const rays1 = rayCandidates(H, fact.line1);
    const rays2 = rayCandidates(H, fact.line2);

    for (const r1 of rays1) {
      for (const r2 of rays2) {
        if (r1.key === r2.key) continue;

        const pairKey = [r1.key, r2.key].sort().join("|");
        const key = `${H}:${pairKey}`;
        if (seen.has(key)) continue;
        seen.add(key);

        const angle = [r1.id, H, r2.id];

        results.push({
          type: "right_angle",
          angle,
          dependencies: fact.id ? [fact.id] : [],
          conclusion: `∠${angle.join("")} = 90°`,
          reason: `${fact.line1.join("")} と ${fact.line2.join("")} は垂直`,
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

// 平行関係から推論結果を生成（元のfact.idとdependenciesを維持）
function extractParallelResults(facts, points) {
  const results = [];
  const seen = new Set();

  for (const fact of facts) {
    if (fact.type !== "parallel") continue;

    const lines = fact.lines;
    if (
      !Array.isArray(lines) ||
      lines.length !== 2 ||
      lines.some(line => !Array.isArray(line) || line.length !== 2)
    ) {
      continue;
    }

    const key = `${normalizeParallel(lines, points)}|${fact.source ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const normalizedLines = lines.map(line => JSON.parse(normalizeLine(line, points)));
    const [line1, line2] = normalizedLines;

    let reason = fact.reason ?? "構築条件より"; // ← fact.reason を優先
    if (!fact.reason) {
      if (fact.source === "parallel_on_circle") {
        reason = `${fact.point} の構築定義より、${line1.join("")} ∥ ${line2.join("")}`;
      } else if (fact.source === "parallel_line_intersection") {
        reason = `${fact.point} の構築定義より、${line1.join("")} ∥ ${line2.join("")}`;
      } else if (fact.source === "condition") {
        reason = "設定条件より、指定された2直線は平行";
      }
    }

    results.push({
      id: fact.id,
      numericId: fact.numericId,
      dependencies: fact.dependencies ?? [],
      type: "parallel",
      source: fact.source,
      equalAngles: fact.equalAngles,
      lines,
      conclusion: `${line1.join("")} ∥ ${line2.join("")}`,
      reason,
      rule: fact.rule ?? "平行関係",
      highlightSegments: [
        { points: line1, color: "#3B82F6" },
        { points: line2, color: "#14B8A8" }
      ]
    });
  }

  return results;
}

// ========================================
// 等長・等角の推移律（最短パスの根拠IDを自動抽出）
// ========================================

function extractEqualLengthTransitivityResults(facts) {
  const uf = new EquivalenceGroup();
  const representatives = new Map();
  const existing = new Set();

  function addNode(segment) {
    const key = normalizeSegment(segment);
    if (!representatives.has(key)) {
      representatives.set(key, segment);
    }
    return key;
  }

  for (const fact of facts) {
    if (fact.type !== "equal_length" || !Array.isArray(fact.segments) || fact.segments.length !== 2) {
      continue;
    }
    const [s1, s2] = fact.segments;
    const k1 = addNode(s1);
    const k2 = addNode(s2);
    if (k1 === k2) continue;

    uf.union(k1, k2, fact.id ? [fact.id] : []);
    existing.add(normalizeEqualLength([s1, s2]));
  }

  const results = [];
  const keys = [...representatives.keys()];

  for (let i = 0; i < keys.length; i++) {
    for (let j = i + 1; j < keys.length; j++) {
      const k1 = keys[i];
      const k2 = keys[j];
      if (!uf.isSame(k1, k2)) continue;

      const s1 = representatives.get(k1);
      const s2 = representatives.get(k2);
      const pairKey = normalizeEqualLength([s1, s2]);

      if (existing.has(pairKey)) continue;
      existing.add(pairKey);

      const deps = uf.getReasonIds(k1, k2);

      results.push({
        type: "equal_length",
        source: "transitivity",
        segments: [s1, s2],
        dependencies: deps,
        conclusion: `${s1.join("")} = ${s2.join("")}`,
        reason: "等長関係の推移律より",
        rule: "等長関係の推移律",
        highlightSegments: [
          { points: s1, color: "#3B82F6" },
          { points: s2, color: "#14B8A8" }
        ]
      });
    }
  }

  return results;
}

function extractEqualAngleTransitivityResults(facts, points) {
  const uf = new EquivalenceGroup();
  const representatives = new Map();
  const existing = new Set();

  function addNode(angle) {
    const key = normalizeAngle(angle, points);
    if (!representatives.has(key)) {
      representatives.set(key, angle);
    }
    return key;
  }

  for (const fact of facts) {
    if (fact.type !== "equal_angle" || !Array.isArray(fact.angles) || fact.angles.length !== 2) {
      continue;
    }
    const [a1, a2] = fact.angles;
    const k1 = addNode(a1);
    const k2 = addNode(a2);
    if (k1 === k2) continue;

    uf.union(k1, k2, fact.id ? [fact.id] : []);
    existing.add(normalizeEqualAnglePair([a1, a2], points));
  }

  const results = [];
  const keys = [...representatives.keys()];

  for (let i = 0; i < keys.length; i++) {
    for (let j = i + 1; j < keys.length; j++) {
      const k1 = keys[i];
      const k2 = keys[j];
      if (!uf.isSame(k1, k2)) continue;

      const a1 = representatives.get(k1);
      const a2 = representatives.get(k2);
      const pairKey = normalizeEqualAnglePair([a1, a2], points);

      if (existing.has(pairKey)) continue;
      existing.add(pairKey);

      const deps = uf.getReasonIds(k1, k2);

      results.push({
        type: "equal_angle",
        source: "transitivity",
        angles: [a1, a2],
        dependencies: deps,
        conclusion: `∠${a1.join("")} = ∠${a2.join("")}`,
        reason: "等角関係の推移律より",
        rule: "等角関係の推移律",
        highlightSegments: [
          { points: [a1[0], a1[1]], color: "#3B82F6" },
          { points: [a1[2], a1[1]], color: "#3B82F6" },
          { points: [a2[0], a2[1]], color: "#14B8A8" },
          { points: [a2[2], a2[1]], color: "#14B8A8" }
        ],
        highlightArcs: []
      });
    }
  }

  return results;
}

// 平行線の推移律（A // B かつ B // C => A // C）を抽出
function extractParallelTransitivityResults(facts, points) {
  const uf = new EquivalenceGroup();
  const representatives = new Map();
  const existing = new Set();

  function addNode(line) {
    const key = normalizeLine(line, points);
    if (!representatives.has(key)) {
      representatives.set(key, JSON.parse(key));
    }
    return key;
  }

  for (const fact of facts) {
    if (fact.type !== "parallel" || !Array.isArray(fact.lines) || fact.lines.length !== 2) {
      continue;
    }
    const [l1, l2] = fact.lines;
    const k1 = addNode(l1);
    const k2 = addNode(l2);
    if (k1 === k2) continue;

    uf.union(k1, k2, fact.id ? [fact.id] : []);
    existing.add(normalizeParallel([l1, l2], points));
  }

  const results = [];
  const keys = [...representatives.keys()];

  for (let i = 0; i < keys.length; i++) {
    for (let j = i + 1; j < keys.length; j++) {
      const k1 = keys[i];
      const k2 = keys[j];
      if (!uf.isSame(k1, k2)) continue;

      const l1 = representatives.get(k1);
      const l2 = representatives.get(k2);
      const pairKey = normalizeParallel([l1, l2], points);

      if (existing.has(pairKey)) continue;
      existing.add(pairKey);

      const deps = uf.getReasonIds(k1, k2);

      results.push({
        type: "parallel",
        source: "transitivity",
        lines: [l1, l2],
        dependencies: deps,
        conclusion: `${l1.join("")} ∥ ${l2.join("")}`,
        reason: "同じ直線に平行な2直線は平行である（平行線の推移律）",
        rule: "平行線の推移律",
        highlightSegments: [
          { points: l1, color: "#3B82F6" },
          { points: l2, color: "#14B8A8" }
        ]
      });
    }
  }

  return results;
}

// 錯角・同位角が等しい => 2直線は平行（平行線になる条件）を抽出
function extractParallelFromAnglesFacts(geometry, points, facts) {
  const results = [];
  const seen = new Set();

  // 2つの線分（方向ベクトル）が同一直線上（平行または一致）かチェック（誤差1e-5許容）
  const areCollinearDirs = (seg1, seg2) => {
    const pA = points[seg1[0]], pB = points[seg1[1]];
    const pC = points[seg2[0]], pD = points[seg2[1]];
    if (!pA || !pB || !pC || !pD) return false;
    const dx1 = pB.x - pA.x, dy1 = pB.y - pA.y;
    const dx2 = pD.x - pC.x, dy2 = pD.y - pC.y;
    const lenProd = Math.hypot(dx1, dy1) * Math.hypot(dx2, dy2);
    if (lenProd <= EPSILON) return false;
    return Math.abs(dx1 * dy2 - dy1 * dx2) / lenProd <= 1e-5;
  };

  for (const fact of facts) {
    if (fact.type !== "equal_angle" || !Array.isArray(fact.angles) || fact.angles.length !== 2) {
      continue;
    }

    const [ang1, ang2] = fact.angles;
    const [A, V1, B] = ang1;
    const [C, V2, D] = ang2;
    if (!points[V1] || !points[V2] || V1 === V2) continue;

    const transSeg = [V1, V2];
    const sides1 = [[A, V1], [B, V1]];
    const sides2 = [[C, V2], [D, V2]];

    for (let i = 0; i < 2; i++) {
      const tSide1 = sides1[i];
      const pSide1 = sides1[1 - i];
      if (!areCollinearDirs(tSide1, transSeg)) continue;

      for (let j = 0; j < 2; j++) {
        const tSide2 = sides2[j];
        const pSide2 = sides2[1 - j];
        if (!areCollinearDirs(tSide2, transSeg)) continue;

        // 平行候補の2辺が幾何学的に平行か確認
        if (!areCollinearDirs(pSide1, pSide2)) continue;

        const P1 = points[pSide1[0]];
        const Q1 = points[V1];
        const P2 = points[pSide2[0]];
        const Q2 = points[V2];
        if (!P1 || !Q1 || !P2 || !Q2) continue;

        const cross = (u, v, w) => (v.x - u.x) * (w.y - u.y) - (v.y - u.y) * (w.x - u.x);
        const side1Sign = Math.sign(cross(Q1, Q2, P1));
        const side2Sign = Math.sign(cross(Q1, Q2, P2));
        if (side1Sign === 0 || side2Sign === 0) continue;

        const isAlternate = side1Sign !== side2Sign;
        const kindLabel = isAlternate ? "錯角" : "同位角";

        // ユーザーの入力した線分名（pSide1, pSide2）をそのまま使い、正規化キーで重複管理
        const key = normalizeParallel([pSide1, pSide2], points);
        if (seen.has(key)) continue;
        seen.add(key);

        results.push({
          type: "parallel",
          source: isAlternate ? "alternate_angles_converse" : "corresponding_angles_converse",
          lines: [pSide1, pSide2],
          equalAngles: [ang1, ang2],
          dependencies: fact.id ? [fact.id] : [],
          conclusion: `${pSide1.join("")} ∥ ${pSide2.join("")}`,
          reason: `∠${ang1.join("")} = ∠${ang2.join("")} より、${kindLabel}が等しいので2直線は平行である`,
          rule: "平行線になる条件",
          highlightSegments: [
            { points: pSide1, color: "#3B82F6" },
            { points: pSide2, color: "#14B8A8" }
          ]
        });
      }
    }
  }

  return results;
}




// ========================================
// 式の組み合わせ推論（角度・線分とも根拠IDを完全追跡）
// ========================================

function deduceAngleEquations(
  facts,
  angleAdditions,
  triangleAngleSums,
  triangleExteriorAngles,
  straightAngleSums,
  rightAngleResults,
  angleRelations,
  points
) {
  const newFacts = [];
  const uf = new EquivalenceGroup();
  const keyToAngle = new Map();
  const existingEqualPairs = new Set();

  const registerAngle = angle => {
    const key = normalizeAngle(angle, points);
    if (!keyToAngle.has(key)) {
      keyToAngle.set(key, angle);
    }
    return key;
  };

  // 1. 既知の等角・90°をすべてグループ化（どのfact.idで結ばれたかも記録）
  for (const fact of facts) {
    if (fact.type === "equal_angle" && fact.angles?.length === 2) {
      const [a1, a2] = fact.angles;
      const k1 = registerAngle(a1);
      const k2 = registerAngle(a2);
      uf.union(k1, k2, fact.id ? [fact.id] : []);
      existingEqualPairs.add(normalizeEqualAnglePair([a1, a2], points));
    }

    if (fact.type === "right_angle" && fact.angle?.length === 3) {
      const k = registerAngle(fact.angle);
      uf.union(k, "CONST_90", fact.id ? [fact.id] : []);
    }
  }

  for (const r of rightAngleResults) {
    if (r.angle?.length === 3) {
      const k = registerAngle(r.angle);
      uf.union(k, "CONST_90", r.id ? [r.id] : []);
    }
  }

  // 関数内での完全重複（同じペア・同じ根拠）だけを防ぐためのSet
  const localAddedPairs = new Set();
  const localAddedRights = new Set();

  const addNewEqualAngle = (key1, key2, reasonText, ruleName, depIds = []) => {
    // ▼ 修正：すでに既知(uf.isSame)でも「より短い別ルート」の可能性があるため弾かない！
    if (key1 === key2) return;

    const a1 = keyToAngle.get(key1);
    const a2 = keyToAngle.get(key2);
    if (!a1 || !a2) return;

    const uniqueDeps = [...new Set(depIds.filter(Boolean))].sort();
    // 同じ角ペアでも、根拠(uniqueDeps)が違えば別候補として通す
    const candidateSignature = `${normalizeEqualAnglePair([a1, a2], points)}|${uniqueDeps.join(",")}`;
    if (localAddedPairs.has(candidateSignature)) return;
    localAddedPairs.add(candidateSignature);

    // ▼ 修正：ここで uf.union や existingEqualPairs.add をしない
    newFacts.push({
      type: "equal_angle",
      angles: [a1, a2],
      source: "equation_deduction",
      rule: ruleName,
      reason: reasonText,
      dependencies: uniqueDeps
    });
  };

  const addNewRightAngle = (key, reasonText, ruleName, depIds = []) => {
    const angle = keyToAngle.get(key);
    if (!angle) return;

    const uniqueDeps = [...new Set(depIds.filter(Boolean))].sort();
    const candidateSignature = `${key}|${uniqueDeps.join(",")}`;
    if (localAddedRights.has(candidateSignature)) return;
    localAddedRights.add(candidateSignature);

    // ▼ 修正：ここでも uf.union をしない
    newFacts.push({
      type: "right_angle",
      angle,
      conclusion: `∠${angle.join("")} = 90°`,
      reason: reasonText,
      rule: ruleName,
      dependencies: uniqueDeps,
      highlightSegments: [
        { points: [angle[0], angle[1]], theme: "primary" },
        { points: [angle[2], angle[1]], theme: "primary" }
      ],
      highlightArcs: [],
      highlightAngles: []
    });
  };

  // 90°同士の角が複数ある場合、それぞれの90°の根拠IDを紐づけて等角補完
  const rightAngleKeys = [...keyToAngle.keys()].filter(k => uf.isSame(k, "CONST_90"));
  for (let i = 0; i < rightAngleKeys.length; i++) {
    for (let j = i + 1; j < rightAngleKeys.length; j++) {
      const k1 = rightAngleKeys[i];
      const k2 = rightAngleKeys[j];
      const a1 = keyToAngle.get(k1).join("");
      const a2 = keyToAngle.get(k2).join("");
      const deps = [
        ...uf.getReasonIds(k1, "CONST_90"),
        ...uf.getReasonIds(k2, "CONST_90")
      ];
      addNewEqualAngle(
        k1,
        k2,
        `∠${a1} = 90°、∠${a2} = 90° より、どちらも直角で等しいので`,
        "直角の等しさ",
        deps
      );
    }
  }

  // 2. 加法式リストの構築（各式のIDを必ず保持）
  const equations = [];

  for (const add of angleAdditions) {
    const subAngles = add.angles.slice(0, -1);
    const wholeAngle = add.angles.at(-1);
    equations.push({
      id: add.id,
      parts: subAngles.map(registerAngle),
      whole: registerAngle(wholeAngle),
      is180: false,
      label: add.conclusion
    });
  }

  for (const ext of triangleExteriorAngles) {
    equations.push({
      id: ext.id,
      parts: ext.remoteAngles.map(registerAngle),
      whole: registerAngle(ext.exteriorAngle),
      is180: false,
      label: ext.conclusion
    });
  }

  for (const tri of triangleAngleSums) {
    equations.push({
      id: tri.id,
      parts: tri.angles.map(registerAngle),
      whole: "CONST_180",
      is180: true,
      label: tri.conclusion
    });
  }

  for (const str of straightAngleSums) {
    equations.push({
      id: str.id,
      parts: str.angles.map(registerAngle),
      whole: "CONST_180",
      is180: true,
      label: str.conclusion
    });
  }

  // 90° + 90° = 180° の自動検出
  for (const eq of equations) {
    if (!eq.is180 && eq.parts.length === 2) {
      if (uf.isSame(eq.parts[0], "CONST_90") && uf.isSame(eq.parts[1], "CONST_90")) {
        const deps = [
          eq.id,
          ...uf.getReasonIds(eq.parts[0], "CONST_90"),
          ...uf.getReasonIds(eq.parts[1], "CONST_90")
        ];
        uf.union(eq.whole, "CONST_180", deps);
        eq.is180 = true;
      }
    }
  }

  // 3. 円周角の定理②（∠中心角 = 2∠円周角）の推論
  const doubleRelations = [];
  for (const rel of angleRelations) {
    if (rel.type === "angle_relation" && rel.angles?.length === 2) {
      const [central, inscribed] = rel.angles;
      const cKey = registerAngle(central);
      const iKey = registerAngle(inscribed);
      doubleRelations.push({ id: rel.id, cKey, iKey, label: rel.conclusion });

      if (uf.isSame(cKey, "CONST_180")) {
        addNewRightAngle(
          iKey,
          `${rel.conclusion} かつ 中心角が180°より、円周角は90°`,
          "円周角の定理②",
          [rel.id, ...uf.getReasonIds(cKey, "CONST_180")]
        );
      }
      if (uf.isSame(iKey, "CONST_90")) {
        uf.union(cKey, "CONST_180", [rel.id, ...uf.getReasonIds(iKey, "CONST_90")]);
      }
    }
  }

  for (let i = 0; i < doubleRelations.length; i++) {
    for (let j = i + 1; j < doubleRelations.length; j++) {
      const r1 = doubleRelations[i];
      const r2 = doubleRelations[j];

      const c1Name = keyToAngle.get(r1.cKey).join("");
      const c2Name = keyToAngle.get(r2.cKey).join("");
      const i1Name = keyToAngle.get(r1.iKey).join("");
      const i2Name = keyToAngle.get(r2.iKey).join("");

      const iDeps = uf.getReasonIds(r1.iKey, r2.iKey);

      if (uf.isSame(r1.iKey, r2.iKey) && !uf.isSame(r1.cKey, r2.cKey)) {
        addNewEqualAngle(
          r1.cKey,
          r2.cKey,
          `円周角 ∠${i1Name} = ∠${i2Name} と円周角の定理②より、中心角も等しい`,
          "等式の性質（定数倍）",
          [r1.id, r2.id, ...uf.getReasonIds(r1.iKey, r2.iKey)]
        );
      }

      if (uf.isSame(r1.cKey, r2.cKey) && !uf.isSame(r1.iKey, r2.iKey)) {
        addNewEqualAngle(
          r1.iKey,
          r2.iKey,
          `中心角 ∠${c1Name} = ∠${c2Name} と円周角の定理②より、円周角も等しい`,
          "等式の性質（半分）",
          [r1.id, r2.id, ...uf.getReasonIds(r1.cKey, r2.cKey)]
        );
      }

      if (iDeps.length >= 2 && newFacts.length > 0) {
        newFacts.at(-1).bridgeEqualities = [
          {
            type: "equal_angle",
            angles: [keyToAngle.get(r1.iKey), keyToAngle.get(r2.iKey)],
            conclusion: `∠${i1Name} = ∠${i2Name}`,
            reason: "等角関係の推移律より",
            rule: "等角関係の推移律",
            dependencies: iDeps
          }
        ];
      }
    }
  }

  // 4. 加法式・外角・180°のペア比較（和の等しさ・差の等しさ）
  for (let i = 0; i < equations.length; i++) {
    for (let j = i + 1; j < equations.length; j++) {
      const eq1 = equations[i];
      const eq2 = equations[j];

      const isWhole1_180 = eq1.is180 || uf.isSame(eq1.whole, "CONST_180");
      const isWhole2_180 = eq2.is180 || uf.isSame(eq2.whole, "CONST_180");

      // パターンA：和の等しさ（左辺のパーツ構成が一致 => 右辺も等しい）
      if (!isWhole1_180 && !isWhole2_180 && eq1.parts.length === eq2.parts.length) {
        const sorted1 = [...eq1.parts].sort((a, b) => uf.find(a).localeCompare(uf.find(b)));
        const sorted2 = [...eq2.parts].sort((a, b) => uf.find(a).localeCompare(uf.find(b)));

        if (
          sorted1.every((k1, idx) => uf.isSame(k1, sorted2[idx]))
        ) {
          const w1 = keyToAngle.get(eq1.whole).join("");
          const w2 = keyToAngle.get(eq2.whole).join("");

          const bridgeEqualities = [];
          const partDeps = [];

          sorted1.forEach((k1, idx) => {
            const k2 = sorted2[idx];
            const rIds = uf.getReasonIds(k1, k2);
            partDeps.push(...rIds);
            // 2つ以上のステップを経由して等しくなっている場合、中間ステップ候補として記録
            if (rIds.length >= 2) {
              const a1 = keyToAngle.get(k1);
              const a2 = keyToAngle.get(k2);
              bridgeEqualities.push({
                type: "equal_angle",
                angles: [a1, a2],
                conclusion: `∠${a1.join("")} = ∠${a2.join("")}`,
                reason: "等角関係の推移律より",
                rule: "等角関係の推移律",
                dependencies: rIds
              });
            }
          });

          const allDeps = [eq1.id, eq2.id, ...partDeps];

          addNewEqualAngle(
            eq1.whole,
            eq2.whole,
            `等しい角の和より（${eq1.label}、${eq2.label}）、∠${w1} = ∠${w2}`,
            "等式の性質（和）",
            allDeps
          );
          if (bridgeEqualities.length > 0 && newFacts.length > 0) {
            newFacts.at(-1).bridgeEqualities = bridgeEqualities;
          }
        }
      }

      // パターンB：差の等しさ（右辺が等しく、1つ以外のパーツが一致 => 残りの1つも等しい）
      const isWholeSame =
        (isWhole1_180 && isWhole2_180) ||
        (!isWhole1_180 && !isWhole2_180 && uf.isSame(eq1.whole, eq2.whole));

      if (isWholeSame && eq1.parts.length === eq2.parts.length) {
        const unmatched1 = [...eq1.parts];
        const unmatched2 = [...eq2.parts];
        const matchedPartDeps = [];
        const bridgeEqualities = [];

        for (let p1 = unmatched1.length - 1; p1 >= 0; p1--) {
          const k1 = unmatched1[p1];
          const matchIdx = unmatched2.findIndex(k2 => uf.isSame(k1, k2));
          if (matchIdx !== -1) {
            const k2 = unmatched2[matchIdx];
            const rIds = uf.getReasonIds(k1, k2);
            matchedPartDeps.push(...rIds);

            // 2つ以上のステップを経由して等しくなっている場合、中間ステップ候補として記録
            if (rIds.length >= 2) {
              const a1 = keyToAngle.get(k1);
              const a2 = keyToAngle.get(k2);
              bridgeEqualities.push({
                type: "equal_angle",
                angles: [a1, a2],
                conclusion: `∠${a1.join("")} = ∠${a2.join("")}`,
                reason: "等角関係の推移律より",
                rule: "等角関係の推移律",
                dependencies: rIds
              });
            }

            unmatched1.splice(p1, 1);
            unmatched2.splice(matchIdx, 1);
          }
        }

        if (unmatched1.length === 1 && unmatched2.length === 1) {
          const rem1 = unmatched1[0];
          const rem2 = unmatched2[0];

          const r1Name = keyToAngle.get(rem1).join("");
          const r2Name = keyToAngle.get(rem2).join("");
          const ruleName = isWhole1_180 ? "内角の和・180°の性質" : "等式の性質（差）";

          const wholeDeps = isWhole1_180
            ? [
              ...(eq1.is180 ? [] : uf.getReasonIds(eq1.whole, "CONST_180")),
              ...(eq2.is180 ? [] : uf.getReasonIds(eq2.whole, "CONST_180"))
            ]
            : uf.getReasonIds(eq1.whole, eq2.whole);

          // ★追加：全体（whole）同士も2つ以上のステップを経由して等しいなら中間ステップ化！
          if (!isWhole1_180 && wholeDeps.length >= 2) {
            const w1 = keyToAngle.get(eq1.whole);
            const w2 = keyToAngle.get(eq2.whole);
            if (w1 && w2) {
              bridgeEqualities.push({
                type: "equal_angle",
                angles: [w1, w2],
                conclusion: `∠${w1.join("")} = ∠${w2.join("")}`,
                reason: "等角関係の推移律より",
                rule: "等角関係の推移律",
                dependencies: wholeDeps
              });
            }
          }

          const allDeps = [eq1.id, eq2.id, ...wholeDeps, ...matchedPartDeps];

          addNewEqualAngle(
            rem1,
            rem2,
            `${eq1.label} と ${eq2.label} から等しい角を引くと、∠${r1Name} = ∠${r2Name}`,
            ruleName,
            allDeps
          );
          if (bridgeEqualities.length > 0 && newFacts.length > 0) {
            newFacts.at(-1).bridgeEqualities = bridgeEqualities;
          }
        }

      }
    }
  }


  // 5. 「180°から90°を引いたら残りも90°」の推論
  for (const eq of equations) {
    const is180 = eq.is180 || uf.isSame(eq.whole, "CONST_180");
    if (is180 && eq.parts.length === 2) {
      const [p1, p2] = eq.parts;
      const wholeDeps = eq.is180 ? [] : uf.getReasonIds(eq.whole, "CONST_180");

      if (uf.isSame(p1, "CONST_90") && !uf.isSame(p2, "CONST_90")) {
        addNewRightAngle(
          p2,
          `${eq.label} かつ ∠${keyToAngle.get(p1).join("")} = 90° より、残りの角も90°`,
          "補角と直角",
          [eq.id, ...wholeDeps, ...uf.getReasonIds(p1, "CONST_90")]
        );
      } else if (uf.isSame(p2, "CONST_90") && !uf.isSame(p1, "CONST_90")) {
        addNewRightAngle(
          p1,
          `${eq.label} かつ ∠${keyToAngle.get(p2).join("")} = 90° より、残りの角も90°`,
          "補角と直角",
          [eq.id, ...wholeDeps, ...uf.getReasonIds(p2, "CONST_90")]
        );
      }
    }
  }

  return newFacts;
}

/**
 * 式の組み合わせ推論（線分編：加法式と等長関係のIDを完全追跡）
 */
function deduceSegmentEquations(facts, segmentAdditions) {
  const newFacts = [];
  const uf = new EquivalenceGroup();
  const keyToSegment = new Map();
  const existingEqualPairs = new Set();

  const registerSegment = segment => {
    const key = normalizeSegment(segment);
    if (!keyToSegment.has(key)) {
      keyToSegment.set(key, segment);
    }
    return key;
  };

  const localAddedSegPairs = new Set();

  for (const fact of facts) {
    if (fact.type !== "equal_length" || fact.segments?.length !== 2) continue;

    const [s1, s2] = fact.segments;
    const k1 = registerSegment(s1);
    const k2 = registerSegment(s2);

    uf.union(k1, k2, fact.id ? [fact.id] : []);
    existingEqualPairs.add(normalizeEqualLength([s1, s2]));
  }

  const addNewEqualLength = (key1, key2, reasonText, ruleName, depIds = []) => {
    if (key1 === key2) return;

    const s1 = keyToSegment.get(key1);
    const s2 = keyToSegment.get(key2);
    if (!s1 || !s2) return;

    const uniqueDeps = [...new Set(depIds.filter(Boolean))].sort();
    const candidateSignature = `${normalizeEqualLength([s1, s2])}|${uniqueDeps.join(",")}`;
    if (localAddedSegPairs.has(candidateSignature)) return;
    localAddedSegPairs.add(candidateSignature);

    newFacts.push({
      type: "equal_length",
      segments: [s1, s2],
      source: "equation_deduction",
      rule: ruleName,
      reason: reasonText,
      dependencies: uniqueDeps
    });
  };

  const equations = [];
  for (const add of segmentAdditions) {
    if (add.type !== "segment_addition" || !add.equation) continue;

    equations.push({
      id: add.id,
      parts: add.equation.parts.map(registerSegment),
      whole: registerSegment(add.equation.whole),
      label: add.conclusion
    });
  }

    for (let i = 0; i < equations.length; i++) {
    for (let j = i + 1; j < equations.length; j++) {
      const eq1 = equations[i];
      const eq2 = equations[j];

      if (eq1.parts.length !== eq2.parts.length) continue;

      // パターンA：和の等しさ
      const sorted1 = [...eq1.parts].sort((a, b) => uf.find(a).localeCompare(uf.find(b)));
      const sorted2 = [...eq2.parts].sort((a, b) => uf.find(a).localeCompare(uf.find(b)));

      const isLeftSame = sorted1.every((k1, idx) => uf.isSame(k1, sorted2[idx]));
      if (isLeftSame && !uf.isSame(eq1.whole, eq2.whole)) {
        const w1 = keyToSegment.get(eq1.whole).join("");
        const w2 = keyToSegment.get(eq2.whole).join("");

        const bridgeEqualities = [];
        const partDeps = [];

        sorted1.forEach((k1, idx) => {
          const k2 = sorted2[idx];
          const rIds = uf.getReasonIds(k1, k2);
          partDeps.push(...rIds);

          // 2つ以上のステップを経由して等しくなっている場合、中間ステップ候補として記録
          if (rIds.length >= 2) {
            const s1 = keyToSegment.get(k1);
            const s2 = keyToSegment.get(k2);
            bridgeEqualities.push({
              type: "equal_length",
              segments: [s1, s2],
              conclusion: `${s1.join("")} = ${s2.join("")}`,
              reason: "等長関係の推移律より",
              rule: "等長関係の推移律",
              dependencies: rIds
            });
          }
        });

        addNewEqualLength(
          eq1.whole,
          eq2.whole,
          `等しい線分の和より（${eq1.label}、${eq2.label}）、${w1} = ${w2}`,
          "等式の性質（和）",
          [eq1.id, eq2.id, ...partDeps]
        );
        if (bridgeEqualities.length > 0 && newFacts.length > 0) {
          newFacts.at(-1).bridgeEqualities = bridgeEqualities;
        }
      }

      // パターンB：差の等しさ
      if (uf.isSame(eq1.whole, eq2.whole)) {
        const unmatched1 = [...eq1.parts];
        const unmatched2 = [...eq2.parts];
        const matchedPartDeps = [];
        const bridgeEqualities = [];

        for (let p1 = unmatched1.length - 1; p1 >= 0; p1--) {
          const k1 = unmatched1[p1];
          const matchIdx = unmatched2.findIndex(k2 => uf.isSame(k1, k2));
          if (matchIdx !== -1) {
            const k2 = unmatched2[matchIdx];
            const rIds = uf.getReasonIds(k1, k2);
            matchedPartDeps.push(...rIds);

            if (rIds.length >= 2) {
              const s1 = keyToSegment.get(k1);
              const s2 = keyToSegment.get(k2);
              bridgeEqualities.push({
                type: "equal_length",
                segments: [s1, s2],
                conclusion: `${s1.join("")} = ${s2.join("")}`,
                reason: "等長関係の推移律より",
                rule: "等長関係の推移律",
                dependencies: rIds
              });
            }

            unmatched1.splice(p1, 1);
            unmatched2.splice(matchIdx, 1);
          }
        }

        if (unmatched1.length === 1 && unmatched2.length === 1) {
          const rem1 = unmatched1[0];
          const rem2 = unmatched2[0];

          if (!uf.isSame(rem1, rem2)) {
            const r1Name = keyToSegment.get(rem1).join("");
            const r2Name = keyToSegment.get(rem2).join("");
            const wholeDeps = uf.getReasonIds(eq1.whole, eq2.whole);

            // 全体（whole）同士も2ステップ以上経由していれば中間ステップ化
            if (wholeDeps.length >= 2) {
              const w1 = keyToSegment.get(eq1.whole);
              const w2 = keyToSegment.get(eq2.whole);
              if (w1 && w2) {
                bridgeEqualities.push({
                  type: "equal_length",
                  segments: [w1, w2],
                  conclusion: `${w1.join("")} = ${w2.join("")}`,
                  reason: "等長関係の推移律より",
                  rule: "等長関係の推移律",
                  dependencies: wholeDeps
                });
              }
            }

            addNewEqualLength(
              rem1,
              rem2,
              `${eq1.label} と ${eq2.label} から等しい線分を引くと、${r1Name} = ${r2Name}`,
              "等式の性質（差）",
              [eq1.id, eq2.id, ...wholeDeps, ...matchedPartDeps]
            );
            if (bridgeEqualities.length > 0 && newFacts.length > 0) {
              newFacts.at(-1).bridgeEqualities = bridgeEqualities;
            }
          }
        }
      }
    }
  }

  return newFacts;
}

// ========================================================
// ゴール達成のための証明ステップ抽出（逆算＆トポロジカルソート）
// ========================================================

function matchesGoal(result, goal, points) {
  if (!goal || !goal.type) return false;
  if (result.type !== goal.type) return false;

  if (goal.type === "equal_length" && goal.segments?.length === 2) {
    return normalizeEqualLength(result.segments) === normalizeEqualLength(goal.segments);
  }

  if (goal.type === "equal_angle" && goal.angles?.length === 2) {
    return (
      normalizeEqualAnglePair(result.angles, points) ===
      normalizeEqualAnglePair(goal.angles, points)
    );
  }

  if (
    (goal.type === "congruent_triangle" || goal.type === "similar_triangle") &&
    goal.triangles?.length === 2
  ) {
    const normalizeTriPair = tris =>
      tris.map(t => [...t].sort().join("")).sort().join("=");
    return normalizeTriPair(result.triangles) === normalizeTriPair(goal.triangles);
  }

  if (goal.type === "parallel" && goal.lines?.length === 2) {
    return normalizeParallel(result.lines, points) === normalizeParallel(goal.lines, points);
  }

  return false;
}

export function buildProofPath(allResults, goal, points) {
  if (!goal) return null;

  const goalNode = allResults.find(r => matchesGoal(r, goal, points));
  if (!goalNode) return null;

  const idMap = new Map(allResults.map(r => [r.id, r]));
  const neededIds = new Set();

  // 1. ゴールから逆算して必要なステップIDをすべて収集
  function collectDependencies(nodeId) {
    if (!nodeId || neededIds.has(nodeId)) return;
    neededIds.add(nodeId);

    const node = idMap.get(nodeId);
    if (!node || !Array.isArray(node.dependencies)) return;

    for (const depId of node.dependencies) {
      collectDependencies(depId);
    }
  }

  collectDependencies(goalNode.id);

  // 2. 依存関係が逆転しないようにトポロジカルソート（前提ステップを先に並べる）
  const orderedSteps = [];
  const visitedOrder = new Set();

  function visit(nodeId) {
    if (!nodeId || visitedOrder.has(nodeId) || !neededIds.has(nodeId)) return;
    visitedOrder.add(nodeId);

    const node = idMap.get(nodeId);
    if (!node) return;

    const deps = [...(node.dependencies ?? [])]
      .map(id => idMap.get(id))
      .filter(Boolean)
      .sort((a, b) => a.numericId - b.numericId);

    for (const dep of deps) {
      visit(dep.id);
    }

    orderedSteps.push(node);
  }

  visit(goalNode.id);

  // 2.5 複数ステップをまたぐ等式（bridgeEqualities）があれば直前に中間ステップを展開
  const expandedSteps = [];
  let bridgeCounter = 1;

  for (const step of orderedSteps) {
    if (Array.isArray(step.bridgeEqualities) && step.bridgeEqualities.length > 0) {
      let updatedDeps = [...(step.dependencies ?? [])];

      for (const bridge of step.bridgeEqualities) {
        // すでに同じ結論のステップが直前までに存在していれば再利用する
        const existingStep = expandedSteps.find(
          s =>
            (s.type === "equal_angle" &&
              bridge.type === "equal_angle" &&
              normalizeEqualAnglePair(s.angles, points) ===
              normalizeEqualAnglePair(bridge.angles, points)) ||
            (s.type === "equal_length" &&
              bridge.type === "equal_length" &&
              normalizeEqualLength(s.segments) ===
              normalizeEqualLength(bridge.segments))
        );


        let bridgeId;
        if (existingStep) {
          bridgeId = existingStep.id;
        } else {
          bridgeId = `bridge_${bridgeCounter++}`;
          expandedSteps.push({
            ...bridge,
            id: bridgeId,
            dependencies: [...bridge.dependencies]
          });
        }

        // 元のステップの依存リストから、中間ステップに吸収された根拠を置き換える
        const absorbedSet = new Set(bridge.dependencies);
        updatedDeps = updatedDeps.filter(id => !absorbedSet.has(id));
        if (!updatedDeps.includes(bridgeId)) {
          updatedDeps.push(bridgeId);
        }
      }

      expandedSteps.push({
        ...step,
        dependencies: updatedDeps
      });
    } else {
      expandedSteps.push(step);
    }
  }

  // 3. 表示用の連番（stepNumber）と参照番号（depNumbers）を割り当て
  const stepNumberMap = new Map();
  expandedSteps.forEach((step, index) => {
    stepNumberMap.set(step.id, index + 1);
  });

  return expandedSteps.map((step, index) => {
    const stepNum = index + 1;
    const depNums = (step.dependencies ?? [])
      .map(depId => stepNumberMap.get(depId))
      .filter(Boolean)
      .sort((a, b) => a - b);

    return {
      ...step,
      stepNumber: stepNum,
      depNumbers: depNums
    };
  });
}



// ========================================================
// 推論メイン関数（ID完全追跡・ゴール逆算対応版）
// ========================================================
export function runInference(geometry, dynamicValues = {}) {
  const points = calculatePoints(geometry, dynamicValues);

  let nextId = 1;
  const assignId = (item, deps = []) => {
    if (!item.id) {
      item.numericId = nextId++;
      item.id = `step_${item.numericId}`;
    }
    if (!item.dependencies) {
      item.dependencies = deps;
    }
    return item;
  };

  // --- フェーズ1：初期事実の抽出 ---
  const facts = extractFacts(geometry, points).map(f => assignId(f, []));

  facts.push(
    ...extractVerticalAngleFacts(geometry, points).map(f => assignId(f, [])),
    ...extractInscribedAngleTheorem1Facts(geometry, points).map(f => assignId(f, [])),
    ...extractEqualArcInscribedAngleFacts(geometry, points, facts).map(f => assignId(f)),
    ...extractInscribedAngleTheorem2Facts(geometry, points).map(f => assignId(f, [])),
    ...extractRadiusEqualityFacts(geometry, points, facts).map(f => assignId(f))
  );

  const triangles = extractTriangles(geometry, points);
  const triangleAngleSumResults = extractTriangleAngleSumResults(triangles, points).map(r =>
    assignId(r, [])
  );
  const triangleExteriorAngleResults = extractTriangleExteriorAngleResults(
    triangles,
    geometry,
    points
  ).map(r => assignId(r, []));
  const angleAdditionResults = extractAngleAdditionResults(geometry, points).map(r =>
    assignId(r, [])
  );
  const straightAngleResults = extractStraightAngleResults(geometry, points).map(r =>
    assignId(r, [])
  );


  const angleRelationResults = extractAngleRelationResults(facts).map(r => assignId(r));

  const initialRightAngleResults = [
    ...extractPerpendicularResults(facts, points),
    ...extractDiameterRightAngleResults(geometry, points, facts)
  ].map(r => assignId(r));

  // 線分加法・弧の等しさ
  const factAdditionResults = [];
  for (const fact of facts) {
    if (fact.type !== "point_between") continue;
    const [A, B] = fact.segment;
    const C = fact.point;
    factAdditionResults.push(
      assignId(
        {
          type: "segment_addition",
          conclusion: `${A}${B} = ${A}${C} + ${C}${B}`,
          reason: `${C} は線分 ${A}${B} 上にある`,
          rule: "線分の加法",
          highlightSegments: [
            { points: [A, C], color: "#3B82F6" },
            { points: [C, B], color: "#14B8A8" }
          ],
          equation: { whole: [A, B], parts: [[A, C], [C, B]] }
        },
        [fact.id]
      )
    );
  }

  const arcResults = [];
  for (const fact of facts) {
    if (fact.type !== "equal_arc") continue;
    const [arc1, arc2] = fact.arcs;
    arcResults.push(
      assignId(
        {
          type: "equal_arc",
          conclusion: `弧 ${arc1.points.join("")} = 弧 ${arc2.points.join("")}`,
          reason: "構築条件によって等しい弧として定められている",
          rule: "弧の等しさ",
          highlightSegments: [],
          highlightArcs: fact.arcs
        },
        [fact.id]
      )
    );
  }

  const lineAdditionResults = extractSegmentAdditionFromLines(geometry, points).map(r =>
    assignId(r, [])
  );
  const uniqueSegmentAdditionResults = [];
  const seenAdditions = new Set();

  for (const result of [...lineAdditionResults, ...factAdditionResults, ...arcResults]) {
    const key =
      result.type === "equal_arc"
        ? result.conclusion
        : normalizeSegmentAddition(result.equation);
    if (seenAdditions.has(key)) continue;
    seenAdditions.add(key);
    uniqueSegmentAdditionResults.push(result);
  }

  // --- 共通な辺・共通な角のオンデマンド生成ヘルパー ---
  const getOrCreateCommonSideId = (seg1, seg2) => {
    const k1 = normalizeSegment(seg1);
    const existingCommon = facts.find(
      f => f.source === "common_side" && normalizeSegment(f.segments[0]) === k1
    );
    if (existingCommon) return existingCommon.id;

    const commonFact = assignId(
      {
        type: "equal_length",
        segments: [seg1, seg2],
        source: "common_side",
        conclusion: `${seg1.join("")} = ${seg2.join("")}`,
        reason: "共通な辺は等しい",
        rule: "共通な辺"
      },
      []
    );
    facts.push(commonFact);
    return commonFact.id;
  };

  const getOrCreateCommonAngleId = (ang1, ang2) => {
    const k1 = normalizeAngle(ang1, points);
    const existingCommon = facts.find(
      f => f.source === "common_angle" && normalizeAngle(f.angles[0], points) === k1
    );
    if (existingCommon) return existingCommon.id;

    const commonFact = assignId(
      {
        type: "equal_angle",
        angles: [ang1, ang2],
        source: "common_angle",
        conclusion: `∠${ang1.join("")} = ∠${ang2.join("")}`,
        reason: "共通な角は等しい",
        rule: "共通な角"
      },
      []
    );
    facts.push(commonFact);
    return commonFact.id;
  };

  // --- フェーズ2：多段階推論ループ ---
  const bestEqualLengths = new Map();
  for (const f of facts) {
    if (f.type === "equal_length" && f.segments?.length === 2) {
      bestEqualLengths.set(normalizeEqualLength(f.segments), f);
    }
  }

  const bestEqualAngles = new Map();
  for (const f of facts) {
    if (f.type === "equal_angle" && f.angles?.length === 2) {
      bestEqualAngles.set(normalizeEqualAnglePair(f.angles, points), f);
    }
  }

  const bestRightAngles = new Map();
  for (const r of initialRightAngleResults) {
    bestRightAngles.set(normalizeAngle(r.angle, points), r);
  }

  const bestCongruences = new Map();
  const bestSimilarities = new Map();

  const bestParallelLines = new Map(); // ← 追加

  for (const f of facts) {
    if (f.type === "parallel" && f.lines?.length === 2) {
      bestParallelLines.set(normalizeParallel(f.lines, points), f);
    }
  }


  // 既存ノードの証明が新しい候補より重ければ、IDを保ったまま根拠と理由を上書きする
  const tryRegisterOrImprove = (map, key, candidate) => {
    const newDeps = candidate.dependencies ?? [];
    if (!map.has(key)) {
      const assigned = assignId(candidate, newDeps);
      map.set(key, assigned);
      facts.push(assigned);
      return true;
    }

    const existing = map.get(key);
    // 初期事実（dependenciesが空）はすでに最短なので上書きしない
    if (!existing.dependencies || existing.dependencies.length === 0) {
      return false;
    }

    const oldCost = countTotalSteps(existing.dependencies, facts);
    const newCost = countTotalSteps(newDeps, facts);

    // 循環依存の防止：新しい根拠の中に自分自身のIDが含まれていたらスキップ
    if (isAncestor(existing.id, newDeps, facts)) return false;


    if (newCost < oldCost) {
      existing.dependencies = newDeps;
      existing.bridgeEqualities = candidate.bridgeEqualities; // ★この1行を追加
      if (candidate.reason !== undefined) existing.reason = candidate.reason;
      if (candidate.rule !== undefined) existing.rule = candidate.rule;
      if (candidate.source !== undefined) existing.source = candidate.source;
      if (candidate.highlightSegments !== undefined) {
        existing.highlightSegments = candidate.highlightSegments;
      }
      if (candidate.highlightArcs !== undefined) {
        existing.highlightArcs = candidate.highlightArcs;
      }
      return true;
    }
    return false;
  };

  const appendNewFacts = candidates => {
    let added = false;
    for (const f of candidates) {
      if (f.type === "equal_length" && f.segments?.length === 2) {
        const key = normalizeEqualLength(f.segments);
        if (tryRegisterOrImprove(bestEqualLengths, key, f)) added = true;
      } else if (f.type === "equal_angle" && f.angles?.length === 2) {
        const key = normalizeEqualAnglePair(f.angles, points);
        if (tryRegisterOrImprove(bestEqualAngles, key, f)) added = true;
      } else if (f.type === "right_angle" && f.angle?.length === 3) {
        const key = normalizeAngle(f.angle, points);
        if (tryRegisterOrImprove(bestRightAngles, key, f)) added = true;
      } else if (f.type === "congruent_triangle" && f.triangles?.length === 2) {
        const [[A, B, C], [D, E, F]] = f.triangles;
        const key = [`${A}-${D}`, `${B}-${E}`, `${C}-${F}`].sort().join("|");
        if (tryRegisterOrImprove(bestCongruences, key, f)) added = true;
      } else if (f.type === "similar_triangle" && f.triangles?.length === 2) {
        const [[A, B, C], [D, E, F]] = f.triangles;
        const key = [`${A}-${D}`, `${B}-${E}`, `${C}-${F}`].sort().join("|");
        if (tryRegisterOrImprove(bestSimilarities, key, f)) added = true;
      } else if (f.type === "parallel" && f.lines?.length === 2) { // ← 追加
        const key = normalizeParallel(f.lines, points);
        if (tryRegisterOrImprove(bestParallelLines, key, f)) added = true;
      }

    }
    return added;
  };


  let changed = true;
  let loopCount = 0;
  const MAX_LOOPS = 5;

  while (changed && loopCount < MAX_LOOPS) {
    changed = false;
    loopCount++;

    // 0. 推移律（最短根拠パスIDが内部で自動付与済み）
    if (appendNewFacts(extractEqualLengthTransitivityResults(facts))) changed = true;
    if (appendNewFacts(extractEqualAngleTransitivityResults(facts, points))) changed = true;
    if (appendNewFacts(extractParallelTransitivityResults(facts, points))) changed = true;


    // 1. 平行線関係（平行線のfact.idが内部で自動付与済み）
    if (appendNewFacts(extractParallelFromAnglesFacts(geometry, points, facts))) changed = true;

    if (appendNewFacts(extractAlternateAngleFacts(geometry, points, facts))) changed = true;
    if (appendNewFacts(extractCorrespondingAngleFacts(geometry, points, facts))) changed = true;

    // 2. 二等辺三角形（辺→角、角→辺：根拠IDが内部で自動付与済み）
    if (appendNewFacts(extractIsoscelesBaseAngleFacts(triangles, facts, points))) changed = true;
    if (appendNewFacts(extractIsoscelesEqualSidesFacts(triangles, facts, points))) changed = true;

    // 3. 線分の式の組み合わせ（線分の加法IDと等長IDが内部で自動付与済み）
    if (appendNewFacts(deduceSegmentEquations(facts, uniqueSegmentAdditionResults))) changed = true;

    // 4. 角度の式の組み合わせ（角の加法・外角定理・内角の和・等角IDが内部で自動付与済み）
    const currentRightAngles = [
      ...initialRightAngleResults,
      ...facts.filter(f => f.type === "right_angle")
    ];
    if (
      appendNewFacts(
        deduceAngleEquations(
          facts,
          angleAdditionResults,
          triangleAngleSumResults,
          triangleExteriorAngleResults,
          straightAngleResults,
          currentRightAngles,
          angleRelationResults,
          points
        )
      )
    ) {
      changed = true;
    }

    // 5. 三角形の合同条件（合同IDと派生する辺・角の紐付けを直接実施）
    const latestRightAngles = [
      ...initialRightAngleResults,
      ...facts.filter(f => f.type === "right_angle")
    ];
    const congruenceBundles = extractTriangleCongruenceFacts(
      triangles,
      facts,
      latestRightAngles,
      points,
      getOrCreateCommonSideId,
      getOrCreateCommonAngleId
    );

    for (const { congruenceFact, derivedFacts } of congruenceBundles) {
      if (appendNewFacts([congruenceFact])) {
        changed = true;
      }
      const congId = congruenceFact.id;
      for (const derived of derivedFacts) {
        derived.dependencies = congId ? [congId] : [];
        if (appendNewFacts([derived])) {
          changed = true;
        }
      }
    }

    // 6. 三角形の相似条件（相似IDと派生する角の紐付けを直接実施）
    const similarityBundles = extractTriangleSimilarityFacts(
      triangles,
      facts,
      latestRightAngles,
      points,
      getOrCreateCommonAngleId
    );

    for (const { similarityFact, derivedFacts } of similarityBundles) {
      if (appendNewFacts([similarityFact])) {
        changed = true;
      }
      const simId = similarityFact.id;
      for (const derived of derivedFacts) {
        derived.dependencies = simId ? [simId] : [];
        if (appendNewFacts([derived])) {
          changed = true;
        }
      }
    }
  }

  // --- フェーズ3：結果の整形とゴール逆算 ---
  const equalLengthResults = extractEqualLengthResults(facts).map(r => {
    const orig = facts.find(
      f =>
        f.type === "equal_length" &&
        normalizeEqualLength(f.segments) === normalizeEqualLength(r.segments) &&
        (f.source ?? "") === (r.source ?? "") &&
        JSON.stringify(f.triangle ?? null) === JSON.stringify(r.triangle ?? null)
    );
    return orig
      ? {
        ...r,
        id: orig.id,
        numericId: orig.numericId,
        dependencies: orig.dependencies,
        bridgeEqualities: orig.bridgeEqualities, // ★追加
        triangle: orig.triangle,
        equalAngles: orig.equalAngles
      }
      : assignId(r);
  });

  const equalAngleResults = extractEqualAngleResults(facts, points).map(r => {
    const orig = facts.find(
      f =>
        f.type === "equal_angle" &&
        normalizeEqualAnglePair(f.angles, points) === normalizeEqualAnglePair(r.angles, points) &&
        (f.source ?? "") === (r.source ?? "") &&
        JSON.stringify(f.triangle ?? null) === JSON.stringify(r.triangle ?? null)
    );
    return orig
      ? {
        ...r,
        id: orig.id,
        numericId: orig.numericId,
        dependencies: orig.dependencies,
        bridgeEqualities: orig.bridgeEqualities, // ★追加
        arc: orig.arc,
        arcs: orig.arcs,
        parallelSegments: orig.parallelSegments,
        triangle: orig.triangle,
        equalSegments: orig.equalSegments
      }
      : assignId(r);
  });

  // 元の fact.id と dependencies を維持したまま整形
  const parallelResults = extractParallelResults(facts, points);
  const diameterResults = extractDiameterResults(facts);

  const deducedRightAngleResults = facts.filter(f => f.type === "right_angle");
  const allRightAngleResults = [...initialRightAngleResults, ...deducedRightAngleResults];
  const congruentTriangleResults = facts.filter(f => f.type === "congruent_triangle");
  const similarTriangleResults = facts.filter(f => f.type === "similar_triangle");

  const results = [
    ...uniqueSegmentAdditionResults,
    ...equalLengthResults,
    ...equalAngleResults,
    ...angleRelationResults,
    ...allRightAngleResults,
    ...congruentTriangleResults,
    ...similarTriangleResults,
    ...parallelResults,
    ...diameterResults,
    ...triangleAngleSumResults,
    ...triangleExteriorAngleResults,
    ...straightAngleResults,
    ...angleAdditionResults
  ];

  // ゴールまでの最短証明ステップを構築
  const proofSteps = buildProofPath(results, geometry.goal, points);

  return {
    points,
    facts,
    results,
    proofSteps
  };
}