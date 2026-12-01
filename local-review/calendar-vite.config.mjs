import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import {fileURLToPath} from 'node:url';
const file=name=>fileURLToPath(new URL(name,import.meta.url));
export default defineConfig({root:file('../'),envDir:file('./no-env'),plugins:[{name:'isolated-dashboard-review',enforce:'pre',resolveId(source){if(/(?:^|\/)lib\/supabase(?:\.js)?$/.test(source))return file('./calendar-mock.js');if(/(?:^|\/)contexts\/AuthContext(?:\.jsx)?$/.test(source))return file('./auth.jsx');if(/(?:^|\/)contexts\/UserProfileContext(?:\.jsx)?$/.test(source))return file('./profile.jsx');if(/(?:^|\/)lib\/email(?:\.js)?$/.test(source))return file('./email.js');if(/(?:^|\/)lib\/quoteDelivery(?:\.js)?$/.test(source))return file('./delivery.js');if(/(?:^|\/)lib\/macQuoteAssistant(?:\.js)?$/.test(source))return file('./assistant.js');if(/(?:^|\/)hooks\/useWebLeads(?:\.js)?$/.test(source))return file('./leads.js');}},react(),tailwindcss()],define:{__BUILD_SHA__:JSON.stringify('LOCAL-DASHBOARD'),__BUILT_AT__:JSON.stringify('local')},server:{host:'127.0.0.1',port:5198,strictPort:true}});
