interface InkReadoutProps {
  hoverInk: number | null;
  hoverMM: { x: number; y: number } | null;
  rectInk: number | null;
  rectStd: number | null;
}

/** 笔刷旁的墨色深浅读数（固定在视图右上角，跟随当前指针/选区更新） */
export function InkReadout({ hoverInk, hoverMM, rectInk, rectStd }: InkReadoutProps) {
  return (
    <div className="ink-readout">
      <div className="readout-title">墨色读数</div>
      <div className="readout-row">
        <span>指针处</span>
        <strong>{hoverInk === null ? '—' : `${Math.round(hoverInk * 100)}%`}</strong>
      </div>
      <div className="ink-bar">
        <div className="ink-bar-fill" style={{ width: `${(hoverInk ?? 0) * 100}%` }} />
      </div>
      {hoverMM && (
        <div className="muted small coord">
          x {hoverMM.x.toFixed(1)} / y {hoverMM.y.toFixed(1)} mm
        </div>
      )}
      <div className="readout-row" style={{ marginTop: 8 }}>
        <span>选区均值</span>
        <strong>{rectInk === null ? '—' : `${Math.round(rectInk * 100)}%`}</strong>
      </div>
      <div className="readout-row">
        <span>沉积均匀度</span>
        <strong>{rectStd === null ? '—' : `σ ${(rectStd * 100).toFixed(1)}`}</strong>
      </div>
    </div>
  );
}
