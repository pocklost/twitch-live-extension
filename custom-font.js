'use strict';
// Custom font (Pro)
// LINE Seed © LY Corporation, SIL OFL 1.1 (fonts/LICENSE-LINESEED.txt), subset per UI language: TW/JP/KR/EN, zh_CN falls back to TW
let customFontSettings={source:'default',family:'',applyPopup:true,applyChat:true,size:14,bold:false};
const CUSTOM_FONT_FALLBACK=['Noto Sans TC','Noto Serif TC','Chocolate Classical Sans','LXGW WenKai TC','Noto Sans SC','Noto Sans JP','Noto Sans KR','Zen Maru Gothic','M PLUS Rounded 1c','Kosugi Maru','Inter','Roboto','Open Sans','Lato','Montserrat','Poppins','Noto Sans','Noto Serif','Source Sans 3','Work Sans','DM Sans','Manrope','Playfair Display','Merriweather','JetBrains Mono','Fira Code','IBM Plex Sans','Rubik'];
let customFontCatalog=null;
const LINE_SEED_VARIANT={zh_TW:'tw',zh_CN:'tw',ja:'jp',ko:'kr',en:'en'};
function lineSeedVariant(){return LINE_SEED_VARIANT[customFontUiLang()]||'en';}
function lineSeedFamilyCss(v){return "'LINESeed"+(v||lineSeedVariant()).toUpperCase()+"Local',sans-serif";}
function customFontFamilyCss(){if(customFontSettings.source==='lineseed')return lineSeedFamilyCss();if(customFontSettings.source==='local')return "'GenJyuuGothicX',sans-serif";if(customFontSettings.source==='google'&&customFontSettings.family)return `'${customFontSettings.family.replace(/'/g,'')}',sans-serif`;return '';}
// 少數字體沒有 400 字重（Buda 只有 300、Molle 只有斜體 400 等），裸 family 會被 css2 以 400 回 text/html 錯誤頁（MIME 錯誤）；依目錄字重組參數。
const CUSTOM_FONT_NO400={Buda:'300',Molle:'400i',Sunflower:'300 500 700',UnifrakturCook:'700'};
function googleFontCssHref(family,weights){
  const fam=encodeURIComponent(family).replace(/%20/g,'+');
  const tokens=String(weights||CUSTOM_FONT_NO400[family]||'').split(/\s+/).filter(Boolean);
  if(!tokens.length)return 'https://fonts.googleapis.com/css2?family='+fam+'&display=swap';
  const normals=tokens.filter(x=>/^\d+$/.test(x)).map(Number).sort((a,b)=>a-b);
  const italics=tokens.filter(x=>/^\d+i$/.test(x)).map(x=>parseInt(x,10)).sort((a,b)=>a-b);
  const closest=(arr,target)=>arr.reduce((best,x)=>Math.abs(x-target)<Math.abs(best-target)||(Math.abs(x-target)===Math.abs(best-target)&&x>best)?x:best,arr[0]);
  if(normals.length){
    const picks=[...new Set([closest(normals,400),closest(normals,700)])].sort((a,b)=>a-b);
    return 'https://fonts.googleapis.com/css2?family='+fam+':wght@'+picks.join(';')+'&display=swap';
  }
  if(italics.length)return 'https://fonts.googleapis.com/css2?family='+fam+':ital,wght@1,'+closest(italics,400)+'&display=swap';
  return 'https://fonts.googleapis.com/css2?family='+fam+'&display=swap';
}
const customFontFailedHrefs=new Set();
function loadGoogleFont(family,id='tsn-google-font',weights=''){if(!family)return;const href=googleFontCssHref(family,weights);if(customFontFailedHrefs.has(href))return;let link=document.getElementById(id);if(link&&link.href===href)return;if(!link){link=document.createElement('link');link.id=id;link.rel='stylesheet';document.head.appendChild(link);}link.onerror=()=>{customFontFailedHrefs.add(href);link.remove();};link.href=href;}
function applyCustomFont(){
  const locked=proUnlockedState!==true;
  const card=document.getElementById('customFontCard');if(card)card.classList.toggle('pro-locked',locked);
  const badge=document.getElementById('customFontProBadge');if(badge)badge.hidden=!locked;
  const size=Math.min(18,Math.max(12,Number(customFontSettings.size)||14));customFontSettings.size=size;
  const applyPopup=!locked&&customFontSettings.applyPopup!==false;
  const fam=applyPopup?customFontFamilyCss():'';
  if(fam&&customFontSettings.source==='google')loadGoogleFont(customFontSettings.family,'tsn-google-font',customFontSettings.weights||'');
  document.body.style.fontFamily=fam||'';
  document.body.classList.toggle('tsn-custom-font',!!fam);
  document.documentElement.style.setProperty('--tsn-font',fam||'-apple-system,BlinkMacSystemFont,"Segoe UI","Noto Sans TC","Noto Sans JP",sans-serif');
  document.documentElement.style.setProperty('--tsn-font-size',(applyPopup?size:14)+'px');
  document.documentElement.style.setProperty('--tsn-font-scale',applyPopup?(size/14):1);
  document.body.classList.toggle('tsn-font-bold',applyPopup&&customFontSettings.bold===true);
  if(fam&&document.fonts?.load){const famName=fam.split(',')[0];Promise.allSettled([document.fonts.load('400 14px '+famName),document.fonts.load('700 14px '+famName)]).then(()=>{document.body.style.fontFamily=fam;});}
  const curName=customFontSettings.source==='lineseed'?'LINE Seed':(customFontSettings.source==='local'?'源柔ゴシック':(customFontSettings.source==='google'?customFontSettings.family:(t('customFontDefault')||'Default')));
  const cur=document.getElementById('customFontCurrent');if(cur)cur.textContent=curName;
  const szv=document.getElementById('customFontSizeValue');if(szv)szv.textContent=size+'px';
  const minus=document.getElementById('customFontSizeMinus');if(minus)minus.disabled=size<=12;
  const plus=document.getElementById('customFontSizePlus');if(plus)plus.disabled=size>=18;
  const bb=document.getElementById('customFontBoldBtn');if(bb){bb.classList.toggle('active',customFontSettings.bold===true);bb.setAttribute('aria-pressed',customFontSettings.bold===true?'true':'false');}
  const scope=customFontSettings.applyPopup!==false&&customFontSettings.applyChat!==false?'all':(customFontSettings.applyPopup!==false?'popup':(customFontSettings.applyChat!==false?'chat':''));
  document.querySelectorAll('#customFontScopeSeg button').forEach(btn=>{const on=btn.dataset.scope===scope;btn.classList.toggle('active',on);btn.setAttribute('aria-pressed',on?'true':'false');});
}
function saveCustomFont(){applyCustomFont();chrome.storage.local.set({customFontSettings});}
async function loadCustomFontCatalog(){
  if(customFontCatalog)return customFontCatalog;
  try{const cached=await chrome.storage.local.get('googleFontsCatalogV3');const c=cached.googleFontsCatalogV3;
    if(c&&Date.now()-c.ts<7*864e5&&Array.isArray(c.families)&&c.families.length>500){customFontCatalog=c.families;return customFontCatalog;}}catch(_){}
  try{const r=await fetch('https://fonts.google.com/metadata/fonts');if(!r.ok)throw 0;const t=await r.text();const data=JSON.parse(t.replace(/^\)\]\}'\n?/,''));
    const fams=(data.familyMetadataList||[]).map(x=>({f:x.family,d:x.displayName||x.family,c:x.category||'',s:(x.subsets||[]).join(' '),w:Object.keys(x.fonts||{}).join(' ')})).filter(x=>x.f);
    if(fams.length>500){customFontCatalog=fams;chrome.storage.local.set({googleFontsCatalogV3:{ts:Date.now(),families:fams}});return fams;}}catch(_){}
  customFontCatalog=CUSTOM_FONT_FALLBACK.map(f=>({f,d:'',c:'',s:''}));return customFontCatalog;
}
const CUSTOM_FONT_ALIASES={'繁中':'chinese-traditional','繁體':'chinese-traditional','中文':'chinese','簡中':'chinese-simplified','簡體':'chinese-simplified','日文':'japanese','韓文':'korean','圓體':'maru rounded goround huninn','明體':'serif','宋體':'serif','黑體':'sans','手寫':'handwriting','裝飾':'display'};
const customFontMetaCache=new WeakMap();
function customFontNorm(x){return String(x).toLowerCase().replace(/[\s\-_]+/g,'');}
function customFontMeta(item){
  let m=customFontMetaCache.get(item);
  if(!m){m={hay:customFontNorm(item.f+' '+item.d+' '+item.c+' '+item.s)};customFontMetaCache.set(item,m);}
  return m;
}
function customFontQueryParts(query){
  return query.split(/\s+/).filter(Boolean).map(part=>{
    const alias=CUSTOM_FONT_ALIASES[part];
    return alias?alias.split(/\s+/).map(customFontNorm):[customFontNorm(part)];
  });
}
function customFontMatch(item,query,parts){
  if(!query)return true;
  const hay=customFontMeta(item).hay;
  return (parts||customFontQueryParts(query)).every(alts=>alts.some(a=>hay.includes(a)));
}
let customFontRenderSeq=0;
const CUSTOM_FONT_CAT_KEYS={common:'customFontCatCommon',sans:'customFontCatSans',serif:'customFontCatSerif',rounded:'customFontCatRounded',handwriting:'customFontCatHandwriting',display:'customFontCatDisplay'};
const CUSTOM_FONT_LANG_SUBSET={zh_TW:'chinese-traditional',zh_CN:'chinese-simplified',ja:'japanese',ko:'korean',en:'latin'};
function customFontUiLang(){return currentLanguage==='auto'?(detectBrowserLocale()||'en'):currentLanguage;}
function customFontInUiLang(item){
  const subset=CUSTOM_FONT_LANG_SUBSET[customFontUiLang()]||'latin';
  if(item.s)return (' '+item.s+' ').includes(' '+subset+' ');
  // 離線備援清單無 subsets，依名稱推測支援語言
  const name=String(item.f||'');
  if(subset==='chinese-traditional')return /\bTC\b/.test(name);
  if(subset==='chinese-simplified')return /\bSC\b/.test(name);
  if(subset==='japanese')return /\bJP\b|Maru|Rounded/i.test(name);
  if(subset==='korean')return /\bKR\b/.test(name);
  return !/\b(TC|SC|JP|KR)\b/.test(name);
}
function refreshCustomFontLanguage(){if(customFontSettings.source==='lineseed'&&customFontSettings.family!==lineSeedVariant()){customFontSettings.family=lineSeedVariant();chrome.storage.local.set({customFontSettings});}applyCustomFont();if(document.getElementById('customFontPanel')?.classList.contains('open'))renderCustomFontList(document.getElementById('customFontSearch')?.value||'');}
function customFontCatLabel(cat){return t(CUSTOM_FONT_CAT_KEYS[cat]||'')||cat;}
function customFontPrimaryCat(item){
  const m=customFontMeta(item);if(m.cat)return m.cat;
  const name=String(item.f||''),cat=String(item.c||'');
  m.cat=/rounded|maru|goround|huninn/i.test(name)?'rounded'
    :(cat==='Handwriting'||/wenkai|\bkai\b/i.test(name))?'handwriting'
    :cat==='Display'?'display'
    :(cat==='Serif'||/serif/i.test(name))?'serif':'sans';
  return m.cat;
}
function customFontLangCat(item){
  const m=customFontMeta(item);if(m.langCat)return m.langCat;
  const subsets=' '+String(item.s||'')+' ',name=String(item.f||'');
  m.langCat=(subsets.includes(' chinese-traditional ')||(!item.s&&/\bTC\b/.test(name)))?'tc'
    :(subsets.includes(' chinese-simplified ')||(!item.s&&/\bSC\b/.test(name)))?'sc'
    :(subsets.includes(' japanese ')||(!item.s&&/\bJP\b/.test(name)))?'ja'
    :(subsets.includes(' korean ')||(!item.s&&/\bKR\b/.test(name)))?'ko':'latin';
  return m.langCat;
}
function customFontSample(cat){
  if(cat==='sc')return '开播通知 · 聊天室翻译';
  if(cat==='ja')return '配信通知 · チャット翻訳';
  if(cat==='ko')return '방송 알림 · 채팅 번역';
  return t('customFontPreview')||'Live notification · Chat translation';
}
// 範句字體節流載入：列停留可見 180ms 才排入佇列（快速捲過不載），同時最多啟動 4 款，避免一次載入大量字體卡頓
const customFontSampleLoaded=new Set();
let customFontSampleIO=null,customFontSampleQueue=[],customFontSampleActive=0;
const customFontSampleTimers=new Map();
function customFontSamplePump(){
  while(customFontSampleActive<4&&customFontSampleQueue.length){
    const job=customFontSampleQueue.shift();
    if(customFontSampleLoaded.has(job.family))continue;
    customFontSampleLoaded.add(job.family);
    customFontSampleActive++;
    loadGoogleFont(job.family,'tsn-gf-'+job.family.replace(/[^a-z0-9]+/gi,'-').toLowerCase(),job.weights||'');
    setTimeout(()=>{customFontSampleActive--;customFontSamplePump();},250);
  }
}
function customFontObserveSamples(list){
  if(customFontSampleIO)customFontSampleIO.disconnect();
  customFontSampleTimers.forEach(clearTimeout);customFontSampleTimers.clear();
  customFontSampleQueue=[];
  if(!('IntersectionObserver' in window))return;
  customFontSampleIO=new IntersectionObserver((entries)=>{
    entries.forEach(en=>{
      const el=en.target,family=el.dataset.googleFamily;
      if(!family||customFontSampleLoaded.has(family))return;
      if(en.isIntersecting){
        if(!customFontSampleTimers.has(el)){
          customFontSampleTimers.set(el,setTimeout(()=>{
            customFontSampleTimers.delete(el);
            customFontSampleQueue.push({family,weights:el.dataset.googleWeights||''});
            customFontSamplePump();
          },180));
        }
      }else if(customFontSampleTimers.has(el)){
        clearTimeout(customFontSampleTimers.get(el));customFontSampleTimers.delete(el);
      }
    });
  },{root:list,rootMargin:'0px',threshold:0.1});
}
let customFontListState=null;
const CUSTOM_FONT_CHUNK=50;
function syncCustomFontSel(){document.querySelectorAll('.custom-font-item').forEach(el=>{el.classList.toggle('sel',customFontSettings.source===el.dataset.fontSource&&(el.dataset.fontSource!=='google'||customFontSettings.family===el.dataset.fontFamily));});}
function renderCustomFontChunk(){
  const st=customFontListState;if(!st)return;
  const list=document.getElementById('customFontList');if(!list)return;
  const frag=document.createDocumentFragment();
  let rendered=0;
  while(st.index<st.descriptors.length&&rendered<CUSTOM_FONT_CHUNK){
    const d=st.descriptors[st.index++];
    if(d.group){const g=document.createElement('div');g.className='custom-font-group';g.textContent=d.group;frag.appendChild(g);continue;}
    rendered++;
    const btn=document.createElement('button');btn.type='button';
    btn.className='custom-font-item'+(d.plain?' plain':'')+((customFontSettings.source===d.source&&(d.source!=='google'||customFontSettings.family===d.family))?' sel':'');
    btn.dataset.fontSource=d.source;btn.dataset.fontFamily=d.family||'';
    const main=document.createElement('span');main.className='custom-font-item-main';
    if(d.plain){
      // 內建組（預設／內建字體）不顯示範例，直接顯示字體名
      const name=document.createElement('span');name.className='custom-font-name';name.textContent=d.name;
      name.style.setProperty('--cf-sample-font',d.source==='lineseed'?lineSeedFamilyCss():(d.source==='local'?"'GenJyuuGothicX',sans-serif":'-apple-system,BlinkMacSystemFont,"Segoe UI","Microsoft JhengHei","Noto Sans TC","Noto Sans JP",sans-serif'));
      name.style.fontFamily='var(--cf-sample-font)';
      main.appendChild(name);btn.appendChild(main);
    }else{
      const sample=document.createElement('span');sample.className='custom-font-sample';sample.textContent=customFontSample(d.source==='google'?customFontLangCat({f:d.family,s:d.subsets}):'');
      if(d.source==='google'&&d.family)sample.style.setProperty('--cf-sample-font',`'${d.family.replace(/'/g,'')}',sans-serif`);
      sample.style.fontFamily='var(--cf-sample-font,inherit)';
      const meta=document.createElement('span');meta.className='custom-font-meta';meta.textContent=d.name+' · '+customFontCatLabel(d.metaCat);
      main.append(sample,meta);btn.appendChild(main);
    }
    const check=document.createElement('span');check.className='custom-font-check';check.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';btn.appendChild(check);
    if(!d.plain){const src=document.createElement('span');src.className='custom-font-src';src.textContent=d.srcTag;btn.appendChild(src);}
    if(d.source==='google'&&d.family){btn.dataset.googleFamily=d.family;btn.dataset.googleWeights=d.weights||'';}
    btn.onclick=()=>{customFontSettings.source=d.source;customFontSettings.family=d.source==='lineseed'?lineSeedVariant():(d.family||'');customFontSettings.weights=d.source==='google'?(d.weights||''):'';
      saveCustomFont();syncCustomFontSel();};
    frag.appendChild(btn);
    if(customFontSampleIO&&btn.dataset.googleFamily)st.pendingObserve.push(btn);
  }
  list.appendChild(frag);
  if(customFontSampleIO&&st.pendingObserve.length){st.pendingObserve.forEach(el=>customFontSampleIO.observe(el));st.pendingObserve=[];}
  if(st.index>=st.descriptors.length&&st.moreHint){
    const d=document.createElement('div');d.className='custom-font-more';d.textContent=st.moreHint;list.appendChild(d);st.moreHint='';
  }
}
async function renderCustomFontList(q=''){
  const list=document.getElementById('customFontList');if(!list)return;
  const seq=++customFontRenderSeq;
  const query=q.trim().toLowerCase();
  const fams=await loadCustomFontCatalog();
  if(seq!==customFontRenderSeq)return;
  const parts=query?customFontQueryParts(query):null;
  const matched=query?fams.filter(item=>customFontMatch(item,query,parts)):fams;
  // 推薦排序：符合目前擴充語言的字體優先，其餘在後；組內依風格（黑體→明體→圓體→手寫→裝飾）再依目錄順序
  const styleOrder={sans:0,serif:1,rounded:2,handwriting:3,display:4};
  const recommended=[],others=[];
  matched.forEach(item=>{(customFontInUiLang(item)?recommended:others).push(item);});
  recommended.sort((a,b)=>styleOrder[customFontPrimaryCat(a)]-styleOrder[customFontPrimaryCat(b)]);
  const showDefault=!query||'default 預設 默认 デフォルト 기본'.includes(query);
  const showLocal=!query||customFontMatch({f:'源柔ゴシック GenJyuu',d:'',c:'',s:'japanese'},query,parts);
  const showLineSeed=!query||customFontMatch({f:'LINE Seed',d:'',c:'',s:''},query,parts);
  const total=matched.length+(showDefault?1:0)+(showLocal?1:0)+(showLineSeed?1:0);
  const countEl=document.getElementById('customFontCount');
  if(countEl)countEl.textContent=query?(t('customFontCount',[String(total)])||total+''):'';
  const descriptors=[];let shown=0;
  if(showDefault||showLocal||showLineSeed){
    descriptors.push({group:customFontCatLabel('common')});
    if(showDefault){descriptors.push({name:t('customFontDefault')||'Default',source:'default',family:'',plain:true});shown++;}
    if(showLocal){descriptors.push({name:'源柔ゴシック',source:'local',family:'',plain:true});shown++;}
    if(showLineSeed){descriptors.push({name:'LINE Seed',source:'lineseed',family:lineSeedVariant(),plain:true});shown++;}
  }
  const addGoogle=(item)=>{descriptors.push({name:item.f,source:'google',family:item.f,metaCat:customFontPrimaryCat(item),srcTag:'Google',subsets:item.s,weights:item.w||''});shown++;};
  if(recommended.length){descriptors.push({group:t('customFontRecommended')||'Recommended'});recommended.slice(0,200).forEach(addGoogle);}
  if(others.length&&shown<300){descriptors.push({group:'Google Fonts'});others.slice(0,300-shown).forEach(addGoogle);}
  let moreHint='';
  if(!total)descriptors.push({group:''});
  else if(shown<total)moreHint=t('customFontMoreHint',[String(total)])||'';
  list.innerHTML='';list.scrollTop=0;
  customFontObserveSamples(list);
  customFontListState={descriptors,index:0,moreHint,pendingObserve:[]};
  if(!total){
    const d=document.createElement('div');d.className='custom-font-empty';d.textContent=t('customFontNoResults')||'No matching fonts';list.appendChild(d);
    customFontListState.index=descriptors.length;return;
  }
  renderCustomFontChunk();
}
function initCustomFont(){
  const btn=document.getElementById('customFontBtn');
  const openBtn=document.getElementById('customFontOpenBtn');
  const anchor=btn||openBtn;if(!anchor||anchor.dataset.bound)return;anchor.dataset.bound='1';
  chrome.storage.local.get('customFontSettings',(r)=>{if(r.customFontSettings)customFontSettings={...customFontSettings,...r.customFontSettings};applyCustomFont();if(document.getElementById('customFontPanel')?.classList.contains('open'))renderCustomFontList(document.getElementById('customFontSearch')?.value||'');});
  chrome.storage.onChanged.addListener((changes,area)=>{if(area==='local'&&changes.customFontSettings?.newValue){customFontSettings={...customFontSettings,...changes.customFontSettings.newValue};applyCustomFont();syncCustomFontSel();}});
  // popup 只顯示目前字體下拉外觀，點選跳設定頁外觀區選擇；完整選擇器只在 options.html
  if(openBtn)openBtn.onclick=()=>chrome.tabs.create({url:chrome.runtime.getURL('options.html?section=appearance')});
  if(!btn)return;
  const panel=document.getElementById('customFontPanel');
  const setOpen=(open,focus=true,render=true)=>{panel.classList.toggle('open',open);btn.setAttribute('aria-expanded',open?'true':'false');if(open){if(render)renderCustomFontList(document.getElementById('customFontSearch')?.value||'');if(focus)requestAnimationFrame(()=>document.getElementById('customFontSearch')?.focus());}};
  btn.onclick=()=>setOpen(!panel.classList.contains('open'));
  setOpen(true,false,false); // options.html 預設展開（不搶焦點，清單待設定載入後渲染）；popup 無此面板不受影響
  let customFontSearchTimer=null;
  document.getElementById('customFontSearch')?.addEventListener('input',(e)=>{
    clearTimeout(customFontSearchTimer);
    const v=e.target.value;
    customFontSearchTimer=setTimeout(()=>renderCustomFontList(v),v?120:0);
  });
  document.getElementById('customFontList')?.addEventListener('scroll',(e)=>{
    const el=e.target;
    if(el.scrollTop+el.clientHeight>el.scrollHeight-240)renderCustomFontChunk();
  },{passive:true});
  document.querySelectorAll('#customFontScopeSeg button').forEach(segBtn=>segBtn.addEventListener('click',()=>{
    customFontSettings.applyPopup=segBtn.dataset.scope!=='chat';
    customFontSettings.applyChat=segBtn.dataset.scope!=='popup';
    saveCustomFont();
  }));
  const stepSize=(delta)=>{customFontSettings.size=Math.min(18,Math.max(12,(Number(customFontSettings.size)||14)+delta));saveCustomFont();};
  document.getElementById('customFontSizeMinus')?.addEventListener('click',()=>stepSize(-1));
  document.getElementById('customFontSizePlus')?.addEventListener('click',()=>stepSize(1));
  document.getElementById('customFontBoldBtn')?.addEventListener('click',()=>{customFontSettings.bold=customFontSettings.bold!==true;saveCustomFont();});
}
document.addEventListener('DOMContentLoaded',initCustomFont);
