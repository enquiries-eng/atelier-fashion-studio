import {build} from 'esbuild';
import {mkdir,rm,cp,writeFile,readFile,rename} from 'node:fs/promises';
import {createHash} from 'node:crypto';
for(const dir of ['dist','docs']) await rm(dir,{recursive:true,force:true});
await mkdir('dist',{recursive:true});
await cp('public','dist',{recursive:true});
await build({entryPoints:['src/app.js'],bundle:true,minify:true,format:'esm',target:['es2022'],outfile:'dist/app.js',legalComments:'eof'});
const assets=[];
for(const [name,extension] of [['app','js'],['styles','css']]){
  const original=name+'.'+extension;
  const contents=await readFile('dist/'+original);
  const hashed=name+'.'+createHash('sha256').update(contents).digest('hex').slice(0,12)+'.'+extension;
  await rename('dist/'+original,'dist/'+hashed);
  assets.push([original,hashed]);
}
for(const file of ['index.html','sw.js']){
  let contents=await readFile('dist/'+file,'utf8');
  for(const [original,hashed] of assets)contents=contents.replaceAll('./'+original,'./'+hashed);
  await writeFile('dist/'+file,contents);
}
await cp('dist','docs',{recursive:true});
await writeFile('docs/.nojekyll','');
console.log('Built Atelier into dist/ (Android) and docs/ (GitHub Pages).');
