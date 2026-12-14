
const SVG_NS = "http://www.w3.org/2000/svg";

// SVG要素を作る
function createSvgElement(tag) {
  return document.createElementNS(SVG_NS, tag);
}

// 2点間の距離を計算する
function distance(a, b) {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

// ラベルの8方向の配置候補を生成する
function getLabelCandidates(point, label) {
  const fontSize = 16;
  const gap = 8;
  const width = label.length * 10;
  const height = fontSize;

  const directions = [
    "top",
    "top_right",
    "right",
    "bottom_right",
    "bottom",
    "bottom_left",
    "left",
    "top_left"
  ];

  const candidates = [];

  for (const direction of directions) {
    let x;
    let y;

    switch (direction) {
      case "top":
        x = point.x - width / 2;
        y = point.y - gap;
        break;

      case "top_right":
        x = point.x + gap;
        y = point.y - gap;
        break;

      case "right":
        x = point.x + gap;
        y = point.y + height / 2;
        break;

      case "bottom_right":
        x = point.x + gap;
        y = point.y + gap + height;
        break;

      case "bottom":
        x = point.x - width / 2;
        y = point.y + gap + height;
        break;

      case "bottom_left":
        x = point.x - gap - width;
        y = point.y + gap + height;
        break;

      case "left":
        x = point.x - gap - width;
        y = point.y + height / 2;
        break;

      case "top_left":
        x = point.x - gap - width;
        y = point.y - gap;
        break;
    }

    // SVGの文字の座標（ベースライン）
    const textX = x;
    const textY = y;

    // 干渉判定に使う矩形
    const rect = {
      x: textX,
      y: textY - height,
      width: width,
      height: height
    };

    candidates.push({
      direction,
      textX,
      textY,
      rect
    });
  }

  return candidates;
}

// 線分が矩形内を通過する長さを計算する
function calculateSegmentRectOverlap(p1, p2, rect) {
  const padding = 3;

  // 矩形を少し拡大して、文字の周囲にも余裕を持たせる
  const left = rect.x - padding;
  const right = rect.x + rect.width + padding;
  const top = rect.y - padding;
  const bottom = rect.y + rect.height + padding;

  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;

  let tMin = 0;
  let tMax = 1;

  // x方向・y方向それぞれで範囲を絞る
  const boundaries = [
    [-dx, p1.x - left],
    [dx, right - p1.x],
    [-dy, p1.y - top],
    [dy, bottom - p1.y]
  ];

  for (const [p, q] of boundaries) {
    if (Math.abs(p) < 1e-12) {
      // 境界と平行で、かつ矩形の外側にある場合
      if (q < 0) {
        return 0;
      }

      continue;
    }

    const t = q / p;

    if (p < 0) {
      tMin = Math.max(tMin, t);
    } else {
      tMax = Math.min(tMax, t);
    }

    if (tMin > tMax) {
      return 0;
    }
  }

  // 矩形内にある線分の長さ
  const insideLength = Math.max(0, tMax - tMin);

  return insideLength * Math.hypot(dx, dy);
}

// 円周が矩形内を通過する長さを近似計算する
function calculateCircleRectOverlap(center, radius, rect) {
  const padding = 3;

  const left = rect.x - padding;
  const right = rect.x + rect.width + padding;
  const top = rect.y - padding;
  const bottom = rect.y + rect.height + padding;

  const samples = 360;
  let insideCount = 0;

  for (let i = 0; i < samples; i++) {
    const angle = (i / samples) * 2 * Math.PI;

    const x = center.x + radius * Math.cos(angle);
    const y = center.y + radius * Math.sin(angle);

    if (
      x >= left &&
      x <= right &&
      y >= top &&
      y <= bottom
    ) {
      insideCount++;
    }
  }

  // 円周のうち矩形内にある部分の長さを近似
  return (insideCount / samples) * 2 * Math.PI * radius;
}

// ラベル候補と線分・円との重なりスコアを計算する
function calculateLabelOverlap(
  candidate,
  points,
  segments,
  circles
) {
  let score = 0;

  // 線分との重なりを計算
  for (const [a, b] of segments) {
    const p1 = points[a];
    const p2 = points[b];

    score += calculateSegmentRectOverlap(
      p1,
      p2,
      candidate.rect
    );
  }

  // 円との重なりを計算
  for (const circleData of Object.values(circles)) {
    const center = points[circleData.center];

    score += calculateCircleRectOverlap(
      center,
      circleData.radius,
      candidate.rect
    );
  }

  return score;
}

// 8方向から最も重なりの少ないラベル配置を選ぶ
function chooseLabelPosition(
  point,
  label,
  points,
  segments,
  circles
) {
  const candidates = getLabelCandidates(point, label);

  let bestCandidate = null;
  let bestScore = Infinity;

  for (const candidate of candidates) {
    const score = calculateLabelOverlap(
      candidate,
      points,
      segments,
      circles
    );

    if (score < bestScore) {
      bestScore = score;
      bestCandidate = candidate;
    }
  }

  return {
    ...bestCandidate,
    score: bestScore
  };
}

// 点の座標を計算する（依存関係に応じて反復処理）
function calculatePoints(geometry, dynamicValues = {}) {
  const points = {};
  const definitions = Object.entries(geometry.points);

  // 固定点は最初に登録
  for (const [id, data] of definitions) {
    if (data.type === "fixed") {
      points[id] = { x: data.x, y: data.y };
    }
  }

  // 各点の計算を試みる。依存点が未計算なら null を返す。
  function tryCalculate(id, data) {
    const has = (...ids) => ids.every(pointId => points[pointId]);

    if (data.type === "fixed") return points[id];

    if (data.type === "dynamic_on_segment") {
      const [aId, bId] = data.segment;

      if (!has(aId, bId)) return null;

      const A = points[aId];
      const B = points[bId];

      // スライダーから渡された値（0～1）
      const t = dynamicValues[id] ?? 0.5;

      return {
        x: A.x + t * (B.x - A.x),
        y: A.y + t * (B.y - A.y)
      };
    }

    if (data.type === "dynamic_on_arc") {
      const circle = geometry.circles[data.circle];
      const [aId, bId] = data.arc;

      if (!circle || !has(circle.center, aId, bId)) return null;

      const O = points[circle.center];
      const A = points[aId];
      const B = points[bId];

      const t = dynamicValues[id] ?? 0.5;

      const angleA = Math.atan2(A.y - O.y, A.x - O.x);
      const angleB = Math.atan2(B.y - O.y, B.x - O.x);

      // 最短方向の角度差を求める
      let delta = angleB - angleA;

      while (delta > Math.PI) delta -= 2 * Math.PI;
      while (delta < -Math.PI) delta += 2 * Math.PI;

      const angle = angleA + t * delta;

      return {
        x: O.x + circle.radius * Math.cos(angle),
        y: O.y + circle.radius * Math.sin(angle)
      };
    }

    if (data.type === "on_circle") {
      const circle = geometry.circles[data.circle];
      if (!circle || !has(circle.center)) return null;

      const center = points[circle.center];
      const rad = data.angle * Math.PI / 180;

      return {
        x: center.x + circle.radius * Math.cos(rad),
        y: center.y - circle.radius * Math.sin(rad)
      };
    }

    if (data.type === "parallel_on_circle") {
      const circle = geometry.circles[data.circle];
      const [aId, bId] = data.parallel_to;

      if (!circle || !has(
        circle.center, data.through, aId, bId
      )) return null;

      const O = points[circle.center];
      const C = points[data.through];
      const A = points[aId];
      const B = points[bId];

      // ABの方向ベクトル
      const d = {
        x: B.x - A.x,
        y: B.y - A.y
      };

      const lengthSquared = d.x * d.x + d.y * d.y;

      if (lengthSquared < 1e-10) {
        throw new Error(`${id}: 平行線の方向を定義できません`);
      }

      // 円の中心からCへのベクトル
      const w = {
        x: C.x - O.x,
        y: C.y - O.y
      };

      // Cを通る平行線と円のもう一つの交点
      const t = -2 * (w.x * d.x + w.y * d.y)
        / lengthSquared;

      if (Math.abs(t) < 1e-10) {
        throw new Error(`${id}: 交点が定まりません`);
      }

      return {
        x: C.x + t * d.x,
        y: C.y + t * d.y
      };
    }

    if (data.type === "parallel_line_intersection") {
      const [p1Id, p2Id] = data.parallel_to;
      const [cId, dId] = data.intersect_line;

      if (!has(
        data.through, p1Id, p2Id, cId, dId
      )) return null;

      const P = points[data.through];
      const A = points[p1Id];
      const B = points[p2Id];
      const C = points[cId];
      const D = points[dId];

      // 平行線の方向ベクトル
      const r = {
        x: B.x - A.x,
        y: B.y - A.y
      };

      // 交差させる直線の方向ベクトル
      const s = {
        x: D.x - C.x,
        y: D.y - C.y
      };

      const cross = (u, v) => u.x * v.y - u.y * v.x;

      const denominator = cross(r, s);

      if (Math.abs(denominator) < 1e-10) {
        throw new Error(`${id}: 直線が平行で交点が定まりません`);
      }

      // CP = C - P
      const CP = {
        x: C.x - P.x,
        y: C.y - P.y
      };

      // P + t*r = C + u*s の t を求める
      const u = cross(CP, r) / denominator;

      return {
        x: C.x + u * s.x,
        y: C.y + u * s.y
      };
    }

    if (data.type === "opposite_on_circle") {
      const circle = geometry.circles[data.circle];

      if (!circle || !has(circle.center, data.point)) return null;

      const O = points[circle.center];
      const P = points[data.point];

      return {
        x: 2 * O.x - P.x,
        y: 2 * O.y - P.y
      };
    }

    if (data.type === "angle_bisector_on_circle") {
      const circle = geometry.circles[data.circle];
      const [arm1Id, arm2Id] = data.arms;

      if (!circle || !has(
        circle.center, data.vertex, arm1Id, arm2Id
      )) return null;

      const V = points[data.vertex];
      const P = points[arm1Id];
      const Q = points[arm2Id];
      const center = points[circle.center];

      // 頂点から各腕へのベクトル
      const v1 = {
        x: P.x - V.x,
        y: P.y - V.y
      };
      const v2 = {
        x: Q.x - V.x,
        y: Q.y - V.y
      };

      const len1 = Math.hypot(v1.x, v1.y);
      const len2 = Math.hypot(v2.x, v2.y);

      if (len1 === 0 || len2 === 0) {
        throw new Error(`${id}: 角を定義できません`);
      }

      // 各腕の単位ベクトル
      const u1 = {
        x: v1.x / len1,
        y: v1.y / len1
      };
      const u2 = {
        x: v2.x / len2,
        y: v2.y / len2
      };

      // 内角二等分線の方向
      const direction = {
        x: u1.x + u2.x,
        y: u1.y + u2.y
      };

      const dirLength = Math.hypot(
        direction.x, direction.y
      );

      if (dirLength < 1e-10) {
        throw new Error(`${id}: 内角二等分線の方向を定義できません`);
      }

      direction.x /= dirLength;
      direction.y /= dirLength;

      // V + t*direction と円との交点を求める
      const w = {
        x: V.x - center.x,
        y: V.y - center.y
      };

      const b = 2 * (
        w.x * direction.x + w.y * direction.y
      );

      const c = (
        w.x * w.x + w.y * w.y
        - circle.radius * circle.radius
      );

      const discriminant = b * b - 4 * c;

      if (discriminant < -1e-8) {
        throw new Error(`${id}: 交点が存在しません`);
      }

      const sqrtD = Math.sqrt(
        Math.max(0, discriminant)
      );

      const roots = [
        (-b + sqrtD) / 2,
        (-b - sqrtD) / 2
      ];

      // 頂点V自身を除き、正方向の交点を選ぶ
      const t = roots.find(t => t > 1e-8);

      if (t === undefined) {
        throw new Error(`${id}: 適切な交点がありません`);
      }

      return {
        x: V.x + t * direction.x,
        y: V.y + t * direction.y
      };
    }

    // 汎用的な等角条件：角1・角2のどちらにも未知点Xを含められる。
    // angle1 / angle2 はそれぞれ [始点, 頂点, 終点]。
    // 未知点は文字列 "X" で表す。
    if (data.type === "equal_angle_special_on_circle" ||
        data.type === "equal_angle_special_on_line") {
      const isCircle = data.type === "equal_angle_special_on_circle";
      const circle = isCircle ? geometry.circles[data.circle] : null;
      const [aId, bId] = isCircle ? [null, null] : data.line;

      if (isCircle && (!circle || !has(circle.center))) return null;
      if (!isCircle && !has(aId, bId)) return null;

      const required = [...new Set([
        ...data.angle1,
        ...data.angle2
      ].filter(v => v !== "X"))];

      if (!has(...required)) return null;

      if (
        data.angle1.filter(v => v === "X").length +
        data.angle2.filter(v => v === "X").length === 0
      ) {
        throw new Error(
          `${id}: angle1 または angle2 に未知点 "X" を含めてください`
        );
      }

      if (data.angle1.length !== 3 || data.angle2.length !== 3) {
        throw new Error(
          `${id}: angle1 / angle2 は3点配列で指定してください`
        );
      }

      const angleOf = (triple, X) => {
        const [a, v, b] = triple;

        const P = a === "X" ? X : points[a];
        const V = v === "X" ? X : points[v];
        const Q = b === "X" ? X : points[b];

        if (!P || !V || !Q) return null;

        const u = {
          x: P.x - V.x,
          y: P.y - V.y
        };

        const w = {
          x: Q.x - V.x,
          y: Q.y - V.y
        };

        if (
          Math.hypot(u.x, u.y) < 1e-12 ||
          Math.hypot(w.x, w.y) < 1e-12
        ) return null;

        return Math.atan2(
          Math.abs(u.x * w.y - u.y * w.x),
          u.x * w.x + u.y * w.y
        );
      };

      const residual = X => {
        const aa = angleOf(data.angle1, X);
        const ab = angleOf(data.angle2, X);

        return aa === null || ab === null
          ? null
          : Math.cos(aa) - Math.cos(ab);
      };

      const pointAt = t => isCircle
        ? {
            x: points[circle.center].x +
              circle.radius * Math.cos(t),
            y: points[circle.center].y +
              circle.radius * Math.sin(t)
          }
        : {
            x: points[aId].x +
              t * (points[bId].x - points[aId].x),
            y: points[aId].y +
              t * (points[bId].y - points[aId].y)
          };

      const lo = isCircle
        ? 0
        : (data.range?.[0] ?? -10);

      const hi = isCircle
        ? 2 * Math.PI
        : (data.range?.[1] ?? 10);

      if (
        !isCircle &&
        (
          hi <= lo ||
          distance(points[aId], points[bId]) < 1e-12
        )
      ) {
        throw new Error(
          `${id}: 探索範囲または直線が不正です`
        );
      }

      const steps = 1200;
      const roots = [];
      const samples = [];

      const f = t => residual(pointAt(t));

      for (let i = 0; i <= steps; i++) {
        const t = lo + (hi - lo) * i / steps;
        samples.push({ t, v: f(t) });
      }

      const addRoot = t => {
        if (
          Number.isFinite(t) &&
          !roots.some(r => Math.abs(r - t) < (hi - lo) * 1e-5)
        ) {
          roots.push(t);
        }
      };

      // 符号変化を二分法で精密化
      for (let i = 1; i < samples.length; i++) {
        const p = samples[i - 1];
        const q = samples[i];

        if (p.v === null || q.v === null) continue;

        if (Math.abs(p.v) < 1e-8) {
          addRoot(p.t);
        }

        if (p.v * q.v < 0) {
          let l = p.t;
          let r = q.t;
          let fl = p.v;

          for (let k = 0; k < 60; k++) {
            const m = (l + r) / 2;
            const fm = f(m);

            if (fm === null) break;

            if (Math.abs(fm) < 1e-13) {
              l = r = m;
              break;
            }

            if (fl * fm < 0) {
              r = m;
            } else {
              l = m;
              fl = fm;
            }
          }

          addRoot((l + r) / 2);
        }
      }

      // 符号が変わらない接触解も探索
      for (let i = 1; i < samples.length - 1; i++) {
        const p = samples[i - 1];
        const m = samples[i];
        const q = samples[i + 1];

        if (
          p.v === null ||
          m.v === null ||
          q.v === null ||
          Math.abs(m.v) > Math.abs(p.v) ||
          Math.abs(m.v) > Math.abs(q.v)
        ) continue;

        let l = p.t;
        let r = q.t;

        for (let k = 0; k < 50; k++) {
          const x = l + (r - l) * 0.381966;
          const y = l + (r - l) * 0.618034;

          const fx = f(x);
          const fy = f(y);

          if (fx === null || fy === null) break;

          if (Math.abs(fx) < Math.abs(fy)) {
            r = y;
          } else {
            l = x;
          }
        }

        const t = (l + r) / 2;

        if (Math.abs(f(t) ?? Infinity) < 1e-7) {
          addRoot(t);
        }
      }

      roots.sort((x, y) => x - y);

      if (!roots.length) {
        throw new Error(
          `${id}: 等角条件を満たす点が探索範囲内にありません`
        );
      }

      const index = data.solution ?? 0;

      if (
        !Number.isInteger(index) ||
        index < 0 ||
        index >= roots.length
      ) {
        throw new Error(
          `${id}: solution は0～${roots.length - 1}で指定してください`
        );
      }

      return pointAt(roots[index]);
    }

    if (data.type === "equal_angle_on_line") {
      const [lineAId, lineBId] = data.line;
      const [refStartId, refVertexId, refEndId] =
        data.reference_angle;
      const [arm1Id, arm2Id] = data.arms;

      if (!has(
        lineAId, lineBId,
        refStartId, refVertexId, refEndId,
        arm1Id, arm2Id
      )) return null;

      const A = points[lineAId];
      const B = points[lineBId];
      const P = points[arm1Id];
      const Q = points[arm2Id];

      const vector = (from, to) => ({
        x: to.x - from.x,
        y: to.y - from.y
      });

      const dot = (u, v) => u.x * v.x + u.y * v.y;
      const cross = (u, v) => u.x * v.y - u.y * v.x;

      const angleBetween = (u, v) => Math.atan2(
        Math.abs(cross(u, v)),
        dot(u, v)
      );

      // 基準角の大きさ
      const referenceAngle = angleBetween(
        vector(
          points[refVertexId],
          points[refStartId]
        ),
        vector(
          points[refVertexId],
          points[refEndId]
        )
      );

      // 角の両端を結ぶ弦
      const chord = vector(P, Q);
      const chordLength = Math.hypot(
        chord.x, chord.y
      );

      // 未知点が乗る直線
      const lineDirection = vector(A, B);
      const lineLengthSquared = dot(
        lineDirection,
        lineDirection
      );

      if (chordLength < 1e-10) {
        throw new Error(
          `${id}: 角の両端が一致しているため、角を作れません`
        );
      }

      if (lineLengthSquared < 1e-10) {
        throw new Error(
          `${id}: 点が乗る直線を定義できません`
        );
      }

      if (
        referenceAngle < 1e-10 ||
        Math.PI - referenceAngle < 1e-10
      ) {
        throw new Error(
          `${id}: 0°または180°の角では解を一意に構成できません`
        );
      }

      // ∠(P-X-Q) が基準角と等しくなる円の中心を求める
      const midpoint = {
        x: (P.x + Q.x) / 2,
        y: (P.y + Q.y) / 2
      };

      const offset = chordLength /
        (2 * Math.tan(referenceAngle));

      const perpendicular = {
        x: -chord.y / chordLength,
        y: chord.x / chordLength
      };

      const centerOffsets = Math.abs(offset) < 1e-10
        ? [0]
        : [offset, -offset];

      const candidates = [];
      const epsilon = 1e-8;

      for (const signedOffset of centerOffsets) {
        const center = {
          x: midpoint.x +
            perpendicular.x * signedOffset,
          y: midpoint.y +
            perpendicular.y * signedOffset
        };

        const radius = Math.hypot(
          P.x - center.x,
          P.y - center.y
        );

        // 直線と円の交点を求める
        const fromCenter = vector(center, A);

        const qa = lineLengthSquared;
        const qb = 2 * dot(fromCenter, lineDirection);
        const qc =
          dot(fromCenter, fromCenter) -
          radius * radius;

        const discriminant = qb * qb - 4 * qa * qc;

        if (discriminant < -epsilon) continue;

        const sqrtD = Math.sqrt(
          Math.max(0, discriminant)
        );

        const roots = [
          (-qb - sqrtD) / (2 * qa),
          (-qb + sqrtD) / (2 * qa)
        ];

        for (const t of roots) {
          // 線分上に限定する場合
          if (
            data.within_segment &&
            (t < -epsilon || t > 1 + epsilon)
          ) {
            continue;
          }

          const X = {
            x: A.x + t * lineDirection.x,
            y: A.y + t * lineDirection.y
          };

          // 実際に角度条件を満たすか確認
          const actualAngle = angleBetween(
            vector(X, P),
            vector(X, Q)
          );

          if (
            Math.abs(actualAngle - referenceAngle) > 1e-7
          ) {
            continue;
          }

          // 重複する解を除外
          if (!candidates.some(
            candidate => distance(candidate, X) < 1e-7
          )) {
            candidates.push(X);
          }
        }
      }

      if (candidates.length === 0) {
        throw new Error(
          `${id}: 指定された直線上に角度条件を満たす点がありません`
        );
      }

      // 複数解がある場合はsolutionで選択
      if (data.solution !== undefined) {
        if (
          !Number.isInteger(data.solution) ||
          data.solution < 0 ||
          data.solution >= candidates.length
        ) {
          throw new Error(
            `${id}: solution は0～${candidates.length - 1}の整数で指定してください`
          );
        }

        return candidates[data.solution];
      }

      if (candidates.length > 1) {
        throw new Error(
          `${id}: 条件を満たす点が${candidates.length}個あります。solutionで選択してください`
        );
      }

      return candidates[0];
    }

    if (data.type === "equal_distance_on_line") {
      const [lineAId, lineBId] = data.line;
      const [p1Id, p2Id] = data.points;

      if (!has(lineAId, lineBId, p1Id, p2Id)) return null;

      const A = points[lineAId];
      const B = points[lineBId];
      const P = points[p1Id];
      const Q = points[p2Id];

      // 直線ABの方向ベクトル
      const d = {
        x: B.x - A.x,
        y: B.y - A.y
      };

      // P,Qから等距離となる点Xを直線上に求める
      // X = A + t*d とおく
      const pq = {
        x: Q.x - P.x,
        y: Q.y - P.y
      };

      const denominator = 2 * (
        d.x * pq.x + d.y * pq.y
      );

      if (Math.abs(denominator) < 1e-10) {
        throw new Error(`${id}: 等距離条件を満たす交点が定まりません`);
      }

      const t = (
        (Q.x - A.x) * (Q.x - A.x)
        + (Q.y - A.y) * (Q.y - A.y)
        - (P.x - A.x) * (P.x - A.x)
        - (P.y - A.y) * (P.y - A.y)
      ) / denominator;

      return {
        x: A.x + t * d.x,
        y: A.y + t * d.y
      };
    }

    if (data.type === "equal_distance_on_circle" || data.type === "equal_arc_on_circle") {
      const circle = geometry.circles[data.circle];
      const [p1Id, p2Id] = data.equal_to;

      if (!circle || !has(
        circle.center, data.from,
        data.exclude_endpoint, p1Id, p2Id
      )) return null;

      const center1 = points[circle.center];
      const center2 = points[data.from];
      const target = points[data.exclude_endpoint];

      const radius2 = distance(points[p1Id], points[p2Id]);
      const radius1 = circle.radius;

      const dx = center2.x - center1.x;
      const dy = center2.y - center1.y;
      const d = Math.hypot(dx, dy);

      if (d === 0) {
        throw new Error(`${id}: 交点を計算できません（円の中心が一致）`);
      }

      const a = (radius1 * radius1 - radius2 * radius2 + d * d) / (2 * d);
      const h2 = radius1 * radius1 - a * a;

      if (h2 < -1e-8) {
        throw new Error(`${id}: 交点が存在しません`);
      }

      const h = Math.sqrt(Math.max(0, h2));

      const baseX = center1.x + (a / d) * dx;
      const baseY = center1.y + (a / d) * dy;

      const candidates = [
        {
          x: baseX + (-dy / d) * h,
          y: baseY + (dx / d) * h
        },
        {
          x: baseX - (-dy / d) * h,
          y: baseY - (dx / d) * h
        }
      ];

      const chosen = candidates.find(
        p => distance(p, target) > 1e-8
      );

      if (!chosen) {
        throw new Error(`${id}: 適切な解がありません`);
      }

      return chosen;
    }

    if (data.type === "equal_angle_on_circle") {
      const circle = geometry.circles[data.circle];
      const [refStartId, refVertexId, refEndId] = data.reference_angle;
      const [arcStartId, arcEndId] = data.arc;

      if (!circle || !has(
        circle.center,
        data.vertex,
        data.known_arm,
        refStartId, refVertexId, refEndId,
        arcStartId, arcEndId
      )) return null;

      const center = points[circle.center];
      const V = points[data.vertex];
      const K = points[data.known_arm];

      const R1 = points[refStartId];
      const R2 = points[refEndId];

      const arcStart = points[arcStartId];
      const arcEnd = points[arcEndId];

      // ベクトルの演算
      const cross = (u, v) => u.x * v.y - u.y * v.x;
      const dot = (u, v) => u.x * v.x + u.y * v.y;

      const vector = (P, Q) => ({
        x: Q.x - P.x,
        y: Q.y - P.y
      });

      // 基準角の大きさを求める
      const u = vector(points[refVertexId], R1);
      const v = vector(points[refVertexId], R2);

      const referenceAngle = Math.atan2(
        Math.abs(cross(u, v)),
        dot(u, v)
      );

      // V→Kを基準に、左右それぞれ回転させる
      const base = vector(V, K);
      const baseLength = Math.hypot(base.x, base.y);

      if (baseLength === 0) {
        throw new Error(`${id}: 基準となる腕を定義できません`);
      }

      const baseAngle = Math.atan2(base.y, base.x);

      const directions = [
        baseAngle + referenceAngle,
        baseAngle - referenceAngle
      ];

      // 円周上の点の角度（中心から見た角度）
      const circleAngle = P =>
        Math.atan2(P.y - center.y, P.x - center.x);

      // 角度を0～2πに正規化
      const normalizeAngle = angle =>
        (angle + 2 * Math.PI) % (2 * Math.PI);

      // 短い方の弧上にあるかを判定
      const startAngle = circleAngle(arcStart);
      const endAngle = circleAngle(arcEnd);
      const candidateArc = Math.abs(
        normalizeAngle(endAngle - startAngle)
      );

      // 半円の場合はどちら向きでも許容
      const useCCW = candidateArc <= Math.PI;

      const arcLength = useCCW
        ? normalizeAngle(endAngle - startAngle)
        : normalizeAngle(startAngle - endAngle);

      const isOnShortArc = P => {
        const angle = circleAngle(P);

        const distanceOnArc = useCCW
          ? normalizeAngle(angle - startAngle)
          : normalizeAngle(startAngle - angle);

        return distanceOnArc <= arcLength + 1e-8;
      };

      // Vから各方向に伸ばした直線と円との交点
      const candidates = directions.map(angle => {
        const direction = {
          x: Math.cos(angle),
          y: Math.sin(angle)
        };

        const w = vector(center, V);

        // |V + t*d - center|^2 = r^2
        const b = 2 * dot(w, direction);
        const c = dot(w, w) - circle.radius * circle.radius;

        const discriminant = b * b - 4 * c;

        if (discriminant < -1e-8) return null;

        const sqrtD = Math.sqrt(Math.max(0, discriminant));

        const roots = [
          (-b + sqrtD) / 2,
          (-b - sqrtD) / 2
        ];

        // V自身ではなく、Vから正方向にある交点を選ぶ
        const t = roots.find(t => t > 1e-8);

        if (t === undefined) return null;

        return {
          x: V.x + t * direction.x,
          y: V.y + t * direction.y
        };
      }).filter(Boolean);

      // 指定弧上の候補に絞る
      const chosen = candidates.find(isOnShortArc);

      if (!chosen) {
        throw new Error(`${id}: 指定された弧上に適切な解がありません`);
      }

      return chosen;
    }

    if (data.type === "equal_distance_on_segment") {
      const [aId, cId] = data.line;
      const [pId, qId] = data.equal_to;

      if (!has(
        aId, cId, data.from,
        pId, qId, data.exclude_endpoint
      )) return null;

      const A = points[aId];
      const C = points[cId];
      const P = points[data.from];
      const radius = distance(points[pId], points[qId]);

      const vx = C.x - A.x;
      const vy = C.y - A.y;
      const wx = A.x - P.x;
      const wy = A.y - P.y;

      const aa = vx * vx + vy * vy;
      const bb = 2 * (vx * wx + vy * wy);
      const cc = wx * wx + wy * wy - radius * radius;

      const discriminant = bb * bb - 4 * aa * cc;

      if (aa === 0 || discriminant < 0) {
        throw new Error(`${id}: 座標を計算できません`);
      }

      const roots = [
        (-bb + Math.sqrt(discriminant)) / (2 * aa),
        (-bb - Math.sqrt(discriminant)) / (2 * aa)
      ];

      const excluded = points[data.exclude_endpoint];
      const epsilon = 1e-8;

      const candidates = roots.filter(t => {
        const p = {
          x: A.x + t * vx,
          y: A.y + t * vy
        };

        return (
          t >= -epsilon &&
          t <= 1 + epsilon &&
          distance(p, excluded) >= epsilon
        );
      });

      if (!candidates.length) {
        throw new Error(`${id}: 線分上に適切な解がありません`);
      }

      const t = candidates[0];

      return {
        x: A.x + t * vx,
        y: A.y + t * vy
      };
    }

    if (data.type === "line_circle_second_intersection") {
      const [p1Id, p2Id] = data.line;
      const circle = geometry.circles[data.circle];

      if (!circle || !has(
        p1Id, p2Id, circle.center, data.known_point
      )) return null;

      const p1 = points[p1Id];
      const p2 = points[p2Id];
      const center = points[circle.center];
      const known = points[data.known_point];

      const dx = p2.x - p1.x;
      const dy = p2.y - p1.y;
      const fx = p1.x - center.x;
      const fy = p1.y - center.y;

      const a = dx * dx + dy * dy;
      const b = 2 * (fx * dx + fy * dy);
      const c = fx * fx + fy * fy - circle.radius * circle.radius;

      if (a === 0) {
        throw new Error(`${id}: 直線を定義できません`);
      }

      const discriminant = b * b - 4 * a * c;

      if (discriminant < 0) {
        throw new Error(`${id}: 交点が存在しません`);
      }

      const t1 = (-b + Math.sqrt(discriminant)) / (2 * a);
      const t2 = (-b - Math.sqrt(discriminant)) / (2 * a);

      const knownT =
        Math.abs(known.x - p1.x) < 1e-8 &&
        Math.abs(known.y - p1.y) < 1e-8
          ? 0
          : Math.abs(known.x - p2.x) < 1e-8 &&
            Math.abs(known.y - p2.y) < 1e-8
            ? 1
            : null;

      const t = knownT === null
        ? (Math.abs(t1) > Math.abs(t2) ? t1 : t2)
        : (Math.abs(t1 - knownT) > 1e-8 ? t1 : t2);

      return {
        x: p1.x + t * dx,
        y: p1.y + t * dy
      };
    }

    if (data.type === "perpendicular_projection") {
      const [aId, bId] = data.line;

      if (!has(data.point, aId, bId)) return null;

      const P = points[data.point];
      const A = points[aId];
      const B = points[bId];

      // 直線ABの方向ベクトル
      const d = {
        x: B.x - A.x,
        y: B.y - A.y
      };

      const lengthSquared = d.x * d.x + d.y * d.y;

      if (lengthSquared < 1e-10) {
        throw new Error(`${id}: 対象の直線を定義できません`);
      }

      // AからPへのベクトル
      const AP = {
        x: P.x - A.x,
        y: P.y - A.y
      };

      // APをAB方向に射影する係数
      const t = (
        AP.x * d.x + AP.y * d.y
      ) / lengthSquared;

      // 射影点を返す
      return {
        x: A.x + t * d.x,
        y: A.y + t * d.y
      };
    }

    if (data.type === "intersection") {
      const [aId, bId] = data.line1;
      const [cId, dId] = data.line2;

      if (!has(aId, bId, cId, dId)) return null;

      const A = points[aId];
      const B = points[bId];
      const C = points[cId];
      const D = points[dId];

      const r = {
        x: B.x - A.x,
        y: B.y - A.y
      };

      const s = {
        x: D.x - C.x,
        y: D.y - C.y
      };

      const cross = (u, v) => u.x * v.y - u.y * v.x;

      const denominator = cross(r, s);

      // 平行な直線
      if (Math.abs(denominator) < 1e-10) {
        throw new Error(`${id}: 直線が平行で交点が定まりません`);
      }

      const CA = {
        x: C.x - A.x,
        y: C.y - A.y
      };

      const t = cross(CA, s) / denominator;

      return {
        x: A.x + t * r.x,
        y: A.y + t * r.y
      };
    }

    // 未対応のタイプはこの段階では計算できない
    return null;
  }

  // 新たに計算できる点がなくなるまで走査を繰り返す
  let changed;

  do {
    changed = false;

    for (const [id, data] of definitions) {
      if (points[id]) continue;

      const result = tryCalculate(id, data);

      if (result && Number.isFinite(result.x) && Number.isFinite(result.y)) {
        points[id] = result;
        changed = true;
      }
    }
  } while (changed);

  const unresolved = definitions
    .filter(([id]) => !points[id])
    .map(([id, data]) => `${id}(${data.type})`);

  if (unresolved.length) {
    throw new Error(
      `計算できない点: ${unresolved.join(", ")}。依存点が未計算か、未対応の条件タイプです。`
    );
  }

  return points;
}

// 図形を描画する
function renderGeometry(geometry, svg, options = {}) {
  // 前の描画を消す
  svg.replaceChildren();

  // 点の座標を計算
  const points = calculatePoints(
    geometry,
    options.dynamicValues ?? {}
  );

  // 円を描画
  for (const circleData of Object.values(geometry.circles)) {
    const center = points[circleData.center];

    const circle = createSvgElement("circle");

    circle.setAttribute("cx", center.x);
    circle.setAttribute("cy", center.y);
    circle.setAttribute("r", circleData.radius);
    circle.setAttribute("fill", "none");
    circle.setAttribute("stroke", "black");
    circle.setAttribute("stroke-width", "2");

    svg.appendChild(circle);
  }

  // 線分を描画
  for (const segmentData of geometry.segments) {
    const [a, b] = segmentData;

    const segment = createSvgElement("line");

    segment.setAttribute("x1", points[a].x);
    segment.setAttribute("y1", points[a].y);
    segment.setAttribute("x2", points[b].x);
    segment.setAttribute("y2", points[b].y);
    segment.setAttribute("stroke", "black");
    segment.setAttribute("stroke-width", "2");

    svg.appendChild(segment);
  }

    // 点とラベルを描画
  for (const [id, pointData] of Object.entries(points)) {
    // 点を描画
    const point = createSvgElement("circle");

    point.setAttribute("cx", pointData.x);
    point.setAttribute("cy", pointData.y);
    point.setAttribute("r", "4");
    point.setAttribute("fill", "black");

    svg.appendChild(point);

    // ラベルを描画
    if (geometry.display.pointLabels) {
      const position = chooseLabelPosition(
        pointData,
        id,
        points,
        geometry.segments,
        geometry.circles
      );

      const label = createSvgElement("text");

      label.setAttribute("x", position.textX);
      label.setAttribute("y", position.textY);
      label.setAttribute("font-size", "16");
      label.textContent = id;

      svg.appendChild(label);
    }
  }

  return points;
}

// 条件を満たす動点の位置を探す
function findDynamicParameter(geometry) {
  const condition = geometry.condition;

  const supported = [
    "equal_angle",
    "equal_length",
    "parallel",
    "perpendicular",
    "collinear",
    "diameter",
    "equal_ratio"
  ];

  if (!condition || !supported.includes(condition.type)) {
    throw new Error("対応していない条件です");
  }

  const pointId = condition.solve_for;
  const pointData = geometry.points[pointId];

  if (
    !pointData ||
    !["dynamic_on_segment", "dynamic_on_arc"].includes(pointData.type)
  ) {
    throw new Error(`${pointId} は対応している動点ではありません`);
  }

  const cross = (u, v) => u.x * v.y - u.y * v.x;
  const dot = (u, v) => u.x * v.x + u.y * v.y;
  const vec = (a, b) => ({
    x: b.x - a.x,
    y: b.y - a.y
  });

  function evaluate(t) {
    try {
      const points = calculatePoints(geometry, {
        [pointId]: t
      });

      const get = id => {
        if (!points[id]) {
          throw new Error(`点 ${id} が計算できません`);
        }
        return points[id];
      };

      const lv = pair => vec(get(pair[0]), get(pair[1]));

      let value;

      switch (condition.type) {
        case "equal_angle": {
          const angle = ([a, vertex, b]) => {
            const V = get(vertex);
            const u = vec(V, get(a));
            const v = vec(V, get(b));

            // ★追加：2点が重なって辺の長さが0になった場合は角を定義できないため null を返す
            if (Math.hypot(u.x, u.y) < 1e-9 || Math.hypot(v.x, v.y) < 1e-9) {
              return null;
            }

            return Math.atan2(
              Math.abs(cross(u, v)),
              dot(u, v)
            );
          };

          const a1 = angle(condition.angle1);
          const a2 = angle(condition.angle2);
          if (a1 === null || a2 === null) return null;

          value = Math.cos(a1) - Math.cos(a2);

          break;
        }


        case "equal_length": {
          const len = pair =>
            distance(get(pair[0]), get(pair[1]));

          value =
            len(condition.length1) -
            len(condition.length2);

          break;
        }

        case "parallel": {
          value = cross(
            lv(condition.line1),
            lv(condition.line2)
          );
          break;
        }

        case "perpendicular": {
          value = dot(
            lv(condition.line1),
            lv(condition.line2)
          );
          break;
        }

        case "collinear": {
          const [a, b, c] = condition.points.map(get);

          value = cross(
            vec(a, b),
            vec(a, c)
          );

          break;
        }

        case "diameter": {
          const circle = geometry.circles[condition.circle];

          if (!circle) {
            throw new Error("指定円がありません");
          }

          const O = get(circle.center);
          const [a, b] = condition.points.map(get);
          const radius = circle.radius;

          value =
            dot(vec(O, a), vec(O, b)) +
            radius * radius;

          break;
        }

        case "equal_ratio": {
          const len = pair =>
            distance(get(pair[0]), get(pair[1]));

          value =
            len(condition.ratio1[0]) *
              len(condition.ratio2[1]) -
            len(condition.ratio2[0]) *
              len(condition.ratio1[1]);

          break;
        }
      }

      return Number.isFinite(value) ? value : null;

    } catch {
      return null;
    }
  }

    const steps = 100;
  const roots = [];
  const tMin = 1e-3;
  const tMax = 1 - 1e-3;

  let previousT = null;
  let previousValue = null;

  for (let i = 0; i <= steps; i++) {
    const t = tMin + (tMax - tMin) * (i / steps);
    const value = evaluate(t);


    if (value === null) {
      previousT = null;
      previousValue = null;
      continue;
    }

    if (Math.abs(value) < 1e-9) {
      roots.push(t);
    }

    if (
      previousT !== null &&
      previousValue * value < 0
    ) {
      let left = previousT;
      let right = t;
      let leftValue = previousValue;

      for (let j = 0; j < 60; j++) {
        const middle = (left + right) / 2;
        const middleValue = evaluate(middle);

        if (middleValue === null) break;

        if (Math.abs(middleValue) < 1e-12) {
          left = right = middle;
          break;
        }

        if (leftValue * middleValue < 0) {
          right = middle;
        } else {
          left = middle;
          leftValue = middleValue;
        }
      }

      roots.push((left + right) / 2);
    }

    previousT = t;
    previousValue = value;
  }

  const uniqueRoots = roots
    .sort((a, b) => a - b)
    .filter(
      (t, i, arr) =>
        i === 0 ||
        Math.abs(t - arr[i - 1]) > 1e-5
    );

  if (!uniqueRoots.length) {
    throw new Error(
      "条件を満たす動点の位置が見つかりませんでした"
    );
  }

  const solutionIndex = condition.solution ?? 0;

  if (
    !Number.isInteger(solutionIndex) ||
    solutionIndex < 0 ||
    solutionIndex >= uniqueRoots.length
  ) {
    throw new Error("指定された解が見つかりません");
  }

  return uniqueRoots[solutionIndex];
}

export { renderGeometry, findDynamicParameter, calculatePoints };