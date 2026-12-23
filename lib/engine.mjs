// Payment math for draws, payments, paydowns and balances.
// Ported unchanged from prototype/index.html so the hosted app matches the tested demo.
// Dates are ISO strings (YYYY-MM-DD); money is rounded to cents with r2().
const r2=x=>Math.round((x+Number.EPSILON)*100)/100;
const d2n=s=>{const[y,m,d]=s.split('-').map(Number);return Date.UTC(y,m-1,d)/864e5};
const n2d=n=>new Date(n*864e5).toISOString().slice(0,10);
const today=()=>{const t=new Date();return n2d(Date.UTC(t.getFullYear(),t.getMonth(),t.getDate())/864e5)};
const DAYS=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
/* Federal Reserve (ACH) holidays. A holiday on Sunday is observed Monday; one on Saturday is not moved (the Fed stays open Friday). */
const nthDow=(y,m,dow,k)=>{const f=new Date(Date.UTC(y,m,1)).getUTCDay();return Date.UTC(y,m,1+((dow-f+7)%7)+7*(k-1))/864e5};
const lastDow=(y,m,dow)=>{const l=new Date(Date.UTC(y,m+1,0));return Date.UTC(y,m,l.getUTCDate()-((l.getUTCDay()-dow+7)%7))/864e5};
const holCache={};
function fedHolidays(y){if(holCache[y])return holCache[y];const fix=(m,d)=>{let n=Date.UTC(y,m,d)/864e5;if(new Date(n*864e5).getUTCDay()===0)n++;return n};
  return holCache[y]=new Set([fix(0,1),nthDow(y,0,1,3),nthDow(y,1,1,3),lastDow(y,4,1),fix(5,19),fix(6,4),nthDow(y,8,1,1),nthDow(y,9,1,2),fix(10,11),nthDow(y,10,4,4),fix(11,25)])}
const isBiz=n=>{const d=new Date(n*864e5),w=d.getUTCDay();return w!==0&&w!==6&&!fedHolidays(d.getUTCFullYear()).has(n)};
const nextBiz=n=>{n++;while(!isBiz(n))n++;return n};
// Payments a year by frequency: weekly 52; daily = business days, 260 (holidays only move dates, not the rate)
const PER={weekly:52,daily:260};
const freqOf=a=>a&&a.payFreq==='daily'?'daily':'weekly';
// First payment: weekly = next occurrence of the payment weekday strictly after the draw date (spreadsheet rule);
// daily = the next business day after the draw date.
function firstPayDate(drawDate,payDay,freq){if(freq==='daily')return n2d(nextBiz(d2n(drawDate)));let n=d2n(drawDate)+1;while(new Date(n*864e5).getUTCDay()!==payDay)n++;return n2d(n)}
// Level payment: periodic rate = annual rate / payments a year (52 weekly), standard PMT, rounded to the cent
function pmtOf(A,rate,n,per=52){const w=rate/per;return w===0?r2(A/n):r2(A*w/(1-Math.pow(1+w,-n)))}
/* RTR model: the full finance charge (interest / discount) is earned when a draw funds, so the amount owed is the RTR
   (every scheduled amount still unpaid). A paydown reduces the RTR dollar for dollar and never reduces the total owed.
   It is split between principal and finance charge in the same proportion as the installments it retires;
   only the principal part restores availability.
   effect 'reamortize' (default): every remaining installment of the draw is cut proportionally -> lower weekly payment, same end date.
   effect 'shorten': installments are retired from the last one backwards -> same weekly payment, finishes sooner. */
/* Debit instructions (a.changes, cancelled ones already removed):
   skip {start,end}: no payment on those dates; that payment and every later one move back one payment date.
   amount {start,end|null,amount}: on those dates the payment is capped at amount; the shortfall becomes an extra
   payment at the end of the draw's schedule. A higher amount is collected as extra (see the daily debit list), not here.
   extra {start,amount}: a one-time debit; applied like any payment once it clears. */
