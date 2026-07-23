const $=s=>document.querySelector(s);
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let deferredPrompt=null;
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();deferredPrompt=e;$('#installBtn').classList.remove('hidden')});
$('#installBtn').onclick=async()=>{if(!deferredPrompt)return;deferredPrompt.prompt();await deferredPrompt.userChoice;deferredPrompt=null;$('#installBtn').classList.add('hidden')};
if('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js');
$('#minScore').oninput=e=>$('#minScoreLabel').textContent=e.target.value;
$('#notifyBtn').onclick=async()=>{if(!('Notification'in window))return alert('Bildirim desteklenmiyor');const p=await Notification.requestPermission();$('#status').textContent=p==='granted'?'Bildirim izni verildi':'Bildirim izni verilmedi'};

function ema(values,period){const k=2/(period+1);let out=values[0];for(let i=1;i<values.length;i++)out=values[i]*k+out*(1-k);return out}
function rsi(values,period=14){if(values.length<=period)return 50;let gain=0,loss=0;for(let i=values.length-period;i<values.length;i++){const d=values[i]-values[i-1];if(d>=0)gain+=d;else loss-=d}if(loss===0)return 100;const rs=(gain/period)/(loss/period);return 100-(100/(1+rs))}
function macd(values){return ema(values,12)-ema(values,26)}
function fmt(n){if(n>=1000)return n.toFixed(2);if(n>=1)return n.toFixed(4);return n.toFixed(6)}
async function json(url){const r=await fetch(url);if(!r.ok)throw new Error('API '+r.status);return r.json()}
async function klines(symbol,interval,limit=220){return json(`https://api.binance.com/api/v3/klines?symbol=${symbol}&interval=${interval}&limit=${limit}`)}
function analyzeFrame(raw){const c=raw.map(x=>+x[4]),h=raw.map(x=>+x[2]),l=raw.map(x=>+x[3]),v=raw.map(x=>+x[5]);const last=c.at(-1);return{last,ema20:ema(c,20),ema50:ema(c,50),ema200:ema(c,200),rsi:rsi(c),macd:macd(c),volRatio:v.at(-1)/(v.slice(-21,-1).reduce((a,b)=>a+b,0)/20),high20:Math.max(...h.slice(-20)),low20:Math.min(...l.slice(-20))}}
function buildSignal(symbol,f4,f1,f15){let long=0,short=0,lr=[],sr=[];
  if(f4.ema50>f4.ema200){long+=20;lr.push('4S ana trend yükseliş')}else{short+=20;sr.push('4S ana trend düşüş')}
  if(f1.ema20>f1.ema50){long+=15;lr.push('1S EMA uyumu')}else{short+=15;sr.push('1S EMA uyumu')}
  if(f1.rsi>52&&f1.rsi<72){long+=10;lr.push('RSI güçlü')} if(f1.rsi<48&&f1.rsi>28){short+=10;sr.push('RSI zayıf')}
  if(f1.macd>0){long+=10;lr.push('MACD pozitif')}else{short+=10;sr.push('MACD negatif')}
  if(f15.volRatio>1.25){long+=10;short+=10;lr.push('Hacim artışı');sr.push('Hacim artışı')}
  if(f15.last>f15.ema20){long+=10;lr.push('15D fiyat EMA20 üzerinde')}else{short+=10;sr.push('15D fiyat EMA20 altında')}
  const nearLow=(f15.last-f15.low20)/f15.last<0.012,nearHigh=(f15.high20-f15.last)/f15.last<0.012;
  if(nearLow){long+=10;lr.push('Destek bölgesine yakın')} if(nearHigh){short+=10;sr.push('Direnç bölgesine yakın')}
  if(f15.rsi>50){long+=5}else{short+=5}
  const dir=long>=short?'LONG':'SHORT',score=Math.max(long,short),reasons=dir==='LONG'?lr:sr,price=f15.last;
  const risk=dir==='LONG'?price*0.012:price*0.012; const entryA=dir==='LONG'?price*0.998:price*1.002; const entryB=dir==='LONG'?price*1.002:price*0.998;
  return{symbol,dir,score,reasons,entry:`${fmt(Math.min(entryA,entryB))} - ${fmt(Math.max(entryA,entryB))}`,stop:fmt(dir==='LONG'?price-risk:price+risk),tp1:fmt(dir==='LONG'?price+risk*1.5:price-risk*1.5),tp2:fmt(dir==='LONG'?price+risk*2.5:price-risk*2.5)}
}
function render(sig){const t=$('#signalTemplate').content.cloneNode(true),card=t.querySelector('.signal-card');card.classList.add(sig.dir.toLowerCase());t.querySelector('.symbol').textContent=sig.symbol.replace('USDT','/USDT');t.querySelector('.time').textContent=new Date().toLocaleString('tr-TR');t.querySelector('.score').textContent=`%${sig.score}`;t.querySelector('.direction').textContent=sig.dir;t.querySelector('.entry').textContent=sig.entry;t.querySelector('.stop').textContent=sig.stop;t.querySelector('.tp1').textContent=sig.tp1;t.querySelector('.tp2').textContent=sig.tp2;t.querySelector('.reasons').textContent=sig.reasons.map(x=>'✓ '+x).join('  •  ');t.querySelector('.chartLink').href=`https://www.binance.com/tr/trade/${sig.symbol.replace('USDT','_USDT')}?type=spot`;$('#signals').appendChild(t)}
function notify(sig){if(Notification.permission==='granted')new Notification(`${sig.symbol} ${sig.dir} %${sig.score}`,{body:`Giriş ${sig.entry} | Stop ${sig.stop}`,icon:'icons/icon-192.png'})}
$('#scanBtn').onclick=async()=>{const btn=$('#scanBtn');btn.disabled=true;$('#signals').innerHTML='';$('#emptyState').style.display='none';$('#scanned').textContent='0';$('#longCount').textContent='0';$('#shortCount').textContent='0';let lc=0,sc=0;
try{$('#status').textContent='Pariteler alınıyor...';const tickers=await json('https://api.binance.com/api/v3/ticker/24hr');const max=+$('#scanCount').value;const symbols=tickers.filter(x=>x.symbol.endsWith('USDT')&&!x.symbol.includes('UPUSDT')&&!x.symbol.includes('DOWNUSDT')&&!x.symbol.includes('BULLUSDT')&&!x.symbol.includes('BEARUSDT')).sort((a,b)=>+b.quoteVolume-+a.quoteVolume).slice(0,max).map(x=>x.symbol);
for(let i=0;i<symbols.length;i++){const s=symbols[i];$('#status').textContent=`${s} analiz ediliyor (${i+1}/${symbols.length})`;try{const [r4,r1,r15]=await Promise.all([klines(s,'4h'),klines(s,'1h'),klines(s,'15m')]);const sig=buildSignal(s,analyzeFrame(r4),analyzeFrame(r1),analyzeFrame(r15));$('#scanned').textContent=i+1;const min=+$('#minScore').value;const allowed=(sig.dir==='LONG'&&$('#longToggle').checked)||(sig.dir==='SHORT'&&$('#shortToggle').checked);if(sig.score>=min&&allowed){render(sig);notify(sig);if(sig.dir==='LONG')$('#longCount').textContent=++lc;else $('#shortCount').textContent=++sc}}catch(e){console.warn(s,e)}await sleep(120)}
$('#status').textContent=`Tarama tamamlandı. ${lc+sc} sinyal bulundu.`;if(lc+sc===0)$('#emptyState').style.display='block'}catch(e){$('#status').textContent='Bağlantı hatası: '+e.message;$('#emptyState').style.display='block'}finally{btn.disabled=false}};
