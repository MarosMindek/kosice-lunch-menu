import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { parseBluebell } from '../bluebell-select.mjs';
import { sha256, normalized, validateSource, dateRanges, BLUEBELL_SOURCE_URL, bluebellPostMenu } from './menu-contract.mjs';
const publishedPortion=item=>item.sourceText.match(/(?:^|\s)(\d{2,3}(?:\s*\/\s*\d{2,3})*\s*g)(?=\b|\d)/i)?.[1];

export function cleanOCRMenu(menu) {
  const m=structuredClone(menu);
  for(const soup of m.soups) soup.name=soup.name.replace(/\s+[\d,]+\s*$/,'').trim();
  for(const main of m.mains) {
    const portion=publishedPortion(main);
    if(portion)main.portion=portion;
    // A numeric weight left in the dish name (e.g. 250/250/509 instead
    // of 250/250/50g) is an incomplete reading, even if repeated verbatim.
    else if(/\s\d{2,3}(?:\s*\/\s*\d{2,4})+\b/.test(main.name))
      throw Error('unreadable_portion_'+main.category);
  }
  return m;
}
export function imageMenuKey(m) {
  return JSON.stringify([m.source.validFrom,m.source.validTo,m.soups.map(i=>[normalized(i.name),i.price]),m.mains.map(i=>[i.category,normalized(i.name),normalized(publishedPortion(i)),i.price])]);
}
export function agreeOCR(passes,candidate,date) {
  const groups=new Map();
  for(const pass of passes) {
    if(!Number.isFinite(pass.confidence) || pass.confidence<85 || !/^[a-f0-9]{64}$/.test(pass.inputSha256))continue;
    try {
      const menu=cleanOCRMenu(parseBluebell(pass.text,candidate,candidate.capturedAt,date));
      // Completeness comes from the printed rows and agreeing readings, not a fixed soup count.
      const key=imageMenuKey(menu),group=groups.get(key)||[];
      if(!group.some(p=>p.pass.inputSha256===pass.inputSha256&&p.pass.psm===pass.psm))group.push({menu,pass});
      groups.set(key,group);
    } catch { /* A non-menu image or unclear reading is not evidence. */ }
  }
  if(groups.size!==1)return null;
  const group=[...groups.values()][0];if(group.length<2)return null;
  const menu=group[0].menu;
  menu.reviewedComplete=true;menu.needsVisualReview=false;
  menu.validation='tesseract-consensus-v1';
  menu.source.verification='tesseract-consensus-v1';
  menu.source.ocrEvidence=group.map(({pass})=>({psm:pass.psm,inputSha256:pass.inputSha256,textSha256:sha256(pass.text),confidence:pass.confidence}));
  return menu;
}
export function ocrConfidence(tsv) {
  const words=tsv.trim().split(/\r?\n/).slice(1).map(s=>s.split('\t')).filter(p=>p[0]==='5'&&p[11]?.trim());
  if(words.length<30)return 0;
  const scores=words.map(p=>Number(p[10])).filter(n=>n>=0);
  return scores.reduce((a,b)=>a+b,0)/scores.length;
}
function currentBackups(date,backupDirectory='data/bluebell',machineValidated='results/bluebell-hires/validated.json') {
  const errorFile=path.join(path.dirname(machineValidated),'validation-error.json');
  if(fs.existsSync(errorFile)) {
    const failure=JSON.parse(fs.readFileSync(errorFile,'utf8'));
    if(failure.date===date && /conflict/i.test(failure.error||''))return [];
  }
  const files=[];
  if(fs.existsSync(machineValidated))files.push(machineValidated);
  if(fs.existsSync(backupDirectory))for(const f of fs.readdirSync(backupDirectory).filter(f=>f.endsWith('.json')))files.push(path.join(backupDirectory,f));
  const byKey=new Map();
  for(const file of files) {
    try {
      const m=JSON.parse(fs.readFileSync(file,'utf8'));validateSource(m.source,date,'bluebell');
      if(m.reviewedComplete!==true || m.needsVisualReview===true)continue;
      const key=imageMenuKey(m);if(!byKey.has(key))byKey.set(key,m);
    } catch { /* Expired, stale or malformed backup is intentionally ignored. */ }
  }
  return [...byKey.values()];
}
export function validatedBluebellBackup(date,backupDirectory='data/bluebell',machineValidated='results/bluebell-hires/validated.json') {
  const backups=currentBackups(date,backupDirectory,machineValidated),keys=new Set(backups.map(imageMenuKey));
  if(keys.size>1)throw Error('Bluebell: conflicting validated backups');
  return backups[0]||null;
}
export function selectBluebellPost(captures, date, now = new Date()) {
  const menus = new Map();
  for (const capture of captures) {
    // Older captures stored each post caption alongside its attached photos.
    const candidates = (capture.candidates || []).filter(c => ['posts', 'page', 'mobile'].includes(c.source));
    for (const post of [...(capture.posts || []), ...candidates]) {
      if (!post.caption) continue;
      try {
        const link = new URL(post.href || BLUEBELL_SOURCE_URL, BLUEBELL_SOURCE_URL);
        if (link.origin !== 'https://www.facebook.com' && link.origin !== 'https://m.facebook.com') continue;
        const postId = link.pathname.match(/^\/pivarenbluebell\/posts\/([a-zA-Z0-9]+)\/?$/)?.[1] ||
          link.searchParams.get('set')?.match(/^pcb\.(\d+)$/)?.[1];
        const menu = bluebellPostMenu({kind: 'facebook-post', url: postId ? BLUEBELL_SOURCE_URL + 'posts/' + postId + '/' : BLUEBELL_SOURCE_URL,
          ownerUrl: post.ownerUrl, identityText: post.identityText, capturedAt: post.capturedAt || capture.capturedAt,
          text: post.caption}, date, now);
        const key = JSON.stringify([menu.validFrom, menu.validTo, menu.mains]);
        if (!menus.has(key) || postId) menus.set(key, menu);
      } catch { /* Only complete, dated posts by the pub qualify. */ }
    }
  }
  if (menus.size > 1) throw Error('Bluebell: conflicting current Facebook posts');
  return menus.values().next().value || null;
}