function skipSet(a){const s=new Set();for(const c of a.changes||[])if(c.kind==='skip'&&c.start){let n=d2n(c.start);const e=d2n(c.end||c.start);for(let k=0;n<=e&&k<800;k++,n++)s.add(n2d(n))}return s}
const stepOf=fq=>fq==='daily'?nextBiz:(d=>d+7);
function applyAmounts(a,S){
  const ch=(a.changes||[]).filter(c=>c.kind==='amount'&&c.start&&c.amount>0);if(!ch.length)return;
  const cap=dt=>{let v=null;for(const c of ch)if(dt>=c.start&&(!c.end||dt<=c.end))v=c.amount;return v};  // latest instruction wins
  const skips=skipSet(a),step=stepOf(freqOf(a));
  const dates=new Set();a.draws.forEach(d=>S[d.id].rows.forEach(r=>dates.add(r.date)));
  const done=new Set();
  for(let guard=0;guard<20000;guard++){
    const left=[...dates].filter(x=>!done.has(x)).sort();if(!left.length)break;const dt=left[0];done.add(dt);
    const X=cap(dt);if(X==null)continue;
    const rows=a.draws.flatMap(d=>S[d.id].rows.filter(r=>r.date===dt).map(r=>({d,r})));const T=r2(rows.reduce((t,x)=>t+x.r.due,0));if(T<=X+0.004)continue;
    const f=X/T;
    let given=0;   // each row's share of X, the last one taking the rounding, so the day's total is exactly X
    for(const [k,{d,r}] of rows.entries()){const xr=k===rows.length-1?r2(X-given):r2(r.due*f);given=r2(given+xr);
      const np=Math.min(r2(r.prin*f),xr),ni=r2(xr-np),sp=r2(r.prin-np),si=r2(r.int-ni);if(sp+si<=0.004)continue;
      r.prin=np;r.int=ni;r.due=r2(np+ni);
      const rs=S[d.id].rows;const last=rs.reduce((m,x)=>x.date>m?x.date:m,'');let n=step(d2n(last));while(skips.has(n2d(n)))n=step(n);
      const nd=n2d(n);rs.push({drawId:d.id,n:0,date:nd,due:r2(sp+si),int:si,prin:sp});dates.add(nd)}
  }
  for(const d of a.draws){const sc=S[d.id];sc.rows.sort((x,y)=>x.date<y.date?-1:x.date>y.date?1:0);sc.rows.forEach((r,i)=>r.n=i+1);
    let b=d.amount;const used=new Set();sc.rows.forEach(r=>{sc.prepaid.forEach((x,k)=>{if(x.date<r.date&&!used.has(k)){b=r2(b-x.prin);used.add(k)}});r.beg=b;r.end=r2(b-r.prin);b=r.end})}
}
/* MCA (fixed remittance): RTR = purchase price x factor, collected in equal payments of payAmt (the last one is the remainder).
   Every payment is split between purchase price and discount in the same ratio (purchase price / RTR), so the split
   never changes over the life of the advance. */
function mcaRows(dr,a,fq){const rtr=r2(dr.amount*dr.factor),pay=dr.payAmt,ratio=dr.amount/rtr;let d=d2n(firstPayDate(dr.date,a.payDay,fq)),left=rtr,pl=dr.amount;const rows=[];
  for(let i=1;left>0.004&&i<=5000;i++){const due=r2(Math.min(pay,left));let prin=r2(due*ratio);if(due>=left-0.004)prin=r2(pl);
    rows.push({drawId:dr.id,n:i,date:n2d(d),due,int:r2(due-prin),prin});left=r2(left-due);pl=r2(pl-prin);d=fq==='daily'?nextBiz(d):d+7}
  return rows}
