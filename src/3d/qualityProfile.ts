import type { ManorQualityProfile, ManorQualityTier } from './types.ts';

export interface WebGLProbeResult {
  supported: boolean;
  isSoftwareGl: boolean;
  rendererName: string;
  reason?: string;
}

const SOFTWARE_GL_PATTERN = /SwiftShader|llvmpipe|softpipe|Software|Basic Render|Microsoft Basic/i;

export function detectWebGLSupport(
  createCanvas: (() => HTMLCanvasElement | null) | undefined =
    typeof document !== 'undefined' ? () => document.createElement('canvas') : undefined
): WebGLProbeResult {
  if (!createCanvas) {
    return {
      supported: false,
      isSoftwareGl: true,
      rendererName: 'unavailable',
      reason: '3D scene requires a browser display surface.',
    };
  }

  let canvas: HTMLCanvasElement | null = null;
  try {
    canvas = createCanvas();
  } catch {
    canvas = null;
  }

  if (!canvas || typeof canvas.getContext !== 'function') {
    return {
      supported: false,
      isSoftwareGl: true,
      rendererName: 'unavailable',
      reason: 'Browser canvas context is unavailable.',
    };
  }

  try {
    const gl =
      (canvas.getContext('webgl2') as WebGL2RenderingContext | null) ??
      (canvas.getContext('webgl') as WebGLRenderingContext | null) ??
      (canvas.getContext('experimental-webgl') as WebGLRenderingContext | null);

    if (!gl) {
      return {
        supported: false,
        isSoftwareGl: true,
        rendererName: 'none',
        reason: 'WebGL is not supported or is disabled in this browser.',
      };
    }

    let rendererName = 'unknown';
    try {
      const debugExt = gl.getExtension('WEBGL_debug_renderer_info');
      const param = debugExt ? debugExt.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      rendererName = String(gl.getParameter(param) ?? 'unknown');
    } catch {
      rendererName = 'unknown';
    }

    try {
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    } catch {
      // Ignore cleanup failures on probe contexts
    }

    return {
      supported: true,
      isSoftwareGl: SOFTWARE_GL_PATTERN.test(rendererName),
      rendererName,
    };
  } catch {
    return {
      supported: false,
      isSoftwareGl: true,
      rendererName: 'error',
      reason: 'WebGL initialization probe failed.',
    };
  }
}

export function resolveManorQualityProfile(options: {
  viewportWidth: number;
  devicePixelRatio?: number;
  isSoftwareGl?: boolean;
  isCoarsePointer?: boolean;
}): ManorQualityProfile {
  const isSoftwareGl = Boolean(options.isSoftwareGl);
  const isMobileViewport =
    options.viewportWidth < 768 || Boolean(options.isCoarsePointer);
  const rawDpr =
    typeof options.devicePixelRatio === 'number' && options.devicePixelRatio > 0
      ? options.devicePixelRatio
      : 1;

  if (isSoftwareGl) {
    return {
      tier: 'software_safe',
      isSoftwareGl: true,
      isMobileViewport,
      antialias: false,
      shadowsEnabled: false,
      shadowMapSize: 512,
      maxPixelRatio: 1,
      targetFps: 15,
      useEnvironmentMap: true,
    };
  }

  if (isMobileViewport) {
    const tier: ManorQualityTier = 'mobile_conservative';
    return {
      tier,
      isSoftwareGl: false,
      isMobileViewport: true,
      antialias: false,
      shadowsEnabled: false,
      shadowMapSize: 512,
      maxPixelRatio: Math.min(rawDpr, 1.25),
      targetFps: 30,
      useEnvironmentMap: true,
    };
  }

  return {
    tier: 'desktop',
    isSoftwareGl: false,
    isMobileViewport: false,
    antialias: true,
    shadowsEnabled: true,
    shadowMapSize: 1024,
    maxPixelRatio: Math.min(rawDpr, 1.5),
    targetFps: 60,
    useEnvironmentMap: true,
  };
}