export function collectBluebell(directory,date,backupDirectory='data/bluebell') {
  const meta=JSON.parse(fs.readFileSync(path.join(directory,'metadata.json'),'utf8')), accepted=[],observed=[],failures=[];
  const backup=validatedBluebellBackup(date,backupDirectory),backups=backup?[backup]:[];
  const out=path.join(directory,'auto-ocr');fs.mkdirSync(out,{recursive:true});
  const diagnostics=[];
  for(const c of meta.candidates||[]) {
    if(!c.saved)continue;
    const file=path.join(directory,path.basename(c.saved.file));
    if(sha256(fs.readFileSync(file))!==c.imageSha256)throw Error('Bluebell image provenance mismatch');
    const passes=[];
    for(const [mode,psm] of [['original',6],['original',11],['enhanced',6],['inverse',6],['inverse-large',6]]) {
      const stem=path.join(out,path.parse(c.saved.file).name+'-'+mode);
      const image=mode==='original'?file:stem+'.png',base=stem+'-'+psm;
      try {
        if(image!==file)execFileSync('python3',['scripts/ocr-preprocess.py',file,image,mode],{timeout:15000,stdio:'pipe'});
        execFileSync('tesseract',[image,base,'-l','slk+eng','--psm',String(psm),'txt','tsv'],{timeout:20000,stdio:'pipe'});
        const text=fs.readFileSync(base+'.txt','utf8'),confidence=ocrConfidence(fs.readFileSync(base+'.tsv','utf8'));
        passes.push({text,confidence,psm,inputSha256:sha256(fs.readFileSync(image))});
        if(confidence>=85)try{observed.push(cleanOCRMenu(parseBluebell(text,c,c.capturedAt,date)));}catch{}
        if(agreeOCR(passes,c,date))break;
        if(mode==='original' && psm===6) {
          const ranges=dateRanges(text),markers=[...normalized(text).matchAll(/biznismenu|tradicnemenu|veggiemenu|specialmenu/g)].length;
          if(ranges.length===1&&(ranges[0].to<date||ranges[0].from>date))break;
          if(markers<3 && !ranges.length && !/tyzdennemenu|polievky/.test(normalized(text)))break;
        }
      }catch{failures.push({file:c.saved.file,mode,psm,reason:'ocr_failed'});}
    }
    const menu=agreeOCR(passes,c,date);if(menu)accepted.push(menu);
    diagnostics.push({candidate:c,passes,accepted:!!menu});
  }
  fs.mkdirSync('output/autonomous',{recursive:true});
  fs.writeFileSync('output/autonomous/bluebell-diagnostics.json',JSON.stringify({date,diagnostics,observed,failures,backupCount:backups.length},null,2));
  const keys=new Set(accepted.map(imageMenuKey));
  if(keys.size>1)throw Error('Bluebell: conflicting current images');
  if(accepted.length) {
    if(observed.some(m=>imageMenuKey(m)!==imageMenuKey(accepted[0])))throw Error('Bluebell: conflicting complete OCR readings');
    if(backup&&imageMenuKey(backup)!==imageMenuKey(accepted[0]))throw Error('Bluebell: live image conflicts with validated backup');
    return accepted[0];
  }
  if(backup) {
    if(observed.some(m=>imageMenuKey(m)!==imageMenuKey(backup)))throw Error('Bluebell: current image conflicts with validated backup');
    return backup;
  }
  throw Error('Bluebell: no current menu with agreeing OCR and sufficient confidence');
}