const isMca=dr=>dr.factor>0&&dr.payAmt>0;
function drawSchedule(dr,a,pre=[]){
  const fq=freqOf(a),per=PER[fq],w=dr.rate/per,p0=isMca(dr)?dr.payAmt:pmtOf(dr.amount,dr.rate,dr.term,per);let bal=dr.amount,d=d2n(firstPayDate(dr.date,a.payDay,fq));let rows=[];
  if(isMca(dr))rows=mcaRows(dr,a,fq);
  else for(let i=1;i<=dr.term&&bal>0.004;i++){const int=r2(bal*w);let prin=r2(p0-int);if(i===dr.term||prin>=bal)prin=r2(bal);
    rows.push({drawId:dr.id,n:i,date:n2d(d),due:r2(prin+int),int,prin});bal=r2(bal-prin);d=fq==='daily'?nextBiz(d):d+7}
  const skips=skipSet(a);
  if(skips.size&&rows.length){const step=stepOf(fq);let n=d2n(rows[0].date);for(const r of rows){while(skips.has(n2d(n)))n=step(n);r.date=n2d(n);n=step(n)}}
  const prepaid=[];
  for(const q of [...pre].sort((x,y)=>x.date<y.date?-1:1)){
    const fut=rows.filter(r=>r.date>q.date);const rtr=r2(fut.reduce((s,r)=>s+r.due,0));const amt=r2(Math.min(q.amt,rtr));if(amt<=0)continue;
    let pp=0,pi=0;
    if(q.effect==='discount'){  // a discount credit: waives finance charge only, spread over the installments left; principal is untouched
      const fi=r2(fut.reduce((t,r)=>t+r.int,0)),x=r2(Math.min(amt,fi));if(x<=0)continue;const f=1-x/fi;
      fut.forEach(r=>{const ni=r2(r.int*f);pi+=r.int-ni;r.int=ni;r.due=r2(r.prin+r.int)});const diff=r2(x-pi);if(diff){const r=fut[fut.length-1];r.int=r2(r.int-diff);r.due=r2(r.prin+r.int);pi+=diff}
      rows=rows.filter(r=>r.due>0.004);prepaid.push({pid:q.pid,date:q.date,amt:x,prin:0,int:r2(pi)});continue}
    if(q.effect==='shorten'){let left=amt;for(let j=fut.length-1;j>=0&&left>0.004;j--){const r=fut[j];const x=Math.min(left,r.due);
        const xp=x>=r.due?r.prin:r2(r.prin*x/r.due),xi=r2(x-xp);r.prin=r2(r.prin-xp);r.int=r2(r.int-xi);r.due=r2(r.prin+r.int);pp+=xp;pi+=xi;left=r2(left-x)}}
    else{const f=1-amt/rtr;fut.forEach(r=>{const np=r2(r.prin*f),ni=r2(r.int*f);pp+=r.prin-np;pi+=r.int-ni;r.prin=np;r.int=ni;r.due=r2(np+ni)});
      const diff=r2(amt-pp-pi);if(diff){const r=fut[fut.length-1];r.int=r2(r.int-diff);r.due=r2(r.prin+r.int);pi+=diff}}
    rows=rows.filter(r=>r.due>0.004);prepaid.push({pid:q.pid,date:q.date,amt,prin:r2(pp),int:r2(pi)})}
  let b=dr.amount;const done=new Set();
  rows.forEach(r=>{prepaid.forEach((x,k)=>{if(x.date<r.date&&!done.has(k)){b=r2(b-x.prin);done.add(k)}});r.beg=b;r.end=r2(b-r.prin);b=r.end});
  const rtrAt=D=>dr.date>D?0:r2(rows.filter(r=>r.date>D).reduce((s,r)=>s+r.due,0));
  const P=k=>prepaid.reduce((s,x)=>s+x[k],0);
  return{pmt:p0,rows,prepaid,rtrAt,total:r2(rows.reduce((s,x)=>s+x.due,0)+P('amt')),fin:r2(rows.reduce((s,x)=>s+x.int,0)+P('int'))}
}
// How a paydown is split across draws, in RTR dollars. target: a draw id, several draw ids joined by commas (pro rata across those),
// 'prorata' (by RTR owed), 'oldest' or 'newest'. Excess spills to the chosen draws, then other draws, oldest first.
const targetIds=t=>t&&t.includes(',')?t.split(',').filter(Boolean):null;
function splitPaydown(a,p,S){
  const bals=a.draws.map(d=>({id:d.id,date:d.date,b:Math.max(0,S[d.id].rtrAt(p.date))})).filter(x=>x.b>0.004);let left=p.amount;const out=[];
  const take=(x,amt)=>{const v=r2(Math.min(amt,x.b,left));if(v>0){const o=out.find(s=>s.drawId===x.id);o?o.amt=r2(o.amt+v):out.push({drawId:x.id,amt:v});x.b=r2(x.b-v);left=r2(left-v)}};
  const t=p.target||'prorata',ids=targetIds(t);
  const pro=(L)=>{const tot=L.reduce((s,x)=>s+x.b,0);if(tot>0){const share=Math.min(left,tot);const sh=L.map(x=>r2(share*x.b/tot));L.forEach((x,i)=>take(x,i===L.length-1?left:sh[i]))}};
  if(ids){const L=bals.filter(x=>ids.includes(x.id));pro(L);L.forEach(x=>take(x,left))}
  else if(t==='prorata')pro(bals);
  else if(t==='newest')[...bals].reverse().forEach(x=>take(x,left));
  else if(t!=='oldest'){const x=bals.find(x=>x.id===t);if(x)take(x,left)}
  bals.forEach(x=>take(x,left));
  return{parts:out,excess:left}
}
function drawFees(dr,a){const fee=r2(dr.amount*(dr.feePct||0));const orig=a.draws[0]&&a.draws[0].id===dr.id?r2(a.limit*(a.origPct||0)):0;return{fee,orig,net:r2(dr.amount-fee-orig)}}
/* Payment application: cleared payments in date order -> outstanding fees, then scheduled installments in due-date order
   (finance charge/discount first, then principal/purchase price). Prepayments flow to the next scheduled installments.
   Pending payments are allocated afterwards for preview only and do not move balances. Returned payments never apply. */
