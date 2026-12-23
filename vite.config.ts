import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig, loadEnv} from 'vite';

export default defineConfig(({mode}) => {
  const env = loadEnv(mode, process.cwd(), '');

  // Safe PUBLIC-ONLY mappings so Vercel Marketplace Supabase variables work out of the box.
  // Never reference privileged backend keys (SUPABASE_SECRET_KEY / SUPABASE_SERVICE_ROLE_KEY) here.
  const publicSupabaseUrl = (
    process.env.VITE_SUPABASE_URL ||
    env.VITE_SUPABASE_URL ||
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    env.NEXT_PUBLIC_SUPABASE_URL ||
    process.env.SUPABASE_URL ||
    env.SUPABASE_URL ||
    ''
  ).trim();

  const publicSupabaseClientKey = (
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    env.VITE_SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    env.SUPABASE_PUBLISHABLE_KEY ||
    ''
  ).trim();

  // Safe PUBLIC-ONLY API origin mapping for split Vercel frontend + persistent Node backend.
  const rawApiOrigin = (process.env.VITE_API_ORIGIN || env.VITE_API_ORIGIN || '').trim();
  const isVercelBuild = process.env.VERCEL === '1' || Boolean(process.env.VERCEL_ENV);

  let normalizedApiOrigin = '';
  if (rawApiOrigin) {
    const cleaned = rawApiOrigin.replace(/\/+$/, '').replace(/\/api$/i, '').replace(/\/+$/, '');
    let parsed: URL;
    try {
      parsed = new URL(cleaned);
    } catch {
      throw new Error(
        `Invalid VITE_API_ORIGIN "${rawApiOrigin}". Use an http(s) origin like https://your-backend.onrender.com.`
      );
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error(`Invalid VITE_API_ORIGIN protocol "${parsed.protocol}". Use http:// or https://.`);
    }
    normalizedApiOrigin = parsed.origin;
  } else if (isVercelBuild) {
    throw new Error(
      'Missing VITE_API_ORIGIN in Vercel build environment. Set VITE_API_ORIGIN to your Railway/Render backend origin (e.g. https://your-backend.onrender.com) so /api/* and /ws requests reach the Express backend instead of returning 404 on Vercel.'
    );
  }

  return {
    define: {
      __AFTER_HOURS_SUPABASE_URL__: JSON.stringify(publicSupabaseUrl),
      __AFTER_HOURS_SUPABASE_CLIENT_KEY__: JSON.stringify(publicSupabaseClientKey),
      __AFTER_HOURS_API_ORIGIN__: JSON.stringify(normalizedApiOrigin),
      __AFTER_HOURS_REQUIRE_API_ORIGIN__: JSON.stringify(isVercelBuild),
    },
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    // Pre-bundle pre-installed React hook libraries at boot so lazy discovery
    // with HMR disabled cannot split React across mismatched .vite/deps hashes.
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-dom/client', 'lucide-react'],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
