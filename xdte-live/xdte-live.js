"use strict";

const FEED_URL = "https://storage.googleapis.com/ibkr-steamroller-coins-xdte-feed/live/latest.enc.json";
const REFRESH_MS = 5 * 60 * 1000;
const ET = "America/New_York";
let accessPassphrase = null;
let currentPayload = null;
let refreshTimer = null;

const money = new Intl.NumberFormat("en-US", {style:"currency", currency:"USD", maximumFractionDigits:2});
const number = new Intl.NumberFormat("en-US", {maximumFractionDigits:2});
const percent = new Intl.NumberFormat("en-US", {style:"percent", maximumFractionDigits:2});
const dateTime = new Intl.DateTimeFormat("en-US", {timeZone:ET, month:"short", day:"numeric", hour:"numeric", minute:"2-digit", timeZoneName:"short"});

function bytesFromBase64(value) {
  const raw = atob(value);
  return Uint8Array.from(raw, character => character.charCodeAt(0));
}

async function decryptEnvelope(envelope, passphrase) {
  if (envelope.envelope_version !== "xdte-live-encrypted-v1") throw new Error("Unsupported encrypted feed version.");
  if (envelope.algorithm !== "AES-256-GCM" || envelope.kdf !== "PBKDF2-HMAC-SHA256") throw new Error("Unsupported encrypted feed parameters.");
  const material = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(passphrase), "PBKDF2", false, ["deriveKey"],
  );
  const key = await crypto.subtle.deriveKey({
    name:"PBKDF2", hash:"SHA-256", salt:bytesFromBase64(envelope.salt),
    iterations:Number(envelope.iterations),
  }, material, {name:"AES-GCM", length:256}, false, ["decrypt"]);
  const plaintext = await crypto.subtle.decrypt({
    name:"AES-GCM", iv:bytesFromBase64(envelope.nonce),
    additionalData:new TextEncoder().encode(envelope.associated_data),
  }, key, bytesFromBase64(envelope.ciphertext));
  return JSON.parse(new TextDecoder().decode(plaintext));
}

async function fetchPayload(passphrase) {
  const response = await fetch(`${FEED_URL}?v=${Date.now()}`, {cache:"no-store"});
  if (!response.ok) throw new Error(`Encrypted live feed returned HTTP ${response.status}.`);
  return decryptEnvelope(await response.json(), passphrase);
}

function value(raw, formatter = number) {
  if (raw === null || raw === undefined || raw === "") return "—";
  const numeric = Number(raw);
  if (Number.isFinite(numeric)) return formatter.format(numeric);
  return String(raw);
}

function pnlClass(raw) {
  const numeric = Number(raw);
  return !Number.isFinite(numeric) || numeric === 0 ? "" : numeric > 0 ? "positive" : "negative";
}

function text(value) {
  return value === null || value === undefined || value === "" ? "—" : String(value);
}

function formatTime(raw) {
  const parsed = new Date(raw);
  return Number.isNaN(parsed.valueOf()) ? text(raw) : dateTime.format(parsed);
}

function renderMetrics(selector, rows) {
  const target = document.querySelector(selector);
  if (!target) return;
  target.replaceChildren(...rows.map(([label, metric, formatter, className]) => {
    const card = document.createElement("div"); card.className = `metric ${className || ""}`;
    const title = document.createElement("span"); title.textContent = label;
    const strong = document.createElement("strong"); strong.textContent = formatter ? value(metric, formatter) : text(metric);
    card.append(title, strong); return card;
  }));
}

function titleCase(key) {
  return String(key).replaceAll("_", " ").replace(/\b\w/g, letter => letter.toUpperCase());
}

function rowsFrom(value) {
  if (Array.isArray(value)) return value.filter(row => row && typeof row === "object");
  if (value && typeof value === "object") return Object.entries(value).map(([label, item]) => (
    item && typeof item === "object" ? {label, ...item} : {label, value:item}
  ));
  return [];
}

