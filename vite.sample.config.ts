import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// Local UI-only preview. This server deliberately never connects to accounts,
// credentials, Supabase, queues, or payment data.
export default defineConfig({
  plugins:[
    react(),tailwindcss(),
    {name:'payfence-offline-sample',configureServer(server){
      server.middlewares.use('/api',(req,res)=>{
        res.setHeader('Content-Type','application/json');
        res.setHeader('Cache-Control','no-store');
        if(req.method==='GET'&&req.url?.split('?')[0]==='/config'){
          res.end(JSON.stringify({configured:false,turnstileSiteKey:null,emailRemindersConfigured:false}));return;
        }
        res.statusCode=503;
        res.end(JSON.stringify({error:'Sample preview only. Start npm run dev to use configured account services.'}));
      });
    }}
  ]
});
