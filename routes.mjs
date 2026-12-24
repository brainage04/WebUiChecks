import {readFileSync,readdirSync} from 'node:fs';
import {join,relative,sep} from 'node:path';

const redirect = /<meta\s[^>]*http-equiv=["']?refresh/i;

/** The address of every page in a built site's directory, without pages that only redirect. */
export function builtRoutes(directory) {
  const routes = readdirSync(directory,{recursive:true,withFileTypes:true})
    .filter(entry => entry.isFile() && entry.name.endsWith('.html'))
    .map(entry => join(entry.parentPath,entry.name))
    .filter(path => !redirect.test(readFileSync(path,'utf8')))
    .map(path => `/${relative(directory,path).split(sep).join('/')}`.replace(/\/index\.html$/,'/'))
    .sort();
  if (!routes.length) throw new Error(`No pages in ${directory}: build the site first`);
  return routes;
}