function displayValue(key, raw) {
  if (raw === null || raw === undefined || raw === "") return "—";
  const lower = key.toLowerCase();
  if (lower.includes("time") || lower.endsWith("_at_et")) return formatTime(raw);
  if (lower.includes("probability") || lower.includes("return") || lower.includes("rate") || lower === "q_minus_p") {
    const numeric = Number(raw); if (Number.isFinite(numeric)) return percent.format(numeric);
  }
  if (["pnl","credit","debit","price","equity","cash","reserve","capacity","fees","commissions","slippage","profit","loss","cost"].some(term => lower.includes(term))) {
    const numeric = Number(raw); if (Number.isFinite(numeric)) return money.format(numeric);
  }
  if (typeof raw === "boolean") return raw ? "Yes" : "No";
  if (typeof raw === "object") return JSON.stringify(raw);
  return text(raw);
}

function renderTable(selector, input, preferredColumns = []) {
  const target = document.querySelector(selector); if (!target) return;
  const rows = rowsFrom(input);
  if (!rows.length) { target.innerHTML = '<p class="empty">None.</p>'; return; }
  const discovered = [...new Set(rows.flatMap(row => Object.keys(row)))];
  const columns = [...preferredColumns.filter(column => discovered.includes(column)), ...discovered.filter(column => !preferredColumns.includes(column))];
  const table = document.createElement("table");
  const head = document.createElement("thead"); const headRow = document.createElement("tr");
  columns.forEach(column => { const th=document.createElement("th"); th.textContent=titleCase(column); headRow.append(th); });
  head.append(headRow); table.append(head);
  const body = document.createElement("tbody");
  rows.forEach(row => {
    const tr=document.createElement("tr");
    columns.forEach(column => { const td=document.createElement("td"); td.textContent=displayValue(column,row[column]); const cls=pnlClass(row[column]); if(cls && /pnl|profit|return/i.test(column)) td.className=cls; tr.append(td); });
    body.append(tr);
  });
  table.append(body); target.replaceChildren(table);
}

function chartRows(input) {
  if (!Array.isArray(input)) return [];
  return input.flatMap((series, seriesIndex) => {
    if (series && Array.isArray(series.points)) return series.points.map(point => ({...point, series:series.name || series.position || `Series ${seriesIndex+1}`}));
    return series && typeof series === "object" ? [{...series, series:series.series || series.name || "Total"}] : [];
  }).filter(row => {
    const y = Number(row.net_pnl ?? row.value ?? row.y);
    return Number.isFinite(y) && (row.time_et || row.observed_at_et || row.x);
  });
}

function renderLineChart(selector, input, {yKey="net_pnl", zero=true}={}) {
  const target=document.querySelector(selector); if(!target)return;
  const rows=chartRows(input);
  if(!rows.length){target.innerHTML='<p class="empty">No live history is available yet.</p>';return;}
  const parsed=rows.map(row=>({...row,_x:Date.parse(row.time_et||row.observed_at_et||row.x),_y:Number(row[yKey]??row.net_pnl??row.value??row.y)})).filter(row=>Number.isFinite(row._x)&&Number.isFinite(row._y));
  if(!parsed.length){target.innerHTML='<p class="empty">No chartable observations.</p>';return;}
  const width=1100,height=320,pad={l:66,r:22,t:20,b:40};
  const xs=parsed.map(row=>row._x),ys=parsed.map(row=>row._y); if(zero)ys.push(0);
  const minX=Math.min(...xs),maxX=Math.max(...xs),minY=Math.min(...ys),maxY=Math.max(...ys);
  const spanX=Math.max(1,maxX-minX),spanY=Math.max(1,maxY-minY);
  const x=value=>pad.l+(value-minX)/spanX*(width-pad.l-pad.r);
  const y=value=>pad.t+(maxY-value)/spanY*(height-pad.t-pad.b);
  const svg=document.createElementNS("http://www.w3.org/2000/svg","svg"); svg.setAttribute("viewBox",`0 0 ${width} ${height}`);
  for(let index=0;index<=5;index+=1){const level=minY+(spanY*index/5);const line=document.createElementNS(svg.namespaceURI,"line");line.setAttribute("x1",pad.l);line.setAttribute("x2",width-pad.r);line.setAttribute("y1",y(level));line.setAttribute("y2",y(level));line.setAttribute("class","chart-grid");svg.append(line);const label=document.createElementNS(svg.namespaceURI,"text");label.setAttribute("x",pad.l-8);label.setAttribute("y",y(level)+4);label.setAttribute("text-anchor","end");label.setAttribute("class","chart-label");label.textContent=money.format(level);svg.append(label);}
  if(minY<=0&&maxY>=0){const line=document.createElementNS(svg.namespaceURI,"line");line.setAttribute("x1",pad.l);line.setAttribute("x2",width-pad.r);line.setAttribute("y1",y(0));line.setAttribute("y2",y(0));line.setAttribute("class","chart-zero");svg.append(line);}
  const palette=["#333ed4","#f76915","#2fa236","#fd0100","#8b5cf6","#0891b2"];
  const grouped=new Map();
  parsed.forEach(row=>{const points=grouped.get(row.series)||[];points.push(row);grouped.set(row.series,points);});
  const legend=document.createElement("div");legend.className="legend";
  [...grouped.entries()].forEach(([name,points],index)=>{points.sort((a,b)=>a._x-b._x);const path=document.createElementNS(svg.namespaceURI,"path");path.setAttribute("d",points.map((point,i)=>`${i?"L":"M"}${x(point._x).toFixed(2)},${y(point._y).toFixed(2)}`).join(" "));path.setAttribute("fill","none");path.setAttribute("stroke",palette[index%palette.length]);path.setAttribute("stroke-width",name==="TOTAL"?4:2.2);svg.append(path);const item=document.createElement("span");item.innerHTML=`<i style="background:${palette[index%palette.length]}"></i>${name}`;legend.append(item);});
  target.replaceChildren(svg,legend);
}