function compute(a,asOf){
  asOf=asOf||today();const inst=[];
  const by=(x,y)=>x.date<y.date?-1:x.date>y.date?1:(x.id<y.id?-1:1);
  const isPD=p=>p.kind==='paydown';
  // Paydowns are applied one at a time in date order, each against the schedules as they stand after the earlier ones.
  const pre={};a.draws.forEach(d=>pre[d.id]=[]);const splits={};const pdAlloc={};
  const build=(pr)=>{const s={};a.draws.forEach(d=>s[d.id]=drawSchedule(d,a,pr[d.id]));applyAmounts(a,s);return s};
  const eff=p=>p.effect||a.pdEffect||'reamortize';
  let sched=build(pre);
  const byD=(x,y)=>x.date!==y.date?by(x,y):((y.effect==='discount')-(x.effect==='discount'))||by(x,y);  // same day: discount credits before cash
  for(const p of a.payments.filter(p=>isPD(p)&&p.status==='cleared').sort(byD)){splits[p.id]=splitPaydown(a,p,sched);
    splits[p.id].parts.forEach(x=>pre[x.drawId].push({pid:p.id,date:p.date,amt:x.amt,effect:eff(p)}));sched=build(pre)}
  const collect=(S,pid)=>a.draws.flatMap(d=>S[d.id].prepaid.filter(x=>x.pid===pid).flatMap(x=>[{k:'prin',drawId:d.id,n:'paydown',amt:x.prin},{k:'int',drawId:d.id,n:'paydown',amt:x.int}]));
  for(const id in splits)pdAlloc[id]=collect(sched,id);
  {const tp={};a.draws.forEach(d=>tp[d.id]=[...pre[d.id]]);let ts=sched;   // pending paydowns: projected only
   for(const p of a.payments.filter(p=>isPD(p)&&p.status==='pending').sort(by)){splits[p.id]=splitPaydown(a,p,ts);splits[p.id].parts.forEach(x=>tp[x.drawId].push({pid:p.id,date:p.date,amt:x.amt,effect:eff(p)}));ts=build(tp);pdAlloc[p.id]=collect(ts,p.id)}}
  a.draws.forEach((d,i)=>sched[d.id].rows.forEach(r=>inst.push({...r,di:i,pInt:0,pPrin:0,pendInt:0,pendPrin:0})));
  inst.sort((x,y)=>x.date<y.date?-1:x.date>y.date?1:x.di-y.di);
  const fees=a.fees.map(f=>({...f,paid:0}));
  if((a.nsfFee??35)>0)a.payments.filter(p=>p.status==='returned').forEach(p=>fees.push({id:'nsf'+p.id,date:p.retDate||p.date,amount:a.nsfFee??35,desc:'Returned payment (NSF) fee',paid:0}));
  fees.sort((x,y)=>x.date<y.date?-1:1);
  const alloc={},mcaIds=new Set(a.draws.filter(isMca).map(d=>d.id));
  const apply=(p,official)=>{let left=p.amount;const al=[];
    // a payment can be applied only to chosen draws (target: draw ids); anything left over then goes to the others
    const only=p.target?(targetIds(p.target)||[p.target]):null;
    const kI=official?'pInt':'pendInt',kP=official?'pPrin':'pendPrin';
    for(const f of fees){if(left<=0)break;if(f.date>p.date)continue;const o=r2(f.amount-f.paid-(f.pend||0));if(o<=0)continue;const x=Math.min(left,o);official?f.paid=r2(f.paid+x):f.pend=r2((f.pend||0)+x);left=r2(left-x);al.push({k:'fee',label:f.desc,amt:x})}
    for(const it of (only?[...inst.filter(i=>only.includes(i.drawId)),...inst.filter(i=>!only.includes(i.drawId))]:inst)){if(left<=0)break;
      if(mcaIds.has(it.drawId)){  // MCA: a partial remittance is split in the advance's fixed ratio, not discount first
        const oi=r2(it.int-it.pInt-it.pendInt),op=r2(it.prin-it.pPrin-it.pendPrin),o=r2(oi+op);if(o<=0)continue;const x=Math.min(left,o);
        const xp=x>=o-0.004?op:r2(x*op/o),xi=r2(x-xp);if(xi>0){it[kI]=r2(it[kI]+xi);al.push({k:'int',drawId:it.drawId,n:it.n,date:it.date,amt:xi})}
        if(xp>0){it[kP]=r2(it[kP]+xp);al.push({k:'prin',drawId:it.drawId,n:it.n,date:it.date,amt:xp})}left=r2(left-x);continue}
      const oi=r2(it.int-it.pInt-it.pendInt);if(oi>0){const x=Math.min(left,oi);it[kI]=r2(it[kI]+x);left=r2(left-x);al.push({k:'int',drawId:it.drawId,n:it.n,date:it.date,amt:x})}
      const op=r2(it.prin-it.pPrin-it.pendPrin);if(op>0&&left>0){const x=Math.min(left,op);it[kP]=r2(it[kP]+x);left=r2(left-x);al.push({k:'prin',drawId:it.drawId,n:it.n,date:it.date,amt:x})}}
    if(left>0.004)al.push({k:'credit',amt:left});alloc[p.id]=al};
  a.payments.filter(p=>p.status==='cleared'&&!isPD(p)).sort(by).forEach(p=>apply(p,true));
  a.payments.filter(p=>p.status==='pending'&&!isPD(p)).sort(by).forEach(p=>apply(p,false));
  for(const id in splits){alloc[id]=pdAlloc[id].filter(x=>x.amt>0);if(splits[id].excess>0.004)alloc[id].push({k:'credit',amt:splits[id].excess})}
  const S=(arr,f)=>r2(arr.reduce((s,x)=>s+f(x),0));
  const prepaidOf=id=>S(sched[id].prepaid,x=>x.prin),prepaidIntOf=id=>S(sched[id].prepaid,x=>x.int);
  const drawn=S(a.draws,d=>d.amount),prinPaid=r2(S(inst,i=>i.pPrin)+S(a.draws,d=>prepaidOf(d.id))),intPaid=r2(S(inst,i=>i.pInt)+S(a.draws,d=>prepaidIntOf(d.id))),feesPaid=S(fees,f=>f.paid);
  const outstanding=r2(drawn-prinPaid),available=Math.max(0,r2(a.limit-outstanding));
  const unpaid=i=>r2(i.due-i.pInt-i.pPrin);
  const feesDue=S(fees,f=>f.amount-f.paid);
  const openNet=i=>r2(unpaid(i)-i.pendInt-i.pendPrin);
  const pastInst=inst.filter(i=>i.date<asOf&&openNet(i)>0.004);
  const pastDue=r2(S(pastInst,openNet)+S(fees,f=>f.amount-f.paid-(f.pend||0)));
  const pending=S(a.payments.filter(p=>p.status==='pending'),p=>p.amount);
  const nx=inst.find(i=>i.date>=asOf&&unpaid(i)>0.004);
  const nextDate=nx?nx.date:null,nextAmt=nx?S(inst.filter(i=>i.date===nextDate),unpaid):0;
  const dpd=pastInst.length?d2n(asOf)-d2n(pastInst[0].date):0;
  const remaining=r2(S(inst,unpaid)+feesDue);
  /* Payoff = RTR: every scheduled amount still unpaid (principal + the finance charge earned at funding), less any
     early-payoff discount the account grants (a % of the unpaid finance charge). */
  const epd=a.epd||0;
  const perDraw={};a.draws.forEach(d=>{const its=inst.filter(i=>i.drawId===d.id);const pre=prepaidOf(d.id);const pp=r2(S(its,i=>i.pPrin)+pre);const out=r2(d.amount-pp);
    const rem=S(its,unpaid),finDue=S(its,i=>i.int-i.pInt),disc=r2(finDue*epd);
    const nxt=its.find(i=>i.date>asOf&&unpaid(i)>0.004);
    perDraw[d.id]={...sched[d.id],...drawFees(d,a),prinPaid:pp,prepaid:r2(pre+prepaidIntOf(d.id)),intPaid:r2(S(its,i=>i.pInt)+prepaidIntOf(d.id)),out,remaining:rem,finDue,
      payoff:r2(rem-disc),disc,curPmt:nxt?nxt.due:0,endDate:its.length?its[its.length-1].date:null,
      paidN:its.filter(i=>unpaid(i)<=0.004).length,status:rem<=0.004?'Paid in full':'Active'}});
  const payoffAll=r2(S(a.draws,d=>perDraw[d.id].payoff)+feesDue);
  // Consolidated weekly view (the spreadsheet's "Line Availability" tab, but live)
  const weeks=[];let run=drawn;const dates=[...new Set(inst.map(i=>i.date))].sort();
  let projOut=outstanding;
  for(const dt of dates){const its=inst.filter(i=>i.date===dt);const w={date:dt,prin:S(its,i=>i.prin),int:S(its,i=>i.int),due:S(its,i=>i.due),
      paid:S(its,i=>i.pInt+i.pPrin),pend:S(its,i=>i.pendInt+i.pendPrin)};w.open=r2(w.due-w.paid);
    w.status=w.open<=0.004?'Paid':w.pend>=w.open-0.004?'Pending':dt<asOf?(w.paid>0?'Partial':'Past due'):'Scheduled';
    if(w.status!=='Paid'){projOut=r2(projOut-S(its,i=>i.prin-i.pPrin));w.projOut=Math.max(0,projOut);w.projAvail=r2(a.limit-w.projOut)}
    weeks.push(w)}
  return{inst,fees,alloc,sched,perDraw,weeks,drawn,prinPaid,intPaid,feesPaid,outstanding,available,util:a.limit?outstanding/a.limit:0,
    pastDue,dpd,pending,nextDate,nextAmt,remaining,feesDue,totalFin:S(inst,i=>i.int),totalRepay:S(inst,i=>i.due),
    payoff:payoffAll,discAll:S(a.draws,d=>perDraw[d.id].disc),weeklyNow:S(a.draws,d=>perDraw[d.id].curPmt)}
}

