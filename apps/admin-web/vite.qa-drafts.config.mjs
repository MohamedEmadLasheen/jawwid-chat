import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath, URL } from 'node:url'
const root='/Users/mohamedlasheen/dev/jawwid-chat/.claude/worktrees/bridge-cse_01Vja5p7xAWhKsudAKuzcqPB/apps/admin-web'
const t='http://127.0.0.1:3641'
export default defineConfig({
  root, plugins:[react()],
  resolve:{alias:{'@':root+'/src'}},
  server:{port:5641,strictPort:true,host:'127.0.0.1',proxy:{'/api':t,'/media':t,'/socket.io':{target:t,ws:true}}},
})
