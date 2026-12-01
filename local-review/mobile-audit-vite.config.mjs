import {mergeConfig} from 'vite';
import fixture from './vite.config.mjs';
import {fileURLToPath} from 'node:url';

export default mergeConfig(fixture,{plugins:[{
  name:'mobile-audit-provider-fixtures',enforce:'pre',
  resolveId(source){
    if (/(^|\/)AuthContext(?:\.jsx)?$/.test(source)) return fileURLToPath(new URL('./auth.jsx',import.meta.url));
    if (/(^|\/)UserProfileContext(?:\.jsx)?$/.test(source)) return fileURLToPath(new URL('./profile.jsx',import.meta.url));
  },
}]});
