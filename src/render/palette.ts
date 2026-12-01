/** 测绘图版配色（接近传统黑白蓝图，少量功能色） */
export const PALETTE = {
  sheetFill: '#fbfaf6',
  sheetBorder: '#222222',
  titleBand: '#e8e2d4',
  wall: '#1c1c1c',
  houseFill: '#dcd6c8',
  houseStroke: '#333333',
  houseSelected: '#c9d8ea',
  step: '#444444',
  entrance: '#b33a2a',
  sectionLine: '#1f4e79',
  dimension: '#5a5a5a',
  leader: '#1f4e79',
  road: '#7a6a55',
  roadFill: '#efe9dd',
  slope: '#c2691f',
  slopeTag: '#a8541a',
  datum: '#8a8a8a',
  sectionGround: '#1c1c1c',
  sectionRoof: '#333333',
  sectionPlatform: '#555555',
  tableLine: '#444444',
  tableHead: '#efe9db',
  text: '#222222',
  selected: '#1565c0',
  preview: '#2e7d32',
  hole: '#fbfaf6', // 孔洞段用图版底色覆盖
} as const;

/** 线宽（毫米，与模型坐标同尺度） */
export const STROKE = {
  wall: 140,
  house: 90,
  thin: 35,
  medium: 70,
  sectionGround: 120,
  road: 90,
  slope: 160,
  border: 70,
} as const;

export const TEXT_SIZE = {
  title: 520,
  sheetLabel: 420,
  label: 320,
  dim: 300,
  table: 280,
  small: 240,
} as const;

export const FONT = '"Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", sans-serif';
