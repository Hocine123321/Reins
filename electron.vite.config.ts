import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'

const root = __dirname
// The commit this build is made from — stamped into main so logs name it and a
// build run from source is recognised (it skips the update check). The version
// the app compares against releases is stamped into package.json by CI.
const buildSha = process.env['REINS_BUILD_SHA'] ?? 'dev'

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    define: { __BUILD_SHA__: JSON.stringify(buildSha) },
    build: {
      rollupOptions: {
        input: { index: resolve(root, 'src/main/index.ts') }
      }
    }
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    build: {
      rollupOptions: {
        input: { index: resolve(root, 'src/preload/index.ts') }
      }
    }
  },
  renderer: {
    root: resolve(root, 'src/renderer'),
    plugins: [react()],
    build: {
      rollupOptions: {
        input: {
          index: resolve(root, 'src/renderer/index.html'),
          mission: resolve(root, 'src/renderer/mission.html'),
          overlay: resolve(root, 'src/renderer/overlay.html')
        }
      }
    }
  }
})
