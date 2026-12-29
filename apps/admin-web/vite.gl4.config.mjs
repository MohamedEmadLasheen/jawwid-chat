import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
export default defineConfig({
  root: '/Users/mohamedlasheen/dev/jawwid-chat/.claude/worktrees/bridge-cse_01Vja5p7yrDMsJUctf5PMLer/apps/admin-web',
  plugins: [react()],
  resolve: { alias: { '@': '/Users/mohamedlasheen/dev/jawwid-chat/.claude/worktrees/bridge-cse_01Vja5p7yrDMsJUctf5PMLer/apps/admin-web/src' } },
  server: { port: 5661, strictPort: true, proxy: { '/api': 'http://127.0.0.1:3661' } },
})
