// Rebuild the offline viewer from the saved evidence, without starting a service.
const modes = ["matrix", "duplex", "blocked", "tcp", "outages", "constrained", "combined", "handoff", "slow", "limit", "overflow", "sweep"];
const data: Record<string, unknown[]> = {};
for (const mode of modes) {
   const source = await Bun.file(import.meta.dir + "/evidence/" + mode + ".jsonl").text();
   const rows = source
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
   data[mode] = mode === "matrix" ? rows.slice(-30) : rows;
}

const html = `<!doctype html>
<html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Huginn · Voice lab</title>
<style>
*{box-sizing:border-box}body{margin:0 auto;padding:32px 5vw 60px;max-width:1180px;background:#f6f7f4;color:#142d34;font:16px/1.48 system-ui,sans-serif}
header{border-top:5px solid #163942;padding-top:15px;display:flex;justify-content:space-between;font:600 13px monospace;letter-spacing:.08em}
h1{font-size:clamp(30px,5vw,52px);line-height:1.04;letter-spacing:-.04em;margin:28px 0 16px}
h2{font-size:25px;line-height:1.2;letter-spacing:-.02em;margin:0 0 14px}
p{max-width:78ch;margin:12px 0}article{padding:24px;margin-top:24px;background:white;border:1px solid #d5dedc;border-radius:12px}
a{color:#006358}small{color:#37555b}button,select{font:inherit;color:inherit;background:white;border:1px solid #aebebe;padding:7px;border-radius:5px}select{max-width:100%}
label{display:block;font-weight:600;margin:18px 0 6px}
#track{height:36px;border-radius:5px;background:#b9dfd8;position:relative;overflow:hidden;margin-top:18px}
#resumed{position:absolute;height:100%;background:#c44725}
.axis{display:flex;justify-content:space-between;font:13px monospace;margin:7px 0}
#summary{font-weight:600}table{width:100%;border-collapse:collapse;font-size:14px;font-variant-numeric:tabular-nums;white-space:nowrap}td,th{padding:9px 10px;text-align:right;border-bottom:1px solid #e1e9e7}td:first-child,th:first-child{text-align:left}
th{color:#47626b}tr:hover{background:#edf5f2}td.bar{min-width:120px;background-image:linear-gradient(to right,#ffe2d7 var(--size),transparent var(--size))}
.scroll{overflow:auto;margin:20px 0}footer{margin-top:24px}code{font-size:.92em}
@media(max-width:600px){article{padding:14px}body{padding:18px 12px}header{font-size:11px}}
</style>
<header>HUGINN / VOICE LAB <span>9c7fad5d</span></header>
<main><h1>When call status and media disagree</h1>
<p>Local Chromium and mediasoup trials with synthetic audio. These measurements describe the lab. No ISP traffic was sampled.</p>
<article><h2>Mute briefly reversed after an older confirmation</h2>
<p>The sender changed camera inversion and muted before the gateway confirmed that change. Select a trial to see when the microphone producer resumed. The receiver detected the test tone again in all eight trials at 150–1,200 ms delay.</p>
<label for="trial">Gateway return delay and gap between actions</label><select id="trial"></select>
<div id="track"><div id="resumed"></div></div><div class="axis"><div>Mute requested · 0 ms</div><div id="end"></div></div>
<small>Teal indicates a paused producer. Orange indicates it resumed.</small>
<p id="summary" aria-live="polite"></p>
<a href="evidence/sweep.jsonl">Mute trials</a> · <a href="evidence/doublemute.jsonl">Separate duplicate microphone failure</a>
</article>
<article><h2>Network conditions and recovery</h2>
<p>The rows follow one continuous call per scenario. The shaded column shows how many samples the decoder had to synthesize, relative to 48,000 samples per second. Retransmissions and queued packets can cross window boundaries.</p>
<label for="scenario">Scenario</label><select id="scenario"></select>
<div class="scroll"><table><thead><tr><th>Window</th><th>Time</th><th>UDP drops</th><th>RTP received</th><th>Concealed*</th><th>Peak 2</th><th>Peak 1</th><th>Receiver status</th></tr></thead><tbody id="rows"></tbody></table></div>
<small>* Approximate share of wall time, not measured speech quality. Peaks are decoded audio at the end of each window. A dash means no reverse measurement. UDP counters cover the proxy only, including control traffic. TCP bypasses it. Delay is per traversal.</small>
<p><a id="raw">Open scenario data</a></p></article></main>
<footer><a href="README.md">Findings and reproduction steps</a> · <a href="NOTES.md">Investigation notes</a></footer>
<script>
const data=${JSON.stringify(data).replaceAll("<", "\\u003c")};
const byId=id=>document.getElementById(id);
const trial=byId("trial"), scenario=byId("scenario");
data.sweep.forEach((s,i)=>trial.add(new Option((i+1)+" · "+s.delay+" ms delay / "+s.gap+" ms gap",i)));
trial.value="4";
function drawTrial(){
 const s=data.sweep[trial.value],start=s.transition.find(t=>!t.paused)?.ms,finish=s.transition.at(-1).ms,total=s.delay+350;
 const bar=byId("resumed");
 bar.style.left=(100*(start||0)/total)+"%";
 bar.style.width=(start===undefined?0:100*(finish-start)/total)+"%";
 byId("end").textContent=total+" ms";
 byId("summary").textContent=(start===undefined?"The producer stayed paused.":"The producer resumed from "+start+" to "+finish+" ms.")+(s.toneReturned?" The tone returned after silence.":" No tone return was detected after silence.");
}
const labels={matrix:"Loss, jitter, rate limits and outages",duplex:"Two-way call · only user 1 impaired",blocked:"UDP unavailable at startup",tcp:"UDP blocked with TCP available",outages:"18 and 70 second media cuts",constrained:"70 second cut with constrained recovery",combined:"Voice signaling and media cut together",handoff:"UDP port change",slow:"Slow cold start",limit:"20 missed events",overflow:"21 missed events"};
for(const [id,label] of Object.entries(labels))scenario.add(new Option(label,id));
function drawRows(){
 const target=byId("rows");
 target.replaceChildren();
 byId("raw").href="evidence/"+scenario.value+".jsonl";
 for(const d of data[scenario.value]){
  const p=d.profile, concealed=100*d.deltaConcealed/(48*d.duration);
  const title=[p.name,p.block,p.delay&&p.delay+" ± "+p.jitter+" ms",p.loss&&Math.round(p.loss*100)+"%",p.kbps&&p.kbps+" kb/s",p.burst&&p.burst+" ms/s"].filter(Boolean).join(" · ");
  const tr=target.insertRow();
  [title,d.duration/1000+" s",d.dropped+" / "+d.seen,d.deltaPackets,concealed.toFixed(1)+"%",d.peak.toFixed(2),d.reversePeak?.toFixed(2)??"—",d.status[1]].forEach((value,i)=>{
   const cell=tr.insertCell();cell.textContent=value;
   if(i===4){cell.className="bar";cell.style.setProperty("--size", Math.min(100,concealed)+"%")}
  });
 }
}
trial.onchange=drawTrial;scenario.onchange=drawRows;drawTrial();drawRows();
</script></html>`;
await Bun.write(import.meta.dir + "/report.html", html);
