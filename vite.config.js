import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

function inlineGeneratedStylesheet() {
  return {
    name: 'inline-generated-stylesheet',
    apply: 'build',
    enforce: 'post',
    generateBundle(_, bundle) {
      const html = bundle['index.html']
      if (!html || html.type !== 'asset' || typeof html.source !== 'string') {
        throw new Error('Unable to find generated index.html for stylesheet preload')
      }

      const stylesheetLink = [...html.source.matchAll(/<link\b[^>]*\brel="stylesheet"[^>]*>/g)]
        .find(([tag]) => /\bhref="[^"]*\/assets\/[^"]+\.css"/.test(tag))
      const href = stylesheetLink?.[0].match(/\bhref="([^"]+)"/)?.[1]
      if (!stylesheetLink || !href) {
        throw new Error('Unable to find generated stylesheet link for inlining')
      }
      const assetName = href.replace(/^\/+/, '')
      const stylesheetAsset = bundle[assetName]
      if (!stylesheetAsset || stylesheetAsset.type !== 'asset') {
        throw new Error(`Unable to find generated stylesheet asset: ${assetName}`)
      }
      const css = typeof stylesheetAsset.source === 'string'
        ? stylesheetAsset.source
        : new TextDecoder().decode(stylesheetAsset.source)

      html.source = html.source.replace(stylesheetLink[0], `<style>${css}</style>`)
      delete bundle[assetName]
    },
  }
}

export default defineConfig({
  plugins: [react(), inlineGeneratedStylesheet()],
  build: {
    outDir: 'dist',
    sourcemap: false,
  },
  server: {
    port: 5173,
    proxy: {

      '/api': {
        target: 'http://localhost:8888',
        changeOrigin: true,
      },
    },
  },
})
