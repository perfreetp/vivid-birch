// 力学计算：闭合后力线偏移、生长板厚度敏感性
//
// 模型约定（演示用生物力学模型，公式在界面中完整可见）：
//   闭合 = 远端骨块绕铰链（外侧皮质/生长板层面）旋转 θ
//   铰链到膝关节中心的有效杠杆臂 D 由几何距离 D0 与生长板剩余厚度 t 共同决定：
//       D(t) = D0 + k·(tRef - t)
//   生长板变薄 → 剩余生长潜力下降、有效铰链-关节杠杆臂增大，
//   同样截骨角度下膝中心平移（= 力线在膝关节处的偏移）更敏感。
//   力线偏移 δ = D(t)·sin θ，方向：膝中心向内侧平移。

export const MECH = {
  D0: 26, // 铰链到膝中心的基础几何距离 mm
  tRef: 4, // 参考（完整）生长板厚度 mm
  k: 3.3, // 厚度敏感系数（每减薄 1 mm，有效杠杆臂增加量 mm）
  hipY: 125,
  ankleY: -58,
};

export function effectiveLeverArm(t) {
  return MECH.D0 + MECH.k * (MECH.tRef - t);
}

// 力线偏移（mm，正值 = 向内侧）
export function axisOffsetMm(t, thetaDeg) {
  const th = (thetaDeg * Math.PI) / 180;
  return effectiveLeverArm(t) * Math.sin(th);
}

// 敏感度：每度偏移 mm/deg（当前 θ 处数值微分）
export function sensitivityPerDeg(t, thetaDeg) {
  const dTheta = 0.1;
  const a = axisOffsetMm(t, Math.max(0, thetaDeg - dTheta));
  const b = axisOffsetMm(t, thetaDeg + dTheta);
  return (b - a) / (2 * dTheta);
}

// 解剖标志点（世界坐标，z=0 冠状面）
// hinge 为 performOsteotomy 返回的铰链；膝中心位于铰链内侧 + 下方 D(t)
export function landmarks(hinge, t) {
  const D = effectiveLeverArm(t);
  const knee = { x: hinge.x + 4, y: hinge.y - D, z: 0 };
  const hip = { x: 0, y: MECH.hipY, z: 0 };
  const ankle = { x: hinge.x + 2, y: MECH.ankleY, z: 0 };
  return { hip, knee, ankle, D };
}

// 绕铰链（z 轴）旋转一个点
export function rotateAround(p, hinge, thetaDeg) {
  const th = (thetaDeg * Math.PI) / 180;
  const c = Math.cos(th), s = Math.sin(th);
  const dx = p.x - hinge.x, dy = p.y - hinge.y;
  return {
    x: hinge.x + c * dx - s * dy,
    y: hinge.y + s * dx + c * dy,
    z: p.z ?? 0,
  };
}

// 预置外翻（-valgusDeg）应用在远端标志点上
export function preOpLandmarks(lm, hinge, valgusDeg) {
  return {
    hip: { ...lm.hip },
    knee: rotateAround(lm.knee, hinge, -valgusDeg),
    ankle: rotateAround(lm.ankle, hinge, -valgusDeg),
    D: lm.D,
  };
}

// 闭合后标志点：在预置外翻姿态上再绕铰链 +θ
export function postOpLandmarks(lm, hinge, valgusDeg, thetaDeg) {
  const pre = preOpLandmarks(lm, hinge, valgusDeg);
  return {
    hip: { ...pre.hip },
    knee: rotateAround(pre.knee, hinge, thetaDeg),
    ankle: rotateAround(pre.ankle, hinge, thetaDeg),
    D: lm.D,
  };
}

// 点 P 到直线 AB 的垂直距离（冠状面）
export function pointLineDistance(p, a, b) {
  const vx = b.x - a.x, vy = b.y - a.y;
  const wx = p.x - a.x, wy = p.y - a.y;
  const len = Math.hypot(vx, vy);
  return Math.abs(vx * wy - vy * wx) / len;
}
