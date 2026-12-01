import { ViewportElement } from './viewport-element';
import { ToolbarElement } from './toolbar-element';
import { SunPanel } from './sun-panel';
import { FogPanel } from './fog-panel';
import { CameraPanel } from './camera-panel';
import { VegetationPanel } from './vegetation-panel';
import { TimelineElement } from './timeline-element';
import { PresenceBar } from './presence-bar';

const REGISTRY: Array<[string, CustomElementConstructor]> = [
  ['valley-viewport', ViewportElement],
  ['valley-toolbar', ToolbarElement],
  ['valley-sun-panel', SunPanel],
  ['valley-fog-panel', FogPanel],
  ['valley-camera-panel', CameraPanel],
  ['valley-vegetation-panel', VegetationPanel],
  ['valley-timeline', TimelineElement],
  ['valley-presence', PresenceBar],
];

/** 注册自定义元素；HMR/重复调用时防御性跳过。 */
export function registerComponents(): void {
  for (const [name, ctor] of REGISTRY) {
    if (!customElements.get(name)) customElements.define(name, ctor);
  }
}
