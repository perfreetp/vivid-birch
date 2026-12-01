import { Color, FOG_EXP, FOG_EXP2, FOG_LINEAR, FOG_NONE } from 'playcanvas';
import type { AppBase } from 'playcanvas';
import type { AtmosphereState } from '../../state/schema';

const FOG_MAP = { FOG_NONE, FOG_EXP, FOG_EXP2, FOG_LINEAR } as const;

/** 全局空气透视：原地改 scene.fog（FogParams 是只读访问器对象，不可替换）。 */
export class AtmosphereAdapter {
  constructor(private readonly app: AppBase) {}

  apply(state: AtmosphereState): void {
    const fog = this.app.scene.fog;
    fog.type = FOG_MAP[state.fogType];
    fog.color = new Color(state.fogColor[0], state.fogColor[1], state.fogColor[2]);
    fog.density = state.fogDensity;
  }
}
