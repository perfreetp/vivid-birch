import {
  AppBase,
  AppOptions,
  CameraComponentSystem,
  LightComponentSystem,
  RenderComponentSystem,
  TextureHandler,
  ContainerHandler,
  createGraphicsDevice,
  DEVICETYPE_WEBGPU,
  DEVICETYPE_WEBGL2,
  FILLMODE_FILL_WINDOW,
  RESOLUTION_AUTO,
  type GraphicsDevice,
} from 'playcanvas';

export interface EngineHandle {
  app: AppBase;
  device: GraphicsDevice;
  destroy: () => void;
}

/**
 * PlayCanvas v2 独立启动：WebGPU 优先、自动回退 WebGL2。
 * 只注册用到的组件系统以利于 tree-shaking；生命周期由 SceneController 统一管理。
 */
export async function bootstrapEngine(canvas: HTMLCanvasElement): Promise<EngineHandle> {
  const device = await createGraphicsDevice(canvas, {
    deviceTypes: [DEVICETYPE_WEBGPU, DEVICETYPE_WEBGL2],
    antialias: true,
    depth: true,
    stencil: false,
    powerPreference: 'high-performance',
  });

  const options = new AppOptions();
  options.graphicsDevice = device;
  options.componentSystems = [
    RenderComponentSystem,
    CameraComponentSystem,
    LightComponentSystem,
  ];
  options.resourceHandlers = [TextureHandler, ContainerHandler];

  const app = new AppBase(canvas);
  app.init(options);
  app.setCanvasResolution(RESOLUTION_AUTO);
  app.setCanvasFillMode(FILLMODE_FILL_WINDOW);
  app.start();

  const destroy = () => {
    try {
      app.destroy();
    } finally {
      // WebGL 下显式丢失上下文，避免浏览器上下文数量上限
      const gl = (canvas as HTMLCanvasElement & { getContext?: (kind: string) => WebGLRenderingContext | null }).getContext?.('webgl2');
      const ext = gl?.getExtension('WEBGL_lose_context');
      ext?.loseContext();
    }
  };

  return { app, device, destroy };
}