function renderDistribution(distribution) {
  const scan=distribution?.latest_scan; const expirations=scan?.expirations||[];
  const grid=distribution?.return_grid||[];
  const first=expirations[0];
  if(!first||!grid.length){document.querySelector("#distribution-chart").innerHTML='<p class="empty">No current shared distribution is available.</p>';renderTable("#distribution-table",expirations);return;}
  const series=[];
  [["Physical",first.reference_density,"#333ed4"],["Risk-neutral",first.risk_neutral_density,"#f76915"],["CDF-recalibrated",first.cdf_recalibrated_density,"#2fa236"]].forEach(([name,values,color])=>{if(Array.isArray(values))series.push({name,color,points:values.map((y,index)=>({x:grid[index],value:y}))});});
  const target=document.querySelector("#distribution-chart");
  if(!series.length){target.innerHTML='<p class="empty">Distribution densities are unavailable.</p>';}
  else{
    const width=1100,height=300,pad={l:55,r:20,t:18,b:38}; const values=series.flatMap(item=>item.points.map(point=>Number(point.value)).filter(Number.isFinite)); const max=Math.max(1,...values); const minX=Math.min(...grid),maxX=Math.max(...grid); const x=v=>pad.l+(v-minX)/(maxX-minX)*(width-pad.l-pad.r); const y=v=>pad.t+(max-v)/max*(height-pad.t-pad.b);
    const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");svg.setAttribute("viewBox",`0 0 ${width} ${height}`);
    series.forEach(item=>{const path=document.createElementNS(svg.namespaceURI,"path");path.setAttribute("d",item.points.filter(point=>Number.isFinite(Number(point.value))).map((point,index)=>`${index?"L":"M"}${x(point.x)},${y(Number(point.value))}`).join(" "));path.setAttribute("fill","none");path.setAttribute("stroke",item.color);path.setAttribute("stroke-width","2.5");svg.append(path);});
    const legend=document.createElement("div");legend.className="legend";series.forEach(item=>{const span=document.createElement("span");span.innerHTML=`<i style="background:${item.color}"></i>${item.name}`;legend.append(span);});target.replaceChildren(svg,legend);
  }
  renderTable("#distribution-table",expirations.map(curve=>({expiration:curve.expiration,quality:curve.quality,physical_iv:curve.reference_iv,risk_neutral_iv:curve.risk_neutral_iv,physical_horizon_sigma:curve.reference_horizon_sigma_points,risk_neutral_horizon_sigma:curve.risk_neutral_horizon_sigma_points})),["expiration","quality","physical_iv","risk_neutral_iv","physical_horizon_sigma","risk_neutral_horizon_sigma"]);
}

