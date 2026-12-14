import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {agreeOCR} from '../scripts/lib/bluebell-auto.mjs';
import {validateSource} from '../scripts/lib/menu-contract.mjs';

const menu=JSON.parse(fs.readFileSync(new URL('../data/bluebell/2026-12-14.json',import.meta.url)));
const {text,url,ownerUrl,identityText,capturedAt,imageSha256,validFrom}=menu.source;
const candidate={href:url,ownerUrl,identityText,capturedAt,imageSha256};
const pass=(text,id)=>({text,psm:6,inputSha256:id.repeat(64),confidence:86});
const read=(...passes)=>agreeOCR(passes,candidate,validFrom);

test('reject a repeated broken weight and recover only from two independent complete readings',()=>{
  const broken=text.replace('250/250/50g','250/250/509');
  const a=pass(broken,'a'),b=pass(text,'b'),c=pass(text.replace('480g 1,3,7','480g1,3,7'),'c');
  assert.equal(read(a,pass(broken,'d')),null);
  assert.equal(read(a,b),null);
  assert.equal(read(a,b,{...c,confidence:84}),null);
  assert.equal(read(a,b,{...c,confidence:NaN}),null);
  const result=read(a,b,c);
  assert.deepEqual(result.soups.map(i=>i.price),[2,2,3.5]);
  assert.deepEqual(result.mains.map(i=>[i.name,i.portion,i.price]),menu.mains.map(i=>[i.name,i.portion,i.price]));
  assert.deepEqual(result.source.ocrEvidence.map(e=>e.inputSha256),[b.inputSha256,c.inputSha256]);
  for(const conflict of [text.replace('250/250/50g','250/250/60g'),text.replace('10,90€','11,90€')])
    assert.equal(read(b,c,pass(conflict,'d')),null);
});

test('the verified BlueBell photo covers only its printed service week',()=>{
  for(const day of [14,15,16,17,18]) {
    const date='2026-12-'+day;
    validateSource(menu.source,date,'bluebell',new Date(date+'T12:00:00Z'));
  }
  for(const day of [13,19,21])
    assert.throws(()=>validateSource(menu.source,'2026-12-'+day,'bluebell',new Date('2026-12-21T12:00:00Z')));
});
