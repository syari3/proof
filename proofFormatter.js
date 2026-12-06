// 数値を丸数字に変換（1 -> ①, 2 -> ② ...）
function toCircledNumber(num) {
  if (num >= 1 && num <= 20) {
    return String.fromCharCode(0x2460 + num - 1);
  }
  return `(${num})`;
}

// 証明の冒頭宣言（ゴールに応じた書き出し）を作る
function formatOpening(goal) {
  if (!goal) return "";

  if (goal.type === "congruent_triangle" || goal.type === "similar_triangle") {
    const [tri1, tri2] = goal.triangles;
    return `△${tri1.join("")} と △${tri2.join("")} において、`;
  }

  if (goal.type === "equal_length") {
    const [seg1, seg2] = goal.segments;
    // 同じ三角形の2辺（二等辺三角形の証明）になる場合が多い
    const common = seg1.find(p => seg2.includes(p));
    if (common) {
      const others = [...seg1, ...seg2].filter(p => p !== common);
      if (others.length === 2) {
        return `△${common}${others.join("")} において、`;
      }
    }
  }

  return "";
}

// 1ステップ分の根拠と結論を模範解答の1文に整形する
function formatStepSentence(step, isLastStep) {
  const numMark = toCircledNumber(step.stepNumber);

  // 前のステップ番号の引用（例: "①，②より、"）
  const deps = step.depNumbers ?? [];
  const depPrefix =
    deps.length > 0
      ? `${deps.map(toCircledNumber).join("，")}より、`
      : "";

  // 最終ステップ（合同・相似・結論の締め）
  if (isLastStep) {
    if (step.type === "congruent_triangle" || step.type === "similar_triangle") {
      // reason から条件部分（"1組の辺とその両端の角がそれぞれ等しい" など）を抽出
      const conditionPart = step.reason.split("において、")[1] ?? step.reason;
      return `${depPrefix}${conditionPart}ので、\n${step.conclusion}`;
    }
    if (step.type === "equal_length" && step.source === "isosceles_triangle_converse") {
      return `${depPrefix}2つの角が等しいので二等辺三角形となり、\n${step.conclusion}`;
    }
  }

  // 途中ステップの言い回し変換
  let reasonText = step.reason ?? "";

  if (reasonText.includes("構築定義より") || reasonText.includes("設定条件より") || reasonText.includes("構築条件によって")) {
    reasonText = "仮定より、";
  } else if (step.rule === "平行線の錯角") {
    reasonText = "平行線の錯角は等しいので、";
  } else if (step.rule === "平行線の同位角") {
    reasonText = "平行線の同位角は等しいので、";
  } else if (step.rule === "対頂角" || reasonText.includes("対頂角")) {
    reasonText = "対頂角は等しいので、";
  } else if (step.rule === "共通な辺") {
    reasonText = "共通な辺なので、";
  } else if (step.rule === "共通な角") {
    reasonText = "共通な角なので、";
  } else if (step.rule === "円の半径") {
    reasonText = "円の半径はすべて等しいので、";
  } else if (step.rule === "直径に対する円周角") {
    reasonText = "直径に対する円周角は90°なので、";
  } else if (step.rule === "線分の加法" || step.rule === "角の加法") {
    reasonText = "図より、";
  } else if (step.rule === "三角形の外角定理") {
    // "三角形FDCの外角は〜" -> "△FDCで、外角と内角の関係より、"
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
  } else if (reasonText.includes("円周角")) {
    // "弦 BC に対する同じ側の円周角より〜" -> "弧BCに対する円周角より、"
    const chordMatch = reasonText.match(/弦\s*([A-Z]{2})/);
    if (chordMatch) {
      reasonText = `弧${chordMatch[1]}に対する円周角より、`;
    } else {
      reasonText = `${reasonText.split("より")[0]}より、`;
    }
  } else if (
    step.rule === "等角関係の推移律" ||
    step.rule === "等長関係の推移律" ||
    step.rule?.startsWith("等式の性質")
  ) {
    // 推移律や等式の変形は「①，②より、」だけで自然につながる
    reasonText = "";
  } else {
    reasonText = reasonText ? `${reasonText}、\n` : "";
  }

  // 右端に丸数字を揃えるイメージで出力
  return `${depPrefix}${reasonText}${step.conclusion}  ……${numMark}`;
}

/**
 * proofSteps と goal から模範解答の全文テキストを生成する
 */
export function formatProofText(proofSteps, goal) {
  if (!proofSteps || proofSteps.length === 0) {
    return "";
  }

  const lines = [];
  const opening = formatOpening(goal);
  if (opening) {
    lines.push(opening);
  }

  proofSteps.forEach((step, index) => {
    const isLast = index === proofSteps.length - 1;
    lines.push(formatStepSentence(step, isLast));
  });

  return lines.join("\n");
}