function render(payload) {
  currentPayload=payload;
  const publication=payload.publication||{}; const today=payload.today||{}; const positions=payload.positions||{}; const opportunities=payload.opportunities||{}; const ledger=payload.ledger||{}; const operations=payload.operations||{};
  document.querySelector("#publication-line").textContent=`Published ${formatTime(publication.published_at_et)} · live history starts ${publication.launch_date}`;
  const badge=document.querySelector("#status-badge");badge.textContent=publication.status==="PRE_LAUNCH"?"PRE-LAUNCH":text(today.market_status||"LIVE REPORTING");badge.className=`badge ${publication.status==="PRE_LAUNCH"?"pending":""}`;
  renderMetrics("#today-metrics",[["Daily P&L",today.daily_pnl,money,pnlClass(today.daily_pnl)],["Realized P&L",today.realized_pnl,money,pnlClass(today.realized_pnl)],["Unrealized P&L",today.unrealized_pnl,money,pnlClass(today.unrealized_pnl)],["Open positions",today.funnel?.open_positions],["Entries filled",today.funnel?.entries_filled],["Exits filled",today.funnel?.exits_filled]]);
  renderMetrics("#spx-metrics",[["Prior close",today.last_close_spx,number],["Open",today.open_spx,number],["High",today.high_spx,number],["Low",today.low_spx,number],["Current",today.current_spx,number],["Close",today.close_spx,number]]);
  const capacity=today.capacity||ledger.capacity||{};renderMetrics("#capacity-metrics",[["Risk equity",capacity.conservative_risk_equity,money],["Aggregate capacity",capacity.aggregate_capacity,money],["Reserved risk",capacity.reserved_risk,money],["Available capacity",capacity.available_capacity,money],["Daily available",capacity.daily_available,money],["Directional available",capacity.directional_available,money],["Long-dated available",capacity.long_dated_available,money]]);
  renderLineChart("#today-pnl-chart",today.position_pnl||ledger.pnl_history||[]);
  renderTable("#today-trades",today.entries_exits,["position","record_type","strategy","status","entry_time_et","expiration","short_put","long_put","short_call","long_call","entry_credit","exit_time_et","exit_debit","unrealized_pnl","realized_pnl"]);
  renderTable("#open-positions",positions.open,["position","strategy","expiration","long_put","short_put","short_call","long_call","entry_credit","unrealized_pnl","capital_reserve","status"]);
  renderLineChart("#position-pnl-chart",positions.position_pnl||today.position_pnl||[]);
  renderTable("#settlement-scenarios",positions.settlement_scenarios);
  renderTable("#position-outcomes",positions.outcome_map);
  renderTable("#eligible-opportunities",opportunities.eligible,["rank","strategy","dte","expiration","long_put","short_put","short_call","long_call","entry_credit","base_expected_net_pnl","probability_of_full_credit","full_loss_probability","combo_score","status"]);
  renderTable("#rejected-opportunities",opportunities.rejected,["rank","strategy","dte","expiration","entry_credit","base_expected_net_pnl","probability_of_full_credit","reason_code"]);
  const funnel=opportunities.funnel||today.funnel||{};renderMetrics("#funnel-metrics",[["Candidates examined",funnel.candidates_examined],["Terminal positive",funnel.terminal_positive],["Quadrature survivors",funnel.quadrature_survivors],["Path confirmed",funnel.path_confirmed],["Eligible",funnel.eligible],["Orders submitted",funnel.orders_submitted],["Entries filled",funnel.entries_filled]]);
  renderTable("#rejection-reasons",opportunities.rejection_reasons,["reason","count"]);
  renderDistribution(payload.forecasts?.distribution||{});
  renderTable("#forecast-table",payload.forecasts?.estimated_market_variables?.current_by_dte||[],["target_dte","expiration","active_discount","relative_time_profile","average_horizon_persistence","realized_volatility","source"]);
  const summary=ledger.summary||{};renderMetrics("#ledger-metrics",[["Starting equity",summary.starting_equity,money],["Cash",summary.cash,money],["Equity",summary.equity,money],["Realized P&L",summary.realized_pnl_total,money,pnlClass(summary.realized_pnl_total)],["Unrealized P&L",summary.unrealized_pnl_total,money,pnlClass(summary.unrealized_pnl_total)],["Reserved risk",summary.reserved_risk,money],["Open positions",summary.open_positions],["Closed trades",summary.closed_trades]]);
  renderLineChart("#ledger-chart",ledger.pnl_history||[]);
  renderTable("#ledger-trades",ledger.trades,["position","strategy","entry_time_et","expiration","long_put","short_put","short_call","long_call","entry_credit","exit_time_et","exit_debit","transaction_costs","net_pnl","status"]);
  renderTable("#performance-table",ledger.performance);
  renderMetrics("#operations-metrics",[["Readiness",operations.readiness?.status||today.readiness?.status],["Live connection",operations.connection?.status],["Market data",operations.market_data?.status],["Last update",operations.last_successful_update_et?formatTime(operations.last_successful_update_et):null]]);
  const alerts=rowsFrom(operations.alerts||today.alerts);renderTable("#alerts-table",alerts,["severity","title","details","observed_at_et","status"]);
  renderTable("#orders-table",[...rowsFrom(operations.working_orders||today.working_orders),...rowsFrom(operations.rejected_orders||today.rejected_orders)],["status","strategy","submitted_at_et","limit_price","fill_price","reason_code"]);
  const critical=alerts.filter(alert=>String(alert.severity||"").toUpperCase()==="CRITICAL");const banner=document.querySelector("#critical-banner");banner.hidden=!critical.length;banner.textContent=critical.length?`${critical.length} active critical alert${critical.length===1?"":"s"}: ${critical.map(alert=>alert.title||alert.reason_code).join("; ")}`:"";
}

