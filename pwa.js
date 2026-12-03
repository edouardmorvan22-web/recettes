'use strict';
const list=document.querySelector('#recipes'),search=document.querySelector('#search'),status=document.querySelector('#status'),offline=document.querySelector('#offline'),install=document.querySelector('#install'),refresh=document.querySelector('#refresh');
const sort=document.querySelector('#sort'), favoritesOnly=document.querySelector('#favorites-only'), count=document.querySelector('#count');
const API='https://api.github.com/repos/edouardmorvan22-web/recettes/contents?ref=main';
const STORAGE='mes-recettes-catalogue-v2';
let recipes=[],pendingInstall=null,registration=null,syncing=false,lastAttempt=0,saving=false;
function getPref(key, fallback){try{return JSON.parse(localStorage.getItem(key))??fallback;}catch{return fallback;}}
function setPref(key,value){try{localStorage.setItem(key,JSON.stringify(value));}catch{}}
const savedFavorites=getPref('mes-recettes-favoris-v1',[]);
const favorites=new Set(Array.isArray(savedFavorites)?savedFavorites.filter(x=>typeof x==='string'):[]);
sort.value=getPref('mes-recettes-tri-v1','az')==='za'?'za':'az';
let onlyFavorites=false;
const norm=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
function isRecipe(name){return typeof name==='string' && !/[\\/]/.test(name) && /\.html?$/i.test(name) && !/^(?:index|404|offline|accueil)\.html?$/i.test(name) && !name.startsWith('.');}
function recipeURL(name){if(!isRecipe(name))throw Error('Lien non valide');return new URL(encodeURIComponent(name),new URL('./',location.href)).href;}
function fallbackTitle(name){const t=name.replace(/\.html?$/i,'').replace(/[_-]+/g,' ').trim();return t.charAt(0).toUpperCase()+t.slice(1);}
function readSaved(){try{const data=JSON.parse(localStorage.getItem(STORAGE));return Array.isArray(data)?data.filter(r=>r&&isRecipe(r.fichier)&&typeof r.titre==='string'):null;}catch{return null;}}
function persist(){try{localStorage.setItem(STORAGE,JSON.stringify(recipes));}catch{/* stockage navigateur indisponible */}}
function render(){
 list.replaceChildren();
 const matches=recipes.filter(r=>(!onlyFavorites||favorites.has(r.fichier))&&norm(r.titre+' '+(r.categorie||'')).includes(norm(search.value))).sort((a,b)=>(sort.value==='za'?-1:1)*a.titre.localeCompare(b.titre,'fr',{sensitivity:'base',numeric:true}));
 count.textContent=`${matches.length} recette${matches.length!==1?'s':''} affichée${matches.length!==1?'s':''} sur ${recipes.length}`;
 favoritesOnly.setAttribute('aria-pressed',String(onlyFavorites));
 favoritesOnly.textContent=`${onlyFavorites?'♥':'♡'} Mes favoris (${recipes.filter(r=>favorites.has(r.fichier)).length})`;
 for(const r of matches){
  let url;try{url=recipeURL(r.fichier);}catch{continue;}
  const card=document.createElement('article');card.className='recipe-card';
  const a=document.createElement('a');a.className='recipe';a.href=url;
  const icon=document.createElement('span');icon.className='symbol';icon.textContent=r.emoji||'🍽️';icon.setAttribute('aria-hidden','true');
  const t=document.createElement('div'),strong=document.createElement('strong'),small=document.createElement('small');strong.textContent=r.titre;small.textContent=r.categorie||'Recette';t.append(strong,small);a.append(icon,t);
  const fav=document.createElement('button');fav.type='button';fav.className='favorite';
  const updateFav=()=>{const on=favorites.has(r.fichier);fav.textContent=on?'♥':'♡';fav.setAttribute('aria-pressed',String(on));fav.setAttribute('aria-label',(on?'Retirer des favoris : ':'Ajouter aux favoris : ')+r.titre);};updateFav();
  fav.addEventListener('click',()=>{if(favorites.has(r.fichier))favorites.delete(r.fichier);else favorites.add(r.fichier);setPref('mes-recettes-favoris-v1',[...favorites]);if(onlyFavorites){render();favoritesOnly.focus();}else{updateFav();favoritesOnly.textContent=`♡ Mes favoris (${recipes.filter(x=>favorites.has(x.fichier)).length})`;}});
  card.append(a,fav);list.append(card);
 }
 if(!matches.length){const p=document.createElement('p');p.textContent=onlyFavorites?'Aucun favori correspondant.':'Aucune recette trouvée.';list.append(p);}
 offline.disabled=saving||!registration||!recipes.length;
}
search.addEventListener('input',render);
sort.addEventListener('change',()=>{setPref('mes-recettes-tri-v1',sort.value);render();});
favoritesOnly.addEventListener('click',()=>{onlyFavorites=!onlyFavorites;render();});
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();pendingInstall=e;install.hidden=false;});
install.addEventListener('click',async()=>{if(!pendingInstall)return;await pendingInstall.prompt();pendingInstall=null;install.hidden=true;});
window.addEventListener('appinstalled',()=>{install.hidden=true;document.querySelector('#install-help').hidden=true;});
if(matchMedia('(display-mode: standalone)').matches)document.querySelector('#install-help').hidden=true;
async function timedFetch(url,options={}){return fetch(url,{...options,signal:AbortSignal.timeout(10000)});}
async function sync(force=false){if(syncing||saving||(!force&&Date.now()-lastAttempt<120000))return;syncing=true;lastAttempt=Date.now();refresh.disabled=true;status.textContent='Actualisation du catalogue…';try{const response=await timedFetch(API,{cache:'no-store',headers:{Accept:'application/vnd.github+json'}});if(!response.ok)throw Error('GitHub '+response.status);const entries=await response.json();if(!Array.isArray(entries))throw Error('Catalogue inattendu');const previous=new Map(recipes.map(r=>[r.fichier,r]));const files=entries.filter(e=>e.type==='file'&&isRecipe(e.name));const next=[];let pending=0;for(const e of files){const old=previous.get(e.name);if(old&&old.sha===e.sha){next.push(old);continue;}try{const res=await timedFetch(recipeURL(e.name),{cache:'no-cache'});if(!res.ok)throw Error('Page non publiée');const doc=new DOMParser().parseFromString(await res.text(),'text/html');const h1=doc.querySelector('h1')?.textContent?.trim();const title=doc.title?.trim();next.push({fichier:e.name,titre:h1||title||old?.titre||fallbackTitle(e.name),categorie:old?.categorie||'Recette',emoji:old?.emoji||'🍽️',sha:e.sha});}catch{pending++;if(old)next.push(old);}}
recipes=next.sort((a,b)=>a.titre.localeCompare(b.titre,'fr'));persist();render();status.textContent=`${recipes.length} recette(s) · Catalogue actualisé${pending?' · '+pending+' page(s) en attente de publication ou de connexion':''}.`;
}catch{status.textContent=`${recipes.length} recette(s) · Catalogue enregistré. GitHub indisponible ou hors connexion ; réessaie plus tard.`;}finally{syncing=false;refresh.disabled=false;}}
refresh.addEventListener('click',()=>sync(true));
window.addEventListener('online',()=>sync(true));
document.addEventListener('visibilitychange',()=>{if(!document.hidden)sync();});
async function init(){const saved=readSaved();if(saved!==null){recipes=saved;}else{try{const r=await timedFetch('./recettes.json');if(!r.ok)throw Error('catalogue');recipes=(await r.json()).filter(r=>r&&isRecipe(r.fichier));}catch{status.textContent='Catalogue indisponible.';}}render();if('serviceWorker' in navigator){navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).then(()=>navigator.serviceWorker.ready).then(r=>{registration=r;render();}).catch(()=>{status.textContent='Mode hors connexion indisponible.';});}await sync(true);}
offline.addEventListener('click',async()=>{if(saving)return;saving=true;offline.disabled=true;refresh.disabled=true;status.textContent='Enregistrement en cours…';try{const cache=await caches.open('mes-recettes-pages-v1');let saved=0;const snapshot=[...recipes];for(const r of snapshot){try{const url=recipeURL(r.fichier),res=await timedFetch(url,{cache:'reload'});if(!res.ok)throw Error('HTTP');await cache.put(url,res);saved++;}catch{}}persist();status.textContent=`${saved} recette(s) sur ${snapshot.length} enregistrée(s). Les ressources externes éventuelles peuvent nécessiter Internet.`;}catch{status.textContent='Enregistrement impossible.';}finally{saving=false;refresh.disabled=syncing;render();}});
init();
