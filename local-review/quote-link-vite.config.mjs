import {defineConfig} from 'vite';
import {fileURLToPath} from 'node:url';
import config from './vite.config.mjs';
const file=name=>fileURLToPath(new URL(name,import.meta.url));
export default defineConfig({...config,plugins:[
  {name:'local-quote-link',enforce:'pre',resolveId(source){if(/(?:^|\/)lib\/supabase(?:\.js)?$/.test(source))return file('./quote-link-rpc.js');},
    configureServer(server){server.middlewares.use((req,_res,next)=>{if(/^\/quotes\/[^/]+\/preview(?:\?|$)/.test(req.url))req.url='/quote-link-review.html';next();});}},
  ...config.plugins],server:{host:'127.0.0.1',port:5209,strictPort:true}});