function showNotice(message) {const notice=document.querySelector("#notice");notice.hidden=!message;notice.textContent=message||"";}

async function refresh() {
  if(!accessPassphrase)return false;
  const button=document.querySelector("#refresh");button.disabled=true;
  try{const payload=await fetchPayload(accessPassphrase);render(payload);showNotice("");return true;}
  catch(error){showNotice(currentPayload?`Refresh failed; retaining the last decrypted snapshot. ${error.message}`:`Live snapshot unavailable. ${error.message}`);throw error;}
  finally{button.disabled=false;}
}

function lock() {
  accessPassphrase=null;currentPayload=null;if(refreshTimer)clearInterval(refreshTimer);refreshTimer=null;
  document.body.classList.add("locked");document.querySelector("#access-gate").hidden=false;document.querySelector("#access-password").value="";document.querySelector("#status-badge").textContent="LOCKED";
}

document.querySelectorAll('[role="tab"][data-tab]').forEach(button=>button.addEventListener("click",()=>{
  document.querySelectorAll('[role="tab"][data-tab]').forEach(item=>item.setAttribute("aria-selected",String(item===button)));
  document.querySelectorAll("[data-panel]").forEach(panel=>{panel.hidden=panel.dataset.panel!==button.dataset.tab;});
}));

document.querySelector("#access-form").addEventListener("submit",async event=>{
  event.preventDefault();const password=document.querySelector("#access-password");const error=document.querySelector("#access-error");const submit=event.submitter;submit.disabled=true;error.textContent="Decrypting…";
  try{accessPassphrase=password.value;const payload=await fetchPayload(accessPassphrase);render(payload);document.body.classList.remove("locked");document.querySelector("#access-gate").hidden=true;password.value="";error.textContent="";refreshTimer=setInterval(()=>{if(!document.hidden)refresh().catch(()=>{});},REFRESH_MS);}
  catch(problem){accessPassphrase=null;error.textContent=`Unable to decrypt the live feed. Check the passphrase and publication status. (${problem.message})`;password.value="";password.focus();}
  finally{submit.disabled=false;}
});
document.querySelector("#refresh").addEventListener("click",()=>refresh().catch(()=>{}));
document.querySelector("#lock").addEventListener("click",lock);
document.addEventListener("visibilitychange",()=>{if(!document.hidden&&accessPassphrase)refresh().catch(()=>{});});

