import { useEffect, useRef } from 'react';
import { Slider } from './Slider';

interface ProofViewProps {
  proofCanvas: HTMLCanvasElement | null;
  lineOpacity: number;
  inkOpacity: number;
  onLineOpacity: (v: number) => void;
  onInkOpacity: (v: number) => void;
  onClose: () => void;
}

/** 试印弹窗：纸面 + 墨线版 + 本版墨色沉积 */
export function ProofView({ proofCanvas, lineOpacity, inkOpacity, onLineOpacity, onInkOpacity, onClose }: ProofViewProps) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const target = ref.current;
    if (!target || !proofCanvas) return;
    target.width = proofCanvas.width;
    target.height = proofCanvas.height;
    target.getContext('2d')!.drawImage(proofCanvas, 0, 0);
  }, [proofCanvas]);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>试印效果（与墨线版叠合）</h3>
          <button className="btn tiny" onClick={onClose}>关闭</button>
        </div>
        <div className="proof-stage">
          <canvas ref={ref} className="proof-canvas" />
        </div>
        <div className="proof-controls">
          <Slider label="本版墨层" value={inkOpacity} min={0} max={1} step={0.01} format={(v) => `${Math.round(v * 100)}%`} onChange={onInkOpacity} />
          <Slider label="墨线版" value={lineOpacity} min={0} max={1} step={0.01} format={(v) => `${Math.round(v * 100)}%`} onChange={onLineOpacity} />
        </div>
      </div>
    </div>
  );
}