/* ============================ TERMINOLOGY ============================ */
// Same math, two vocabularies. Loan docs = Master Business Line of Credit Agreement; MCA docs = Master Purchase Agreement.
const TERMS={
 loan:{doc:'Loan documents',party:'Borrower',limit:'Credit Limit',outstanding:'Outstanding Principal',available:'Available Credit',
  draw:'Draw',drawAmt:'Draw Amount',totalRepay:'Total Repayment Amount',finance:'Interest',principal:'Principal',payment:'Payment',payments:'Payments',
  weekly:'Weekly Payment',remaining:'Outstanding Full Balance (principal + interest)',rtr:'Outstanding Full Balance',payoff:'Payoff Amount',paydown:'Paydown',pastDue:'Past Due',next:'Next Payment',schedule:'Payment Schedule',
  rate:'Annual Interest Rate',term:'Weekly Payments',paidToDate:'Paid to Date',netFunded:'Net Proceeds',reqDraw:'Request a Draw',
  disclosure:'Payments are applied to fees, then interest, then principal, as set out in your Master Business Line of Credit Agreement and each Loan Confirmation. Principal repaid restores availability under your Credit Limit, subject to Lender approval of each new draw.'},
 mca:{doc:'MCA (purchase) documents',party:'Merchant',limit:'Maximum Transaction Amount',outstanding:'Outstanding Purchase Price',available:'Available to Draw',
  draw:'Draw',drawAmt:'Transaction Amount (Purchase Price)',totalRepay:'Purchased Amount',finance:'Discount',principal:'Purchase Price',payment:'Remittance',payments:'Remittances',
  weekly:'Weekly Remittance (estimate)',remaining:'Outstanding RTR (undelivered Purchased Amount)',rtr:'Outstanding RTR',payoff:'Payoff Amount',paydown:'Paydown',pastDue:'Remittance Shortfall',next:'Next Remittance',schedule:'Estimated Remittance Schedule',
  rate:'Pricing Rate (internal)',term:'Est. Remittances',paidToDate:'Delivered to Date',netFunded:'Net Funded',reqDraw:'Request a Draw',
  disclosure:'Each draw is a sale of a portion of your future Receipts at a discount. It is not a loan. Remittance amounts are a good-faith estimate and are subject to reconciliation under Section 1.3 of your Master Purchase Agreement; you may request a reconciliation at any time from this portal. Delivered amounts are applied to the Purchase Price and Discount of each draw for reporting. Purchase Price delivered restores your Available to Draw, subject to approval of each new draw.'}
};
// Daily accounts read "Daily Payment" / "Daily Payments" where weekly ones read "Weekly ...".
const T=(a,k)=>{const v=TERMS[a.mode][k];return freqOf(a)==='daily'&&typeof v==='string'?v.replace(/^Weekly/,'Daily'):v};
const freqWord=a=>freqOf(a)==='daily'?'daily':'weekly';


export {isMca,mcaRows,r2,d2n,n2d,today,DAYS,PER,freqOf,freqWord,isBiz,nextBiz,fedHolidays,firstPayDate,pmtOf,drawSchedule,splitPaydown,drawFees,compute,TERMS,T};
